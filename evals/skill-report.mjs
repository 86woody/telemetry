// Place next to evaluate.mjs. Read-only, no LLM, no prompt or path output.
import { createClient } from '@arizeai/phoenix-client';
import { getSpans } from '@arizeai/phoenix-client/spans';
import { pathToFileURL } from 'node:url';

export async function report(client, projectName, hours) {
  if (!Number.isFinite(hours) || hours <= 0) throw Error('Expected positive LOOKBACK_HOURS');
  const endTime = new Date(), startTime = new Date(+endTime - hours * 3600000);
  const groups = new Map(), seen = new Set(), traces = new Set(), withSkills = new Set();
  let cursor, turns = 0, missingName = 0, events = 0;
  do {
    const page = await getSpans({client, project:{projectName}, startTime, endTime, cursor, limit:100});
    for (const span of page.spans) {
      const {trace_id:trace, span_id:id} = span.context;
      const key = trace + '/' + id;
      if (seen.has(key)) continue;
      seen.add(key);
      traces.add(trace);
      if (!span.parent_id && span.span_kind === 'AGENT') turns++;
      for (const event of span.events ?? []) {
        if (event.name !== 'github.copilot.skill.invoked') continue;
        events++;
        withSkills.add(trace);
        const field = k => event.attributes?.['github.copilot.skill.'+k]
          ?? event.attributes?.github?.copilot?.skill?.[k];
        if (!field('name')) missingName++;
        const skill = field('name') || '(unknown)', plugin = field('plugin_name') || '(unknown)';
        const pluginVersion = field('plugin_version') || '(unknown)';
        const group = JSON.stringify([skill,plugin,pluginVersion]);
        if (!groups.has(group)) groups.set(group,{skill,plugin,pluginVersion,events:0,traces:new Set()});
        const row = groups.get(group);
        row.events++;
        row.traces.add(trace);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  return {projectName,startTime,endTime,spans:seen.size,rootAgents:turns,traces:traces.size,
    tracesWithSkillEvents:withSkills.size,events,missingName,
    rows:[...groups.values()].map(r=>({...r,traces:r.traces.size})).sort((a,b)=>b.events-a.events)};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {PHOENIX_ENDPOINT,COPILOT_PROJECT,LOOKBACK_HOURS} = process.env;
  if (!PHOENIX_ENDPOINT) throw Error('Set PHOENIX_ENDPOINT to the Phoenix server base URL');
  const {rows,...summary}=await report(createClient(),COPILOT_PROJECT || 'copilot-cli',Number(LOOKBACK_HOURS || 24));
  console.log(summary);
  if (rows.length) console.table(rows);
  else console.log('No recorded skill events in this window. Check a known invocation before interpreting zero.');
}
