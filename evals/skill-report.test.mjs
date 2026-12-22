import assert from 'node:assert/strict';
import {report} from './skill-report.mjs';
import {createClient} from '@arizeai/phoenix-client';
let page=0;
const event={name:'github.copilot.skill.invoked',attributes:{
  'github.copilot.skill.name':'review','github.copilot.skill.plugin_version':'v2',
  'github.copilot.skill.path':'PRIVATE'}};
const span={context:{trace_id:'a',span_id:'1'},span_kind:'AGENT',events:[event]};
const client=createClient({options:{baseUrl:'http://localhost:6006',fetch:async req=>{
  assert.equal(req.method,'GET');
  return Response.json(page++ ? {data:[span,{...span,parent_id:'1',context:{trace_id:'a',span_id:'2'},
    events:[event,{name:event.name}]}],next_cursor:null} : {data:[span],next_cursor:'2'});
}}});
const r=await report(client,'copilot-cli',24);
assert.equal(r.events,3);
assert.equal(r.rows[0].traces,1);
assert.equal(r.rows[0].events,2);
assert.equal(r.missingName,1);
assert(!JSON.stringify(r).includes('PRIVATE'));
console.log('Skill report passed');
