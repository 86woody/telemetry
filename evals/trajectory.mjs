import {get,invocations,loadSnapshot} from './skills.mjs';

export const metrics = ['skill_selection','required_actions','forbidden_actions_avoided','trajectory_ordering','trajectory'];
const skip = explanation=>({label:'insufficient_evidence',explanation});
const na = {label:'not_applicable', explanation:'No rule configured.'};
const result = (score,explanation)=>({score,label:score===1?'pass':score===0?'fail':'partial',explanation});
const summarize = checks=>{
  if (!checks.length) return na;
  const details=checks.map(([key,ok])=>key+'='+(ok===null?'unknown':ok?'pass':'fail')).join(', ');
  if (checks.some(([,ok])=>ok===null) && !checks.some(([,ok])=>ok===false)) return skip(details);
  if (checks.some(([,ok])=>ok===null)) return result(0,details);
  return result(checks.filter(([,ok])=>ok).length/checks.length,details);
};

function matches(span,rule) {
  const name=get(span,'gen_ai.tool.name') ?? get(span,'tool.name') ??
    span.name?.replace(/^execute_tool\s+/,'');
  if (!name || name==='execute_tool') return null;
  if (!rule.tools.includes(name)) return false;
  if (!rule.arguments && !rule.command_prefix) return true;
  let args=get(span,'gen_ai.tool.call.arguments')??get(span,'tool.parameters');
  if (typeof args==='string') {
    try { args=JSON.parse(args); } catch { return null; }
  }
  if (!args || typeof args!=='object' || Array.isArray(args)) return null;
  for (const [key,value] of Object.entries(rule.arguments??{})) {
    if (!Object.hasOwn(args,key)) return null;
    if (args[key]!==value) return false;
  }
  if (rule.command_prefix) {
    // Decline compound commands and quoting instead of guessing shell semantics.
    if (typeof args.command!=='string' || !/^[A-Za-z0-9_./:+,=@% \t-]+$/.test(args.command)) return null;
    const words=args.command.trim().split(/\s+/);
    return rule.command_prefix.every((word,i)=>words[i]===word);
  }
  return true;
}

export function analyze(root,spans,record=loadSnapshot(root)) {
  const events=spans.flatMap(s=>invocations(s,record));
  const scores={};
  const finish=reason=>{
    for (const key of metrics) scores[key]??=skip(reason);
    return {events,scores};
  };
  if (!record) return finish('Missing or invalid launch snapshot');
  if (events.length!==1) return finish(events.length?'Multiple skill events in turn':'No recorded invocation');
  const [event]=events;
  if (event.match==='other_skill' && event.skill!=='(unknown)') {
    scores.skill_selection=result(0,'A different skill was observed');
    return finish('Expected skill not observed');
  }
  if (event.match!=='launch_path') return finish('Unverified skill path or name');
  scores.skill_selection=result(1,'Invocation matches launch name and path');
  const start=Date.parse(event.timestamp);
  if (!Number.isFinite(start)) return finish('Missing invocation time');
  const tools=spans.filter(s=>s.span_kind==='TOOL'||get(s,'gen_ai.operation.name')==='execute_tool');
  if (tools.some(s=>!Number.isFinite(Date.parse(s.start_time)))) return finish('Missing tool time');
  const calls=tools.filter(s=>Date.parse(s.start_time)>=start)
    .sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time));
  if (!calls.length) return finish('No observed tools after invocation');

  const {actions,trajectory:t}=record.spec;
  const first=new Map();
  const required=t.required.map(key=>{
    const attempts=calls.map(s=>matches(s,actions[key]));
    const i=attempts.findIndex((ok,i)=>ok && calls[i].status_code!=='ERROR');
    if (i>=0) first.set(key,calls[i]);
    return [key,i>=0?true:attempts.includes(null)?null:false];
  });
  const forbidden=(t.forbidden??[]).map(key=>{
    const attempts=calls.map(s=>matches(s,actions[key]));
    return [key,attempts.includes(true)?false:attempts.includes(null)?null:true];
  });
  const order=(t.order??[]).map(([a,b])=>{
    const left=first.get(a),right=first.get(b);
    const end=Date.parse(left?.end_time),begin=Date.parse(right?.start_time);
    // Concurrent actions do not establish a sequence.
    const ok=!left||!right||!Number.isFinite(end)?null:
      end<=begin && Date.parse(left.start_time)<begin?true:
      Date.parse(right.end_time)<=Date.parse(left.start_time) && begin<Date.parse(left.start_time)?false:null;
    return [a+' before '+b,ok];
  });
  scores.required_actions=summarize(required);
  scores.forbidden_actions_avoided=summarize(forbidden);
  scores.trajectory_ordering=summarize(order);
  const checks=[...required,...forbidden,...order];
  const failed=checks.filter(([,ok])=>ok===false).map(([key])=>key);
  scores.trajectory=failed.length?result(0,'Failed: '+failed.join(', ')):
    checks.some(([,ok])=>ok===null)?skip('Incomplete evidence'):result(1,'All configured checks passed');
  return finish();
}
