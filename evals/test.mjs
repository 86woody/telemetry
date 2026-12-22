import assert from 'node:assert/strict';
import {createClient} from '@arizeai/phoenix-client';
import {batch,efficiency} from './evaluate.mjs';
import {snapshot} from './skills.mjs';
import {fileURLToPath} from 'node:url';
const context={trace_id:'a'.repeat(32),span_id:'b'.repeat(16)};
const root={context,span_kind:'AGENT',name:'invoke_agent',start_time:'2026-01-01T00:00:00Z',end_time:'2026-01-01T00:01:00Z',
 attributes:{'gen_ai.conversation.id':'s','gen_ai.input.messages':JSON.stringify([{role:'user',parts:[{text:'Read file'}]}]),
 'gen_ai.output.messages':[{role:'assistant',parts:[{text:'Read'}]}]}};
const tool={span_kind:'TOOL',name:'read',attributes:{'tool.parameters':'{"file":"a"}'},status_code:'OK'};
const tags=Object.fromEntries('openinference.project.name service.name service.namespace deployment.environment.name eval.enabled eval.cohort eval.suite eval.task.type eval.instructions.version eval.agent.version eval.mcp.config eval.dataset.version eval.repository eval.git.branch eval.git.commit eval.run.id otel.scope.name'.split(' ').map(k=>[k,'test-'+k]));
tags['eval.enabled']=false;
Object.assign(root.attributes,tags);
let examples, calls=0, rows=[root,tool,tool];
const client=createClient({options:{baseUrl:'http://127.0.0.1:6006',fetch:async req=>{
 const path=new URL(req.url).pathname;
 let data;
 if(path.endsWith('/spans')) data=rows;
 else if(path.endsWith('/upload')){
   const v=await req.json();
   assert.equal(v.span_ids[0],context.span_id);
   for(const [key,value] of Object.entries(tags)) assert.equal(v.metadata[0][key],value);
   examples=[{input:v.inputs[0],metadata:v.metadata[0],output:{},id:'id1',node_id:'node1',updated_at:root.start_time}];
   data={dataset_id:'ds1'};
 }else if(path.endsWith('/examples'))data={version_id:'ver',examples};
 else if(path.endsWith('/ds1'))data={name:'test',id:'ds1'};
 else if(path.endsWith('/arize_phoenix_version'))return new Response('23.1.0');
 else throw Error(path);
 return Response.json({data,next_cursor:null},{headers:{'x-phoenix-server-version':'23.1.0'}});
}}});
const run=await batch(client,'mock',async(input,output)=>{
 calls++;assert.equal(input.request,'Read file');assert.equal(output.answer,'Read');
 return {completion:{label:'pass',reason:'read'},adherence:{label:'unknown',reason:'No constraints'}};
},false);
assert.equal(calls,1);
const scores=Object.fromEntries(run.evaluationRuns.map(e=>[e.name,e.result]));
assert.equal(scores.tool_efficiency.score,0.5);
assert.equal(scores.task_completion.score,1);
assert.equal(scores.instruction_adherence.label,'insufficient_evidence');
assert.equal(efficiency({output:{tools:[]}}).label,'no_calls');
assert.equal(efficiency({output:{tools:[{},{}]}}).label,'insufficient_evidence');
const spec=fileURLToPath(new URL('../examples/code-review/skill-spec.yaml',import.meta.url));
const path=fileURLToPath(new URL('../examples/code-review/SKILL.md',import.meta.url));
Object.assign(root.attributes,snapshot(spec,path));
root.events=[{name:'github.copilot.skill.invoked',timestamp:root.start_time,attributes:{
  'github.copilot.skill.name':'code-review','github.copilot.skill.path':path}}];
rows=[root,{...tool,name:'bash',attributes:{'tool.parameters':'{"command":"git diff"}'},
  start_time:'2026-01-01T00:00:01Z',end_time:'2026-01-01T00:00:02Z'},
  {...tool,name:'view',start_time:'2026-01-01T00:00:03Z',end_time:'2026-01-01T00:00:04Z'}];
const full=await batch(client,'mock',async()=>({
  completion:{label:'pass',reason:'read'},adherence:{label:'pass',reason:'read'}}),false);
assert.equal(full.evaluationRuns.length,8);
const trajectory=await batch(client,'mock',()=>assert.fail('unexpected judge call'),true);
assert.equal(trajectory.evaluationRuns.length,5);
assert(trajectory.evaluationRuns.every(e=>e.result.score===1));
for(const secret of ['git diff','Read file','SKILL.md'])assert(!JSON.stringify(examples).includes(secret));
console.log('Passed');
