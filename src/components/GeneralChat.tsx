import React, { useState, useEffect, useRef, useCallback } from 'react';
import { exportChatToPdf } from '../utils/pdfExportService';
import { getGeneralChatResponseStream } from '../services/geminiService';
import { getCompanionChatHistory, saveCompanionChatHistory, clearCompanionChatHistory } from '../services/authService';
import { ChatMessage, GroundingSource } from '../types';
import Spinner from './Spinner';
import { PaperclipIcon } from './icons/PaperclipIcon';
import { XCircleIcon } from './icons/XCircleIcon';
import { SendIcon } from './icons/SendIcon';
import { UserMessage, ModelMessage } from './ChatMessage';
import { fileToDataUrl } from '../utils/fileUtils';
import { ShareIcon } from './icons/ShareIcon';
import { PdfIcon } from './icons/PdfIcon';
import { TrashIcon } from './icons/TrashIcon';
import TypingIndicator from './TypingIndicator';
import { MicrophoneIcon } from './icons/MicrophoneIcon';
import { StopCircleIcon } from './icons/StopCircleIcon';
import { useSpeechToText } from '../hooks/useSpeechToText';
import toast from 'react-hot-toast';

const GeneralChat: React.FC = () => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [selectedImage, setSelectedImage] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [isTyping, setIsTyping] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [isClearing, setIsClearing] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);

    const chatEndRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const messagesRef = useRef(messages);
    const chatContainerRef = useRef<HTMLDivElement>(null);
    const lastUserMessageRef = useRef<ChatMessage | null>(null);

    const { isRecording, toggleRecording: handleToggleRecording } = useSpeechToText((transcript: string) => {
        setInput((prev: string) => prev + transcript + " ");
    });
    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    useEffect(() => {
        if (selectedImage) {
            const objectUrl = URL.createObjectURL(selectedImage);
            setPreviewUrl(objectUrl);
            return () => URL.revokeObjectURL(objectUrl);
        } else {
            setPreviewUrl(null);
        }
    }, [selectedImage]);



    useEffect(() => {
        // This effect runs once on mount to load history.
        const loadHistory = async () => {
            const initialMessages = await getCompanionChatHistory().catch(()=>{
                setChatError('Could not load history. Reload before sending a new message.');
                return null;
            });
            if (!initialMessages) return;
            if (initialMessages && initialMessages.length > 0) {
                setMessages(initialMessages);
            } else {
                setMessages([{ role: 'model', text: "Hi there! Feel free to chat with me about anything on your mind. How's your day going?", image: undefined }]);
            }
        };
        loadHistory();
    }, []); // Runs only on mount.

    // Save companion chat on unmount (navigating away within the app)
    useEffect(() => {
        return () => {
            const msgsToSave = messagesRef.current.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
            saveCompanionChatHistory(msgsToSave).catch(console.error);
        };
    }, []);

    // Safety net: also save when browser tab is closed / refreshed
    useEffect(() => {
        const handleBeforeUnload = () => {
            const msgsToSave = messagesRef.current.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
            saveCompanionChatHistory(msgsToSave).catch(console.error);
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, []);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isTyping, chatError]);

    const handleCareerGuidanceClick = () => {
        setInput("I'm interested in career guidance. Can you tell me about potential paths, required skills, and job market trends for someone studying Full Stack Web Development?");
        const textarea = document.querySelector('textarea');
        if (textarea) textarea.focus();
    };

    const handleSendMessage = useCallback(async () => {
        if ((!input.trim() && !selectedImage) || isTyping || isRecording) return;

        const userMessageText = input.trim();
        let userMessageImage: string | undefined = undefined;
        let imagePayload: { base64: string, mimeType: string } | undefined = undefined;

        if (selectedImage) {
            try {
                const dataUrl = await fileToDataUrl(selectedImage);
                userMessageImage = dataUrl;
                imagePayload = {
                    base64: dataUrl.split(',')[1],
                    mimeType: selectedImage.type
                };
            } catch (error) {
                console.error("Error processing image:", error);
                setChatError("Failed to process image. Please try another file.");
                return;
            }
        }

        const currentHistory = messages;
        const newMessage: ChatMessage = { role: 'user', text: userMessageText, image: userMessageImage };
        lastUserMessageRef.current = newMessage;

        setMessages(prev => [...prev, newMessage]);
        setInput('');
        setSelectedImage(null);
        setPreviewUrl(null);
        setIsTyping(true);
        setChatError(null);

        try {
            const stream = await getGeneralChatResponseStream(currentHistory, userMessageText, imagePayload);
            let responseText = '';
            const sources: GroundingSource[] = [];
            const sourceUrls = new Set<string>();

            setMessages(prev => [...prev, { role: 'model', text: '', image: undefined }]);

            for await (const chunk of stream) {
                responseText += chunk.text;

                if ((chunk as any).candidates?.[0]?.groundingMetadata?.groundingChunks) {
                    for (const groundingChunk of (chunk as any).candidates[0].groundingMetadata.groundingChunks) {
                        if (groundingChunk.web && !sourceUrls.has(groundingChunk.web.uri)) {
                            sources.push({
                                uri: groundingChunk.web.uri,
                                title: groundingChunk.web.title || groundingChunk.web.uri
                            });
                            sourceUrls.add(groundingChunk.web.uri);
                        }
                    }
                }

                setMessages(prev => {
                    const newMessages = [...prev];
                    newMessages[newMessages.length - 1] = {
                        role: 'model',
                        text: responseText,
                        sources: sources.length > 0 ? [...sources] : undefined
                    };
                    return newMessages;
                });
            }
            // Auto-save after every complete AI response (survives page refresh)
            if (responseText) {
                const complete:ChatMessage[] = [...currentHistory,newMessage,{role:'model',text:responseText,sources}];
                const msgsToSave = complete.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
                saveCompanionChatHistory(msgsToSave).catch(console.error);
            }
        } catch (error) {
            console.error("Error from AI companion:", error);
            setChatError((error as Error).message);
        } finally {
            setIsTyping(false);
        }
    }, [input, selectedImage, isTyping, isRecording, messages]);

    const handleRetrySendMessage = useCallback(async () => {
        if (!lastUserMessageRef.current) return;

        const lastMessage = lastUserMessageRef.current;
        const pos = messages.lastIndexOf(lastMessage);
        if(pos<0) return;
        const currentHistory = messages.slice(0,pos);
        const { text, image } = lastMessage;

        let imagePayload: { base64: string, mimeType: string } | undefined = undefined;
        if (image) {
            try {
                const [header, base64] = image.split(',');
                const mimeTypeMatch = header.match(/:(.*?);/);
                if (base64 && mimeTypeMatch && mimeTypeMatch[1]) {
                    imagePayload = { base64, mimeType: mimeTypeMatch[1] };
                }
            } catch (error) {
                console.error("Error processing retry image:", error);
                setChatError("Could not process the image for retry.");
                return;
            }
        }

        setIsTyping(true);
        setChatError(null);
        try {
            const stream = await getGeneralChatResponseStream(currentHistory, text, imagePayload);
            let responseText = '';
            const sources: GroundingSource[] = [];
            const sourceUrls = new Set<string>();

            setMessages([...currentHistory,lastMessage,{role:'model',text:''}]);

            for await (const chunk of stream) {
                responseText += chunk.text;

                if ((chunk as any).candidates?.[0]?.groundingMetadata?.groundingChunks) {
                    for (const groundingChunk of (chunk as any).candidates[0].groundingMetadata.groundingChunks) {
                        if (groundingChunk.web && !sourceUrls.has(groundingChunk.web.uri)) {
                            sources.push({
                                uri: groundingChunk.web.uri,
                                title: groundingChunk.web.title || groundingChunk.web.uri
                            });
                            sourceUrls.add(groundingChunk.web.uri);
                        }
                    }
                }

                setMessages(prev => {
                    const newMessages = [...prev];
                    newMessages[newMessages.length - 1] = {
                        role: 'model',
                        text: responseText,
                        sources: sources.length > 0 ? [...sources] : undefined
                    };
                    return newMessages;
                });
            }
            // Auto-save after every complete AI response (survives page refresh)
            if (responseText) {
                const complete:ChatMessage[] = [...currentHistory,lastMessage,{role:'model',text:responseText,sources}];
                const msgsToSave = complete.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
                saveCompanionChatHistory(msgsToSave).catch(console.error);
            }
        } catch (error) {
            console.error("Error from AI companion on retry:", error);
            setChatError((error as Error).message);
        } finally {
            setIsTyping(false);
        }
    }, [messages]);

    const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            setSelectedImage(e.target.files[0]);
        }
    };

    const handleRemoveImage = () => {
        setSelectedImage(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };



    const formatCompanionChatForSharing = (chatMessages: ChatMessage[]): string => {
        let shareText = `AI Companion Chat\n\n---\n\n`;

        chatMessages.forEach(msg => {
            const prefix = msg.role === 'user' ? 'You' : 'AI Companion';
            shareText += `${prefix}:\n`;
            if (msg.image) {
                shareText += '[Image Attached]\n';
            }
            if (msg.text) {
                shareText += `${msg.text}\n\n`;
            }
        });

        return shareText;
    };

    const handleShareChat = async () => {
        if (messages.length <= 1) return;
        if (!navigator.share) {
            alert("Sharing is not supported on this browser.");
            return;
        }

        const shareText = formatCompanionChatForSharing(messages);

        try {
            await navigator.share({
                title: 'My Chat with AI Companion',
                text: shareText,
            });
        } catch (error) {
            console.error("Error sharing chat:", error);
        }
    };

    const handleExportPdf = useCallback(async () => {
        if (messages.length <= 1) return;
        setIsExporting(true);

        try {
            exportChatToPdf(messages, 'General Guidance', 'Companion Session');
            toast.success("Companion notes PDF exported!");
        } catch (error) {
            console.error("Error exporting PDF:", error);
            toast.error("Failed to export PDF.");
        } finally {
            setIsExporting(false);
        }
    }, [messages]);

    const handleClearChat = useCallback(async () => {
        if (messages.length <= 1) return;
        if (!window.confirm("Are you sure you want to clear your companion chat history? This cannot be undone.")) {
            return;
        }

        setIsClearing(true);
        try {
            await clearCompanionChatHistory();
            const freshGreeting: ChatMessage = {
                role: 'model',
                text: "Hi there! Feel free to chat with me about anything on your mind. How's your day going?",
                image: undefined
            };
            setMessages([freshGreeting]);
            messagesRef.current = [freshGreeting];
            setInput('');
            setSelectedImage(null);
            setPreviewUrl(null);
            setChatError(null);
            toast.success("Companion chat history cleared!");
        } catch (err: any) {
            console.error("Failed to clear companion chat:", err);
            toast.error("Failed to clear chat. Please try again.");
        } finally {
            setIsClearing(false);
        }
    }, [messages]);

    return (
        <div className="flex flex-col h-full bg-transparent">
            {/* Header */}
            <header className="px-4 py-3 bg-[var(--color-surface-primary)]/80 backdrop-blur-md border-b border-[var(--color-border)] z-10">
                <div className="max-w-4xl mx-auto w-full flex items-center justify-between">
                    <div>
                        <h2 className="text-lg font-bold text-[var(--color-text-primary)]">AI Companion</h2>
                        <p className="text-xs text-[var(--color-text-secondary)]">Your friendly space to chat and unwind</p>
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={handleClearChat}
                            disabled={messages.length <= 1 || isClearing}
                            className="p-2 text-[var(--color-text-secondary)] hover:text-red-400 disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-full hover:bg-red-500/10"
                            aria-label="Clear Chat"
                            title="Clear Chat History"
                        >
                            {isClearing ? <Spinner className="w-5 h-5 !text-red-400" /> : <TrashIcon className="w-5 h-5" />}
                        </button>
                        <button
                            onClick={handleShareChat}
                            disabled={messages.length <= 1}
                            className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-full hover:bg-[var(--color-surface-secondary)]"
                            aria-label="Share Chat"
                            title="Share Chat"
                        >
                            <ShareIcon className="w-5 h-5" />
                        </button>
                        <button
                            onClick={handleExportPdf}
                            disabled={messages.length <= 1 || isExporting}
                            className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-full hover:bg-[var(--color-surface-secondary)]"
                            aria-label="Export as PDF"
                            title="Export as PDF"
                        >
                            {isExporting ? <Spinner /> : <PdfIcon className="w-5 h-5" />}
                        </button>
                    </div>
                </div>
            </header>

            {/* Centered Scrollable Conversation Area */}
            <div ref={chatContainerRef} className="flex-1 overflow-y-auto p-4 sm:p-6">
                <div className="max-w-4xl mx-auto w-full space-y-4">
                    {messages.length <= 2 && (
                        <div className="p-4 text-center border-b border-[var(--color-border)]/60">
                            <button
                                onClick={handleCareerGuidanceClick}
                                className="bg-[var(--color-surface-primary)] border border-[var(--color-border)] rounded-full px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-surface-secondary)] hover:border-[var(--color-accent-text)] transition-all duration-200 shadow-sm"
                            >
                                🚀 Explore Career Paths & Tech Roadmaps
                            </button>
                        </div>
                    )}
                    {messages.map((msg, index) => (
                        msg.role === 'user'
                            ? <UserMessage key={index} text={msg.text} image={msg.image} />
                            : <ModelMessage key={index} message={msg} />
                    ))}
                    {isTyping && (
                        <div className="w-full max-w-full">
                            <TypingIndicator />
                        </div>
                    )}
                    {chatError && (
                        <div className="py-2">
                            <div className="bg-[var(--color-danger-bg)] border border-[var(--color-danger-border)] text-[var(--color-danger-text)] p-3 rounded-xl text-sm flex items-center justify-between">
                                <span>{chatError}</span>
                                <button
                                    onClick={handleRetrySendMessage}
                                    className="font-semibold bg-[var(--color-danger-text)]/10 hover:bg-[var(--color-danger-text)]/20 text-[var(--color-danger-text)] py-1 px-3 rounded-lg transition-colors ml-4"
                                >
                                    Retry
                                </button>
                            </div>
                        </div>
                    )}
                    <div ref={chatEndRef} />
                </div>
            </div>

            {/* Centered ChatGPT-like Bottom Input Bar */}
            <div className="p-4 bg-[var(--color-surface-primary)]/85 backdrop-blur-md border-t border-[var(--color-border)]">
                <div className="max-w-4xl mx-auto w-full relative">
                    {previewUrl && (
                        <div className="absolute bottom-full left-0 mb-2 p-2 bg-[var(--color-background-start)] rounded-xl border border-[var(--color-border)] shadow-lg">
                            <img src={previewUrl} alt="Preview" className="h-24 w-auto rounded-lg" />
                            <button
                                onClick={handleRemoveImage}
                                className="absolute -top-2 -right-2 bg-[var(--color-surface-secondary)] rounded-full text-[var(--color-text-primary)] hover:bg-[var(--color-surface-tertiary)] shadow"
                            >
                                <XCircleIcon className="w-5 h-5" />
                            </button>
                        </div>
                    )}
                    <div className="relative rounded-2xl bg-[var(--color-surface-secondary)] border border-[var(--color-border)] focus-within:border-[var(--color-accent-text)] focus-within:ring-2 focus-within:ring-[var(--color-accent-ring)] transition shadow-inner">
                        <textarea
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSendMessage();
                                }
                            }}
                            placeholder="Type a message, ask for guidance, or explore career ideas..."
                            className="w-full bg-transparent border-0 rounded-2xl p-3 sm:p-3.5 pr-36 text-sm sm:text-base text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] resize-none focus:outline-none"
                            rows={2}
                            disabled={isTyping || isRecording}
                        />
                        <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
                            <button
                                onClick={handleToggleRecording}
                                disabled={isTyping}
                                className={`p-2 transition rounded-xl hover:bg-[var(--color-surface-tertiary)] ${isRecording ? 'text-red-500' : 'text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)]'}`}
                                aria-label={isRecording ? 'Stop recording' : 'Start recording'}
                                title={isRecording ? 'Stop recording' : 'Start voice typing'}
                            >
                                {isRecording ? <StopCircleIcon className="w-5 h-5 animate-pulse" /> : <MicrophoneIcon className="w-5 h-5" />}
                            </button>
                            <input type="file" ref={fileInputRef} onChange={handleImageSelect} accept="image/*" className="hidden" />
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                disabled={isTyping || !!selectedImage || isRecording}
                                className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-xl hover:bg-[var(--color-surface-tertiary)]"
                                aria-label="Attach image"
                                title="Upload image or screenshot"
                            >
                                <PaperclipIcon className="w-5 h-5" />
                            </button>
                            <button
                                onClick={handleSendMessage}
                                disabled={(!input.trim() && !selectedImage) || isTyping || isRecording}
                                className="bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-40 text-white font-bold p-2.5 rounded-xl shadow-md transition duration-200 active:scale-95"
                                aria-label="Send message"
                                title="Send"
                            >
                                <SendIcon className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default GeneralChat;