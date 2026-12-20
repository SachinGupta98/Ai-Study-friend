import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkedSchedule} from '../src/utils/schedule.ts';
const finished={text:'A',completed:true,completedAt:'2026-12-01'};
const next={text:'B',completed:false};
const make=(tasks,day='Monday')=>[{week:1,topic_focus:'Trees',daily_tasks:[{day,tasks}]}];
test('Completed tasks keep the original day and timestamp',()=>{
 const result=checkedSchedule(make([finished,next]),make([{...next,completed:true}],'Friday'));
 assert.deepEqual(result[0].daily_tasks,[{day:'Friday',tasks:[next]},{day:'Monday',tasks:[finished]}]);
});
test('Missing, duplicate, invented and invalid tasks fail closed',()=>{
 for(const proposed of [[],make([]),make([next,next]),make([finished]),make([next],'Someday')])
   assert.throws(()=>checkedSchedule(make([next]),proposed));
});
