import type {WeeklyPlan,Task} from '../types.ts';

// AI proposes positions only. Task content, state and timestamps come from the saved plan.
export function checkedSchedule(original:WeeklyPlan[], proposal:WeeklyPlan[]):WeeklyPlan[] {
    const pending = new Map<string,Task[]>();
    const done: {week:number,day:string,task:Task}[]=[];
    const invalid=()=>new Error('The proposed schedule changed your tasks. Your previous plan was kept.');
    for (const [week,w] of original.entries()) for(const d of w.daily_tasks) for(const task of d.tasks) {
        if(task.completed) done.push({week,day:d.day,task});
        else {
            const queue=pending.get(task.text) || [];
            queue.push(task);
            pending.set(task.text,queue);
        }
    }
    if(!Array.isArray(proposal) || !proposal.length || proposal.length>original.length+1) throw invalid();
    const weeks=proposal.map((week,i)=>{
        if(typeof week?.topic_focus!=='string'||!Array.isArray(week.daily_tasks)) throw invalid();
        const seen=new Set<string>();
        const days=week.daily_tasks.map(day=>{
            if(!/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/.test(day.day) || seen.has(day.day) || !Array.isArray(day.tasks)) throw invalid();
            seen.add(day.day);
            return {day:day.day,tasks:day.tasks.map(item=>{
                const task=pending.get(item.text)?.shift();
                if(!task) throw invalid();
                return task;
            })};
        });
        return {week:i+1,topic_focus:week.topic_focus,daily_tasks:days};
    });
    if([...pending.values()].some(q=>q.length)) throw invalid();
    for(const {week,day,task} of done){
        const days=weeks[week]?.daily_tasks;
        if(!days) throw invalid();
        let dest=days.find(d=>d.day===day);
        if(!dest){dest={day,tasks:[]}; days.push(dest)}
        dest.tasks.push(task);
    }
    return weeks;
}
