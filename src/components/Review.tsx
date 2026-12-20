import {useState} from 'react';
import type {QuizRecord} from '../types';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

function MathText({text}:{text:string}) {
  return <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]} disallowedElements={['img']}>{text}</ReactMarkdown>
}

export default function Review({quizzes=[],minutes=0}:{quizzes:QuizRecord[],minutes:number}) {
  const misses=quizzes.flatMap(q=>(q.missed || []).map(m=>({...m,title:q.quizTitle})));
  const [index,setIndex]=useState(0);
  const [shown,reveal]=useState(false);
  const card=misses[index];
  function move(next:number){setIndex(next);reveal(false)}
  function download(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(quizzes,null,2)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download='Vidya-quiz-history.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-primary)] p-5 grid gap-5 md:grid-cols-2">
    <div className="min-w-0">
      <p className="text-xs font-bold text-[var(--color-accent-text)]">{minutes} focus minutes · Last 10 quizzes</p>
      <h2 className="font-bold text-lg my-2">Quiz history</h2>
      {!quizzes.length && <p>Complete a tutor or document quiz to see your results here.</p>}
      <ol className="max-h-48 overflow-y-auto">
        {quizzes.map((q,i)=><li key={i} className="flex gap-3 py-1.5 text-sm">
          <span className="truncate flex-1" title={q.quizTitle}>{q.quizTitle}</span>
          <time>{new Date(q.completedAt).toLocaleDateString()}</time>
          <b>{q.score}/{q.totalQuestions}</b>
        </li>)}
      </ol>
      {!!quizzes.length && <button onClick={download} className="underline text-sm mt-3">Export quiz history</button>}
    </div>
    <div className="min-w-0 break-words rounded-xl p-4 bg-[var(--color-surface-secondary)]">
      <h2 className="font-bold mb-2">Review missed questions {card && ' · '+(index+1)+' / '+misses.length}</h2>
      {card ? <>
        <p className="text-xs mb-3">{card.title}</p>
        <MathText text={card.question}/>
        {shown && <div className="border-l-2 border-cyan-500 pl-3 mt-3"><MathText text={card.answer}/><MathText text={card.explanation}/></div>}
        <div className="flex gap-3 flex-wrap items-center mt-4 text-sm">
          <button onClick={()=>reveal(!shown)} className="rounded-lg bg-blue-600 px-3 py-2 text-white">{shown?'Hide answer':'Reveal answer'}</button>
          <button disabled={!index} className="disabled:opacity-40" onClick={()=>move(index-1)}>Previous</button>
          <button onClick={()=>move((index+1)%misses.length)}>{index+1===misses.length?'Restart':'Next'}</button>
        </div>
      </> : <p>New questions you miss will appear here for another attempt.</p>}
    </div>
  </section>
}
