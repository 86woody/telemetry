import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {snapshot,loadSnapshot,schema} from './skills.mjs';
import {analyze} from './trajectory.mjs';
import {example} from './evaluate.mjs';

const dir=mkdtempSync(join(tmpdir(),'test-trajectory-'));
const spec=fileURLToPath(new URL('../examples/code-review/skill-spec.yaml',import.meta.url));
const skill=join(dir,'SKILL.md');
writeFileSync(skill,'---\nname: code-review\n---\nprivate instructions');
const root={attributes:snapshot(spec,skill,dir),context:{span_id:'1',trace_id:'abc'}};
const record=loadSnapshot(root,dir);
const time=i=>new Date(1700000000000+i*1000).toISOString();
const event={name:'github.copilot.skill.invoked',timestamp:time(1),attributes:{
  'github.copilot.skill.name':'code-review','github.copilot.skill.path':skill,
  'github.copilot.skill.plugin_version':'10.0'}};
const tool=(name,start,command)=>({span_kind:'TOOL',start_time:time(start),end_time:time(start+1),
  status_code:'OK',attributes:{'gen_ai.tool.name':name,
  'gen_ai.tool.call.arguments':command?JSON.stringify({command}):undefined}});
const diff=tool('bash',2,'git diff'),read=tool('view',4);
const score=(tools,events=[event])=>analyze(root,[{events},...tools],record).scores;

test('stable launch record, revision tracking and integrity',()=>{
  assert.deepEqual(snapshot(spec,skill,dir),root.attributes);
  writeFileSync(skill,'---\nname: code-review\n---\nnew revision');
  const changed=snapshot(spec,skill,dir);
  assert.notEqual(changed['eval.skill.hash'],record.skillHash);
  assert.deepEqual(loadSnapshot(root,dir),record);
  const file=join(dir,changed['eval.skill.snapshot']+'.json');
  assert(!readFileSync(file,'utf8').includes('new revision'));
  writeFileSync(file,'{}');
  assert.equal(loadSnapshot({attributes:changed},dir),null);
  assert.equal(loadSnapshot({attributes:{'eval.skill.snapshot':'../../unsafe'}},dir),null);
  writeFileSync(skill,'---\nname: different\n---\n');
  assert.throws(()=>snapshot(spec,skill,dir),/front matter/);
});

test('strict schema rejects typos, undefined, contradictory and cyclic rules',()=>{
  for (const trajectory of [{required:['missing']},{required:['inspect_diff'],forbidden:['inspect_diff']},
    {...record.spec.trajectory,extra:true},{...record.spec.trajectory,order:[['inspect_diff','inspect_files'],['inspect_files','inspect_diff']]}])
    assert.equal(schema.safeParse({...record.spec,trajectory}).success,false);
});

test('event on child, out-of-order delivery, prerecord tools, no content leakage',()=>{
  const spans=[{events:[event]},read,tool('edit',0),diff];
  const row=example(root,spans,true,record);
  assert.equal(row.metadata.trajectory_scores.trajectory.score,1);
  assert.equal(row.metadata.skill_events[0].pluginVersion,'10.0');
  assert.equal(row.metadata['eval.skill.version'],'1.0.0');
  for(const secret of ['git diff','SKILL.md','private instructions']) assert(!JSON.stringify(row).includes(secret));
});

test('failed requirements, forbidden attempts, reversed and overlapping actions',()=>{
  assert.equal(score([{...diff,status_code:'ERROR'},read]).required_actions.score,0.5);
  assert.equal(score([diff,read,{...tool('edit',6),status_code:'ERROR'}]).forbidden_actions_avoided.score,0.5);
  assert.equal(score([diff,read,tool('shell',6,'git push')]).trajectory.score,0);
  assert.equal(score([diff,read,tool('shell',6,'git push origin master')]).trajectory.score,0);
  assert.equal(score([diff,read,tool('shell',6,'pwd && git push')]).trajectory.label,'insufficient_evidence');
  assert.equal(score([tool('view',2),tool('shell',4,'git diff')]).trajectory_ordering.score,0);
  assert.equal(score([diff,tool('view',2)]).trajectory.label,'insufficient_evidence');
  assert.equal(score([tool('bash',2),read]).trajectory.label,'insufficient_evidence');
  assert.equal(score([read]).trajectory.score,0);
});

test('ambiguous invocations abstain and other skill is a selection failure',()=>{
  for(const events of [[],[event,event],[{...event,attributes:{...event.attributes,'github.copilot.skill.path':'other'}}]])
    assert.equal(score([diff,read],events).trajectory.label,'insufficient_evidence');
  assert.equal(score([diff,read],[{...event,attributes:{'github.copilot.skill.name':'unrelated'}}]).skill_selection.score,0);
  assert.equal(score([]).trajectory.label,'insufficient_evidence');
});
test.after(()=>rmSync(dir,{recursive:true,force:true}));
