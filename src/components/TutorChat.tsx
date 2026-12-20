import toast from "react-hot-toast";
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { exportChatToPdf } from '../utils/pdfExportService';
import { getTutorResponseStream, formatCode, generateQuiz, generateFlashcards } from '../services/geminiService';
import { getTutorChatHistory, saveTutorChatSession, saveQuizResult, deleteTutorChatSession } from '../services/authService';
import { Curriculum, ChatMessage, Quiz, QuizRecord, FlashcardDeck, Flashcard } from '../types';
import TopicSelector from './TopicSelector';
import FlashcardPanel from './FlashcardPanel';
import Spinner from './Spinner';
import { ACADEMIC_DATA } from '../constants';
import { PaperclipIcon } from './icons/PaperclipIcon';
import { XCircleIcon } from './icons/XCircleIcon';
import { SendIcon } from './icons/SendIcon';
import { UserMessage, ModelMessage } from './ChatMessage';
import { CodeBracketIcon } from './icons/CodeBracketIcon';
import { fileToDataUrl } from '../utils/fileUtils';
import { ChatBubbleIcon } from './icons/ChatBubbleIcon';
import { QuestionMarkCircleIcon } from './icons/QuestionMarkCircleIcon';
import DoubtSolver from './DoubtSolver';
import { ArrowUturnLeftIcon } from './icons/ArrowUturnLeftIcon';
import { ShareIcon } from './icons/ShareIcon';
import { PdfIcon } from './icons/PdfIcon';
import { TrashIcon } from './icons/TrashIcon';
import TypingIndicator from './TypingIndicator';
import { QuizIcon } from './icons/QuizIcon';
import { MicrophoneIcon } from './icons/MicrophoneIcon';
import { StopCircleIcon } from './icons/StopCircleIcon';
import { useSpeechToText } from '../hooks/useSpeechToText';

type TutorMode = 'selector' | 'chat' | 'doubt';

const TutorChat: React.FC = () => {
    const [tutorMode, setTutorMode] = useState<TutorMode>('selector');
    const [curriculum, setCurriculum] = useState<Curriculum>('Programming Help');
    const [subject, setSubject] = useState<string>(ACADEMIC_DATA['Programming Help'].subjects[0]);

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
    const [input, setInput] = useState('');
    const [selectedImage, setSelectedImage] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [isTyping, setIsTyping] = useState(false);
    const [isFormatting, setIsFormatting] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [chatError, setChatError] = useState<string | null>(null);

    // --- Quiz State ---
    const [quiz, setQuiz] = useState<Quiz | null>(null);
    const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
    const [quizError, setQuizError] = useState<string | null>(null);
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
    const [userAnswers, setUserAnswers] = useState<(string | null)[]>([]);
    const [quizCompleted, setQuizCompleted] = useState(false);
    // ------------------

    // --- Flashcard State ---
    const [flashcardDecks, setFlashcardDecks] = useState<FlashcardDeck[]>([]);
    const [generatingDeckForIndex, setGeneratingDeckForIndex] = useState<number | null>(null);
    const [activeDeckIndex, setActiveDeckIndex] = useState<number | null>(null); // which message's deck is shown
    const [flashcardError, setFlashcardError] = useState<string | null>(null);
    // -----------------------

    const chatEndRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const chatContainerRef = useRef<HTMLDivElement>(null);
    const flashcardDecksRef = useRef<FlashcardDeck[]>([]); // kept in sync for unload saves

    const { isRecording, toggleRecording: handleToggleRecording } = useSpeechToText((transcript: string) => {
        setInput((prev: string) => prev + transcript + " ");
    });

    const [isSessionStarted, setIsSessionStarted] = useState(false);
    const messagesRef = useRef(messages);
    const sessionDetailsRef = useRef({ id: currentSessionId, curriculum, subject });
    const lastUserMessageRef = useRef<ChatMessage | null>(null);


    useEffect(() => {
        messagesRef.current = messages;
        sessionDetailsRef.current = { id: currentSessionId, curriculum, subject };
        flashcardDecksRef.current = flashcardDecks;
    }, [messages, currentSessionId, curriculum, subject, flashcardDecks]);

    // Save chat when component unmounts (navigating away within app)
    useEffect(() => {
        return () => {
            if (isSessionStarted && sessionDetailsRef.current.id && messagesRef.current.length > 1) {
                const msgsToSave = messagesRef.current.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
                saveTutorChatSession({
                    id: sessionDetailsRef.current.id,
                    curriculum: sessionDetailsRef.current.curriculum,
                    subject: sessionDetailsRef.current.subject,
                    lastUpdatedAt: new Date().toISOString(),
                    messages: msgsToSave,
                    flashcardDecks: flashcardDecksRef.current,
                });
            }
        };
    }, [isSessionStarted]);

    // Safety net: also save when browser tab is closed / page refreshed
    useEffect(() => {
        const handleBeforeUnload = () => {
            if (isSessionStarted && sessionDetailsRef.current.id && messagesRef.current.length > 1) {
                const msgsToSave = messagesRef.current.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
                saveTutorChatSession({
                    id: sessionDetailsRef.current.id,
                    curriculum: sessionDetailsRef.current.curriculum,
                    subject: sessionDetailsRef.current.subject,
                    lastUpdatedAt: new Date().toISOString(),
                    messages: msgsToSave,
                    flashcardDecks: flashcardDecksRef.current,
                });
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isSessionStarted]);



    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isTyping, chatError]);

    useEffect(() => {
        if (selectedImage) {
            const objectUrl = URL.createObjectURL(selectedImage);
            setPreviewUrl(objectUrl);
            return () => URL.revokeObjectURL(objectUrl);
        } else {
            setPreviewUrl(null);
        }
    }, [selectedImage]);

    const resetQuizState = () => {
        setQuiz(null);
        setIsGeneratingQuiz(false);
        setQuizError(null);
        setCurrentQuestionIndex(0);
        setUserAnswers([]);
        setQuizCompleted(false);
    };

    const handleStartSession = useCallback(async () => {
        const history = await getTutorChatHistory().catch(() => {
            toast.error('Could not load tutor history. Please try again.');
            return null;
        });
        if (!history) return;
        const savedSessions = history
            .filter(s => s.curriculum === curriculum && s.subject === subject)
            .sort((a, b) => new Date(b.lastUpdatedAt).getTime() - new Date(a.lastUpdatedAt).getTime());

        const latestSession = savedSessions[0];

        if (latestSession && latestSession.messages.length > 0) {
            setMessages(latestSession.messages);
            setCurrentSessionId(latestSession.id);
            // Restore flashcard decks from the saved session
            if (latestSession.flashcardDecks) {
                setFlashcardDecks(latestSession.flashcardDecks);
            }
        } else {
            let initialMessage = `Hi! I'm Vidya AI, your personal tutor for ${subject}. How can I help you today? You can ask me questions or upload an image of a problem.`;
            if (curriculum === 'Programming Help') {
                initialMessage = `Hi! I'm Vidya AI, your expert coding mentor for ${subject}. Ask me to explain a concept, debug your code, or show you best practices!`;
            }
            setMessages([{ role: 'model', text: initialMessage, image: undefined }]);
            setCurrentSessionId(`session-${crypto.randomUUID()}`); // Create a new unique ID
        }

        setIsSessionStarted(true);
    }, [curriculum, subject]);

    const handleChangeTopic = useCallback(() => {
        if (isSessionStarted && sessionDetailsRef.current.id && messagesRef.current.length > 1) {
            saveTutorChatSession({
                id: sessionDetailsRef.current.id,
                curriculum: sessionDetailsRef.current.curriculum,
                subject: sessionDetailsRef.current.subject,
                lastUpdatedAt: new Date().toISOString(),
                messages: messagesRef.current,
                flashcardDecks: flashcardDecksRef.current,
            }).catch(console.error);
        }
        setIsSessionStarted(false);
        setMessages([]);
        setSubject('');
        setCurrentSessionId(null);
        setFlashcardDecks([]);
        setActiveDeckIndex(null);
        resetQuizState();
    }, [isSessionStarted]);

    const handleNewChat = useCallback(() => {
        const newSessionId = `session-${crypto.randomUUID()}`;
        setCurrentSessionId(newSessionId);

        const { curriculum, subject } = sessionDetailsRef.current;
        let initialMessage = `Hi! I'm Vidya AI, your personal tutor for ${subject}. How can I help you today? You can ask me questions or upload an image of a problem.`;
        if (curriculum === 'Programming Help') {
            initialMessage = `Hi! I'm Vidya AI, your expert coding mentor for ${subject}. Ask me to explain a concept, debug your code, or show you best practices!`;
        }
        setMessages([{ role: 'model', text: initialMessage, image: undefined }]);
        setInput('');
        setSelectedImage(null);
        setPreviewUrl(null);
        setFlashcardDecks([]);
        setActiveDeckIndex(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
        resetQuizState();
    }, []);

    const handleClearChat = useCallback(async () => {
        if (messages.length <= 1) return;
        if (!window.confirm("Are you sure you want to clear this tutor conversation?")) {
            return;
        }

        try {
            if (currentSessionId) {
                await deleteTutorChatSession(currentSessionId);
            }
            const { curriculum, subject } = sessionDetailsRef.current;
            let initialMessage = `Hi! I'm Vidya AI, your personal tutor for ${subject}. How can I help you today? You can ask me questions or upload an image of a problem.`;
            if (curriculum === 'Programming Help') {
                initialMessage = `Hi! I'm Vidya AI, your expert coding mentor for ${subject}. Ask me to explain a concept, debug your code, or show you best practices!`;
            }
            setMessages([{ role: 'model', text: initialMessage, image: undefined }]);
            messagesRef.current = [{ role: 'model', text: initialMessage, image: undefined }];
            setInput('');
            setSelectedImage(null);
            setPreviewUrl(null);
            setFlashcardDecks([]);
            setActiveDeckIndex(null);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
            resetQuizState();
            toast.success("Tutor chat cleared!");
        } catch (err: any) {
            console.error("Failed to delete session:", err);
            toast.error("Failed to clear session.");
        }
    }, [currentSessionId, messages]);

    const handleSendMessage = useCallback(async () => {
        if ((!input.trim() && !selectedImage) || isTyping || isFormatting || isRecording) return;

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
            const stream = await getTutorResponseStream(
                sessionDetailsRef.current.curriculum,
                sessionDetailsRef.current.subject,
                currentHistory,
                userMessageText,
                imagePayload
            );
            let responseText = '';
            setMessages(prev => [...prev, { role: 'model', text: '', image: undefined }]);

            for await (const chunk of stream) {
                responseText += chunk.text;
                setMessages(prev => {
                    const newMessages = [...prev];
                    newMessages[newMessages.length - 1] = { role: 'model', text: responseText, image: undefined };
                    return newMessages;
                });
            }

            // Auto-save after every complete AI response (survives page refresh)
            if (sessionDetailsRef.current.id && responseText) {
                const currentMsgs:ChatMessage[] = [...currentHistory,newMessage,{role:'model',text:responseText}];
                const msgsToSave = currentMsgs.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
                saveTutorChatSession({
                    id: sessionDetailsRef.current.id,
                    curriculum: sessionDetailsRef.current.curriculum,
                    subject: sessionDetailsRef.current.subject,
                    lastUpdatedAt: new Date().toISOString(),
                    messages: msgsToSave,
                    flashcardDecks:flashcardDecksRef.current,
                }).catch(console.error);
            }
        } catch (error) {
            console.error("Error from AI tutor:", error);
            setChatError((error as Error).message);
        } finally {
            setIsTyping(false);
        }
    }, [input, selectedImage, isTyping, isFormatting, isRecording, messages]);

    // ── Flashcard generation ──────────────────────────────────────────────────
    const handleGenerateFlashcards = useCallback(async (messageIndex: number, messageText: string) => {
        if (generatingDeckForIndex !== null) return;
        // If deck already exists for this message, just toggle it open
        const existing = flashcardDecks.find(d => d.messageIndex === messageIndex);
        if (existing) {
            setActiveDeckIndex(activeDeckIndex === messageIndex ? null : messageIndex);
            return;
        }

        setGeneratingDeckForIndex(messageIndex);
        setFlashcardError(null);
        try {
            const pairs = await generateFlashcards(messageText, 6);
            if (!pairs.length) {
                setFlashcardError('Could not generate flashcards for this response.');
                return;
            }
            const today = new Date().toISOString();
            const newDeck: FlashcardDeck = {
                id: `deck-${Date.now()}`,
                title: `Cards from ${sessionDetailsRef.current.subject}`,
                messageIndex,
                createdAt: today,
                cards: pairs.map((p, i): Flashcard => ({
                    id: `card-${Date.now()}-${i}`,
                    question: p.question,
                    answer: p.answer,
                    interval: 1,
                    easeFactor: 2.5,
                    repetitions: 0,
                    nextReviewDate: today,
                    createdAt: today,
                })),
            };
            setFlashcardDecks(prev => [...prev, newDeck]);
            setActiveDeckIndex(messageIndex);
        } catch (err: any) {
            setFlashcardError(err.message || 'Failed to generate flashcards.');
        } finally {
            setGeneratingDeckForIndex(null);
        }
    }, [flashcardDecks, activeDeckIndex, generatingDeckForIndex]);

    const handleUpdateDeck = useCallback((updatedDeck: FlashcardDeck) => {
        setFlashcardDecks(prev => prev.map(d => d.id === updatedDeck.id ? updatedDeck : d));
    }, []);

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
            const stream = await getTutorResponseStream(
                sessionDetailsRef.current.curriculum,
                sessionDetailsRef.current.subject,
                currentHistory,
                text,
                imagePayload
            );
            let responseText = '';
            setMessages([...currentHistory,lastMessage,{role:'model',text:''}]);

            for await (const chunk of stream) {
                responseText += chunk.text;
                setMessages(prev => {
                    const newMessages = [...prev];
                    newMessages[newMessages.length - 1] = { role: 'model', text: responseText, image: undefined };
                    return newMessages;
                });
            }
            // Auto-save after every complete AI response (survives page refresh)
            if (sessionDetailsRef.current.id && responseText) {
                const currentMsgs:ChatMessage[] = [...currentHistory,lastMessage,{role:'model',text:responseText}];
                const msgsToSave = currentMsgs.map(m => ({ ...m, image: m.image?.startsWith('blob:') ? undefined : m.image }));
                saveTutorChatSession({
                    id: sessionDetailsRef.current.id,
                    curriculum: sessionDetailsRef.current.curriculum,
                    subject: sessionDetailsRef.current.subject,
                    lastUpdatedAt: new Date().toISOString(),
                    messages: msgsToSave,
                    flashcardDecks:flashcardDecksRef.current,
                }).catch(console.error);
            }
        } catch (error) {
            console.error("Error from AI tutor on retry:", error);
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

    const formatChatForSharing = (chatMessages: ChatMessage[], chatSubject: string, chatCurriculum: Curriculum): string => {
        let shareText = `AI Tutor Chat: ${chatSubject} (${chatCurriculum})\n\n---\n\n`;

        chatMessages.forEach(msg => {
            const prefix = msg.role === 'user' ? 'You' : 'Vidya AI';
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

    const handleShareChat = useCallback(async () => {
        if (messages.length <= 1) return;
        if (!navigator.share) {
            alert("Sharing is not supported on this browser.");
            return;
        }

        const shareText = formatChatForSharing(
            messages,
            sessionDetailsRef.current.subject,
            sessionDetailsRef.current.curriculum
        );

        try {
            await navigator.share({
                title: `AI Tutor Chat: ${sessionDetailsRef.current.subject}`,
                text: shareText,
            });
        } catch (error) {
            console.error("Error sharing chat:", error);
        }
    }, [messages]);

    const handleExportPdf = useCallback(async () => {
        if (messages.length <= 1) return;
        setIsExporting(true);

        try {
            exportChatToPdf(messages, subject, curriculum);
            toast.success("Study notes PDF exported!");
        } catch (error) {
            console.error("Error exporting PDF:", error);
            toast.error("Failed to export PDF.");
        } finally {
            setIsExporting(false);
        }
    }, [messages, subject, curriculum]);

    const handleFormatCode = useCallback(async () => {
        if (!input.trim() || isFormatting || isTyping) return;

        setIsFormatting(true);
        try {
            const formattedCode = await formatCode(input);
            setInput(formattedCode);
        } catch (error) {
            console.error("Failed to format code:", error);
            // We could show a toast or a temporary error message here.
        } finally {
            setIsFormatting(false);
        }
    }, [input, isFormatting, isTyping]);

    const handleGenerateQuiz = useCallback(async () => {
        resetQuizState();
        setIsGeneratingQuiz(true);
        try {
            const result = await generateQuiz(sessionDetailsRef.current.curriculum, sessionDetailsRef.current.subject);
            if (result.questions && result.questions.length > 0) {
                setQuiz(result);
                setUserAnswers(new Array(result.questions.length).fill(null));
            } else {
                setQuizError("The AI couldn't generate a quiz for this topic. Please try again.");
            }
        } catch (err: any) {
            setQuizError(err.message || "An unexpected error occurred.");
        } finally {
            setIsGeneratingQuiz(false);
        }
    }, []);

    const handleAnswerSelect = (questionIndex: number, answer: string) => {
        setUserAnswers(prev => {
            const newAnswers = [...prev];
            newAnswers[questionIndex] = answer;
            return newAnswers;
        });
    };

    const handleSubmitQuiz = () => {
        if (!quiz) return;
        const score = userAnswers.reduce((acc, answer, index) => {
            return answer === quiz.questions[index].correct_answer ? acc + 1 : acc;
        }, 0);

        const quizRecord: QuizRecord = {
            quizTitle: `Quiz on ${sessionDetailsRef.current.subject} (${sessionDetailsRef.current.curriculum})`,
            score: score,
            totalQuestions: quiz.questions.length,
            missed: quiz.questions.filter((q,i)=>userAnswers[i]!==q.correct_answer)
              .map(q=>({question:q.question, answer:q.correct_answer, explanation:q.explanation})),
            completedAt: new Date().toISOString()
        };
        saveQuizResult(quizRecord).catch(()=>toast.error('Quiz result could not be saved.'));
        setQuizCompleted(true);
    };

    if (tutorMode === 'selector') {
        return (
            <div className="p-4 md:p-8 flex flex-col justify-center items-center h-full">
                <div className="text-center mb-8">
                    <h2 className="text-2xl font-bold text-[var(--color-text-primary)]">AI Tutor</h2>
                    <p className="text-[var(--color-text-secondary)]">How would you like to get help today?</p>
                </div>
                <div className="w-full max-w-2xl grid grid-cols-1 md:grid-cols-2 gap-6">
                    <button
                        onClick={() => setTutorMode('chat')}
                        className="flex flex-col items-center justify-center text-center p-6 bg-[var(--color-surface-primary)] border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-surface-secondary)]/50 hover:border-[var(--color-accent-text)] transition-all duration-200 transform hover:-translate-y-1"
                    >
                        <ChatBubbleIcon className="w-12 h-12 text-[var(--color-accent-text)] mb-3" />
                        <h3 className="text-lg font-semibold text-[var(--color-text-primary)]">Start a Conversation</h3>
                        <p className="text-sm text-[var(--color-text-secondary)] mt-1">Engage in a full chat session with the AI Tutor on any topic.</p>
                    </button>
                    <button
                        onClick={() => setTutorMode('doubt')}
                        className="flex flex-col items-center justify-center text-center p-6 bg-[var(--color-surface-primary)] border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-surface-secondary)]/50 hover:border-[var(--color-accent-text)] transition-all duration-200 transform hover:-translate-y-1"
                    >
                        <QuestionMarkCircleIcon className="w-12 h-12 text-[var(--color-accent-text)] mb-3" />
                        <h3 className="text-lg font-semibold text-[var(--color-text-primary)]">Solve a Specific Doubt</h3>
                        <p className="text-sm text-[var(--color-text-secondary)] mt-1">Upload an image or text of a single problem for a step-by-step solution.</p>
                    </button>
                </div>
            </div>
        );
    }

    if (tutorMode === 'doubt') {
        return <DoubtSolver onBack={() => setTutorMode('selector')} />;
    }

    // if (tutorMode === 'chat')
    if (!isSessionStarted) {
        return (
            <div className="p-4 md:p-6 flex justify-center items-center h-full">
                <div className="w-full max-w-lg bg-[var(--color-surface-primary)] border border-[var(--color-border)] rounded-lg p-6 space-y-4 relative">
                    <button
                        onClick={() => setTutorMode('selector')}
                        className="absolute top-4 left-4 p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] transition rounded-full hover:bg-[var(--color-surface-secondary)]"
                        aria-label="Go back"
                        title="Go back"
                    >
                        <ArrowUturnLeftIcon className="w-6 h-6" />
                    </button>
                    <h2 className="text-xl font-bold text-[var(--color-text-primary)] text-center pt-8">Start AI Tutor Session</h2>
                    <TopicSelector
                        curriculum={curriculum}
                        setCurriculum={setCurriculum}
                        subject={subject}
                        setSubject={setSubject}
                        disabled={false}
                    />
                    <button
                        onClick={handleStartSession}
                        className="w-full bg-[var(--color-accent-bg)] hover:bg-[var(--color-accent-bg-hover)] text-[var(--color-text-on-accent)] font-bold py-2 px-4 rounded-md transition duration-200"
                    >
                        Start Session
                    </button>
                </div>
            </div>
        );
    }

    const renderQuiz = () => {
        if (isGeneratingQuiz) {
            return <div className="flex-1 flex flex-col justify-center items-center"><Spinner /><p className="mt-2 text-[var(--color-text-secondary)]">Generating your quiz...</p></div>;
        }
        if (quizError) {
            return <div className="flex-1 flex flex-col justify-center items-center p-4">
                <div className="bg-[var(--color-danger-bg)] border border-[var(--color-danger-border)] text-[var(--color-danger-text)] p-4 rounded-md text-center max-w-md">
                    <p className="font-semibold mb-1">Failed to generate quiz</p>
                    <p className="text-sm mb-4">{quizError}</p>
                    <div className="flex justify-center items-center gap-4">
                        <button onClick={resetQuizState} className="font-semibold text-sm bg-transparent hover:bg-[var(--color-danger-text)]/10 text-[var(--color-danger-text)] py-1 px-3 rounded-md transition-colors border border-[var(--color-danger-text)]">
                            Back to Chat
                        </button>
                        <button onClick={handleGenerateQuiz} className="font-semibold text-sm bg-[var(--color-danger-text)]/10 hover:bg-[var(--color-danger-text)]/20 text-[var(--color-danger-text)] py-1 px-3 rounded-md transition-colors">
                            Retry
                        </button>
                    </div>
                </div>
            </div>;
        }
        if (!quiz) return null;

        if (quizCompleted) {
            const score = userAnswers.reduce((acc, answer, index) => {
                return answer === quiz.questions[index].correct_answer ? acc + 1 : acc;
            }, 0);
            return (
                <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
                    <div className="text-center mb-6">
                        <h3 className="text-2xl font-bold text-[var(--color-text-primary)]">Quiz Results</h3>
                        <p className="text-lg text-[var(--color-accent-text)] font-semibold">You scored {score} out of {quiz.questions.length}</p>
                    </div>
                    {quiz.questions.map((q, index) => {
                        const userAnswer = userAnswers[index];
                        const isCorrect = userAnswer === q.correct_answer;
                        return (
                            <div key={index} className={`p-4 rounded-lg border ${isCorrect ? 'bg-[var(--color-success-bg)] border-[var(--color-success-border)]' : 'bg-[var(--color-danger-bg)] border-[var(--color-danger-border)]'}`}>
                                <p className="font-semibold text-[var(--color-text-primary)] mb-2">{index + 1}. {q.question}</p>
                                <p className="text-sm"><span className={`font-bold ${isCorrect ? 'text-[var(--color-success-text)]' : 'text-[var(--color-danger-text)]'}`}>Your Answer:</span> {userAnswer || "Not answered"}</p>
                                {!isCorrect && <p className="text-sm"><span className="font-bold text-[var(--color-success-text)]">Correct Answer:</span> {q.correct_answer}</p>}
                                <p className="mt-2 pt-2 border-t border-[var(--color-border)] text-sm text-[var(--color-text-secondary)]"><span className="font-semibold">Explanation:</span> {q.explanation}</p>
                            </div>
                        );
                    })}
                    <div className="text-center mt-6 flex justify-center items-center gap-4">
                        <button onClick={resetQuizState} className="bg-[var(--color-surface-secondary)] hover:bg-[var(--color-surface-tertiary)] text-[var(--color-text-primary)] font-semibold py-2 px-4 rounded-md transition duration-200">
                            Back to Chat
                        </button>
                        <button onClick={handleGenerateQuiz} className="bg-[var(--color-accent-bg)] hover:bg-[var(--color-accent-bg-hover)] text-[var(--color-text-on-accent)] font-bold py-2 px-4 rounded-md transition duration-200">
                            Start New Quiz
                        </button>
                    </div>
                </div>
            );
        }

        const currentQ = quiz.questions[currentQuestionIndex];
        return (
            <div className="flex-1 overflow-y-auto p-4 md:p-6">
                <div className="max-w-3xl mx-auto">
                    <p className="text-sm text-center text-[var(--color-text-secondary)] mb-2">Question {currentQuestionIndex + 1} of {quiz.questions.length}</p>
                    <p className="text-lg font-semibold text-[var(--color-text-primary)] mb-4">{currentQ.question}</p>
                    <div className="space-y-3">
                        {currentQ.options.map(option => (
                            <button
                                key={option}
                                onClick={() => handleAnswerSelect(currentQuestionIndex, option)}
                                className={`w-full text-left p-3 border rounded-lg transition-colors duration-200 ${userAnswers[currentQuestionIndex] === option ? 'bg-[var(--color-accent-bg)] border-[var(--color-accent-text)] text-[var(--color-text-on-accent)]' : 'bg-[var(--color-surface-primary)] border-[var(--color-border)] hover:bg-[var(--color-surface-secondary)]'}`}
                            >
                                {option}
                            </button>
                        ))}
                    </div>
                    <div className="flex justify-between items-center mt-6">
                        <button
                            onClick={() => setCurrentQuestionIndex(p => Math.max(0, p - 1))}
                            disabled={currentQuestionIndex === 0}
                            className="font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:opacity-50"
                        >
                            Previous
                        </button>
                        {currentQuestionIndex === quiz.questions.length - 1 ? (
                            <button
                                onClick={handleSubmitQuiz}
                                disabled={userAnswers.includes(null)}
                                className="bg-[var(--color-accent-bg)] hover:bg-[var(--color-accent-bg-hover)] disabled:bg-[var(--color-surface-tertiary)] text-[var(--color-text-on-accent)] font-bold py-2 px-4 rounded-md transition duration-200"
                            >
                                Submit
                            </button>
                        ) : (
                            <button
                                onClick={() => setCurrentQuestionIndex(p => Math.min(quiz.questions.length - 1, p + 1))}
                                disabled={currentQuestionIndex === quiz.questions.length - 1}
                                className="bg-[var(--color-accent-bg)] hover:bg-[var(--color-accent-bg-hover)] disabled:bg-[var(--color-surface-tertiary)] text-[var(--color-text-on-accent)] font-bold py-2 px-4 rounded-md transition duration-200"
                            >
                                Next
                            </button>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    const renderChat = () => (
        <>
            <div ref={chatContainerRef} className="flex-1 overflow-y-auto p-4 sm:p-6">
                <div className="max-w-4xl mx-auto w-full space-y-4">
                    {messages.map((msg, index) => {
                        const deckForThisMsg = flashcardDecks.find(d => d.messageIndex === index);
                        const isActiveDeck = activeDeckIndex === index;
                        const isGeneratingForThis = generatingDeckForIndex === index;
                        const hasEnoughText = msg.role === 'model' && msg.text && msg.text.split(' ').length > 20;
                        return (
                            <div key={index}>
                                {msg.role === 'user'
                                    ? <UserMessage text={msg.text} image={msg.image} />
                                    : (
                                        <div>
                                            <ModelMessage message={msg} />
                                            {/* Flashcard button below each AI response */}
                                            {hasEnoughText && (
                                                <div className="ml-1 mt-1.5 flex items-center gap-2">
                                                    <button
                                                        onClick={() => handleGenerateFlashcards(index, msg.text)}
                                                        disabled={isGeneratingForThis}
                                                        className={`flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-all ${
                                                            deckForThisMsg
                                                                ? 'border-[var(--color-accent-text)]/40 text-[var(--color-accent-text)] bg-[var(--color-accent-bg)]/10 hover:bg-[var(--color-accent-bg)]/20'
                                                                : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] hover:border-[var(--color-accent-text)]/40'
                                                        }`}
                                                        title={deckForThisMsg ? 'Toggle flashcards' : 'Generate flashcards from this response'}
                                                    >
                                                        {isGeneratingForThis ? <Spinner /> : '🃏'}
                                                        {isGeneratingForThis ? 'Generating...' : deckForThisMsg ? (isActiveDeck ? 'Hide Flashcards' : `${deckForThisMsg.cards.length} Cards`) : 'Make Flashcards'}
                                                    </button>
                                                    {flashcardError && generatingDeckForIndex === null && index === messages.length - 1 && (
                                                        <span className="text-[11px] text-red-400">{flashcardError}</span>
                                                    )}
                                                </div>
                                            )}
                                            {/* Show flashcard panel inline */}
                                            {deckForThisMsg && isActiveDeck && (
                                                <div className="mt-2 ml-1 w-full max-w-2xl">
                                                    <FlashcardPanel
                                                        deck={deckForThisMsg}
                                                        onUpdateDeck={handleUpdateDeck}
                                                        onClose={() => setActiveDeckIndex(null)}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    )
                                }
                            </div>
                        );
                    })}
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

            {/* Centered ChatGPT-style Bottom Bar */}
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
                            placeholder="Ask a question, describe a formula or problem, or use the mic..."
                            className="w-full bg-transparent border-0 rounded-2xl p-3 sm:p-3.5 pr-48 text-sm sm:text-base text-[var(--color-text-primary)] placeholder-[var(--color-text-secondary)] resize-none focus:outline-none"
                            rows={2}
                            disabled={isTyping || isFormatting || isRecording}
                        />
                        <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
                            {curriculum === 'Programming Help' && (
                                <button
                                    onClick={handleFormatCode}
                                    disabled={!input.trim() || isFormatting || isTyping || isRecording}
                                    className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-xl hover:bg-[var(--color-surface-tertiary)]"
                                    aria-label="Format code"
                                    title="Format Code"
                                >
                                    {isFormatting ? <Spinner /> : <CodeBracketIcon className="w-5 h-5" />}
                                </button>
                            )}
                            <button
                                onClick={handleToggleRecording}
                                disabled={isTyping || isFormatting}
                                className={`p-2 transition rounded-xl hover:bg-[var(--color-surface-tertiary)] ${isRecording ? 'text-red-500' : 'text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)]'}`}
                                aria-label={isRecording ? 'Stop recording' : 'Start recording'}
                                title={isRecording ? 'Stop recording' : 'Start voice typing'}
                            >
                                {isRecording ? <StopCircleIcon className="w-5 h-5 animate-pulse" /> : <MicrophoneIcon className="w-5 h-5" />}
                            </button>
                            <input type="file" ref={fileInputRef} onChange={handleImageSelect} accept="image/*" className="hidden" />
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                disabled={isTyping || isFormatting || !!selectedImage || isRecording}
                                className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-xl hover:bg-[var(--color-surface-tertiary)]"
                                aria-label="Attach image"
                                title="Attach photo or question"
                            >
                                <PaperclipIcon className="w-5 h-5" />
                            </button>
                            <button
                                onClick={handleSendMessage}
                                disabled={(!input.trim() && !selectedImage) || isTyping || isFormatting || isRecording}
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
        </>
    );

    return (
        <div className="flex flex-col h-full bg-transparent">
            <header className="px-4 py-3 bg-[var(--color-surface-primary)]/80 backdrop-blur-md border-b border-[var(--color-border)] z-10">
                <div className="max-w-4xl mx-auto w-full flex items-center justify-between">
                    <div>
                        <h2 className="text-base sm:text-lg font-bold text-[var(--color-text-primary)]">AI Tutor: {subject} ({curriculum})</h2>
                        <div className="flex items-center gap-3 mt-0.5">
                            <button
                                onClick={handleNewChat}
                                className="text-xs text-[var(--color-accent-text)] hover:underline font-semibold"
                            >
                                Start New Chat
                            </button>
                            <span className="text-xs text-[var(--color-border)]">•</span>
                            <button
                                onClick={handleChangeTopic}
                                className="text-xs text-[var(--color-accent-text)] hover:underline font-semibold"
                            >
                                Change Topic
                            </button>
                            <span className="text-xs text-[var(--color-border)]">•</span>
                            <button
                                onClick={handleClearChat}
                                disabled={messages.length <= 1}
                                className="text-xs text-red-400 hover:text-red-300 hover:underline disabled:opacity-40 font-semibold"
                            >
                                Clear Chat
                            </button>
                        </div>
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={handleClearChat}
                            disabled={messages.length <= 1}
                            className="p-2 text-[var(--color-text-secondary)] hover:text-red-400 disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-full hover:bg-red-500/10"
                            aria-label="Clear Chat"
                            title="Clear Chat History"
                        >
                            <TrashIcon className="w-5 h-5" />
                        </button>
                        <button
                            onClick={handleGenerateQuiz}
                            disabled={isGeneratingQuiz || !!quiz}
                            className="p-2 text-[var(--color-text-secondary)] hover:text-[var(--color-accent-text)] disabled:text-[var(--color-surface-tertiary)] disabled:cursor-not-allowed transition rounded-full hover:bg-[var(--color-surface-secondary)]"
                            aria-label="Generate Quiz"
                            title="Generate Quiz from this session"
                        >
                            <QuizIcon className="w-5 h-5" />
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
            {isGeneratingQuiz || quiz ? renderQuiz() : renderChat()}
        </div>
    );
};

export default TutorChat;