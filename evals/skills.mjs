import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';

const label = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,127}$/);
const names = z.array(label).min(1).refine(xs => new Set(xs).size === xs.length, 'Duplicate name');
const action = z.strictObject({
  tools: names,
  // Exact structured argument matches. No shell execution or user-supplied regex.
  arguments: z.record(label, z.union([z.string(), z.number(), z.boolean()])).optional(),
  command_prefix: z.array(z.string().regex(/^[A-Za-z0-9_./:+-]+$/)).min(1).optional()
});
export const schema = z.strictObject({
  schema_version: z.literal(1),
  skill: z.strictObject({name: label, version: label, owner: z.string().trim().min(1)}),
  goal: z.string().trim().min(1),
  actions: z.record(label, action),
  trajectory: z.strictObject({
    required: names,
    forbidden: names.optional(),
    order: z.array(z.tuple([label,label])).optional()
  })
}).superRefine(({actions, trajectory:t},ctx) => {
  const error = message => ctx.addIssue({code:'custom',message});
  const forbidden = t.forbidden ?? [];
  for (const key of [...t.required, ...forbidden]) {
    if (!Object.hasOwn(actions,key)) error('Undefined action: '+key);
    if (t.required.includes(key) && forbidden.includes(key)) error('Conflicting action: '+key);
  }
  const edges = t.order ?? [];
  if (new Set(edges.map(JSON.stringify)).size !== edges.length) error('Duplicate ordering rule');
  for (const [a,b] of edges) {
    if (!t.required.includes(a) || !t.required.includes(b)) error('Order requires two required actions');
  }
  const remaining = new Set(t.required);
  while (remaining.size) {
    const next = [...remaining].find(b => !edges.some(([a,target])=>target===b && remaining.has(a)));
    if (!next) { error('Cyclic action order'); break; }
    remaining.delete(next);
  }
});

const sha = data => createHash('sha256').update(data).digest('hex');
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const snapshotSchema = z.strictObject({spec:schema, skillHash:hash, pathHashes:z.array(hash).min(1)});
const defaultDir = fileURLToPath(new URL('./.skill-snapshots/',import.meta.url));
export function snapshot(specFile, skillFile, dir=defaultDir) {
  const parseYaml = text => parse(text,{maxAliasCount:0, schema:'core'});
  const spec = schema.parse(parseYaml(readFileSync(specFile,'utf8')));
  const path = resolve(skillFile || join(dirname(specFile),'SKILL.md'));
  const bytes = readFileSync(path);
  const header = bytes.toString('utf8').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!header || parseYaml(header[1])?.name !== spec.skill.name)
    throw Error('SKILL.md front matter name must match skill.name');
  const skillHash = sha(bytes);
  const pathHashes = [...new Set([path,realpathSync(path)])].map(sha);
  const body = JSON.stringify({spec,skillHash,pathHashes});
  const id = sha(body);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const file = join(dir,id+'.json');
  try { writeFileSync(file,body,{flag:'wx',mode:0o600}); }
  catch (e) { if (e.code!=='EEXIST' || readFileSync(file,'utf8')!==body) throw e; }
  return {'eval.expected.skill':spec.skill.name, 'eval.skill.version':spec.skill.version,
    'eval.skill.hash':skillHash, 'eval.skill.snapshot':id};
}

export const get = (s,k) => s.attributes?.[k] ?? k.split('.').reduce((v,p)=>v?.[p],s.attributes);
export function loadSnapshot(span,dir=defaultDir) {
  const id = get(span,'eval.skill.snapshot');
  if (!hash.safeParse(id).success) return null;
  try {
    const raw = readFileSync(join(dir,id+'.json'),'utf8');
    if (sha(raw)!==id) return null;
    const record = snapshotSchema.parse(JSON.parse(raw));
    if (record.skillHash!==get(span,'eval.skill.hash') ||
        record.spec.skill.version!==get(span,'eval.skill.version') ||
        record.spec.skill.name!==get(span,'eval.expected.skill')) return null;
    return record;
  } catch { return null; }
}

// An event path is untrusted. Compare its digest only. Never open it.
export function invocations(span,record) {
  return (span.events??[]).filter(e=>e.name==='github.copilot.skill.invoked').map(e=>{
    const field = key=>get(e,'github.copilot.skill.'+key);
    const path = field('path');
    const skill = field('name') || '(unknown)';
    const match = !record ? 'untracked' : skill!==record.spec.skill.name ? 'other_skill'
      : !path || typeof path!=='string' ? 'name_only'
      : record.pathHashes.includes(sha(path)) ? 'launch_path' : 'different_path';
    return {skill,plugin:field('plugin_name') || '(unknown)', pluginVersion:field('plugin_version') || '(unknown)',
      timestamp:e.timestamp,match};
  });
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [spec,skill] = process.argv.slice(2);
  if (!spec) throw Error('Usage: node skills.mjs skill-spec.yaml [SKILL.md]');
  const tags = snapshot(spec,skill);
  console.log(Object.entries(tags).map(([k,v])=>k+'='+encodeURIComponent(v)).join(','));
}
