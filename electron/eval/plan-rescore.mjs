// Planner race re-score, offline and $0: the recorded Groq replies (test/fixtures/plan-fast.json) race the
// recorded Haiku arm of a live A/B (eval/out/plan-ab-*.json) through the real plan(): race + gate (simple()).
// Each reply is held for its recorded ms. Haiku's plan when it wins is the A/B's Haiku row.
//   node eval/plan-rescore.mjs [eval/out/plan-ab-<stamp>.json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { plan } from '../src/main/plan.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const ab = process.argv[2] ?? path.join(root, 'eval/out', fs.readdirSync(path.join(root, 'eval/out')).filter((f) => f.startsWith('plan-ab-')).sort().at(-1));
const { rows } = JSON.parse(fs.readFileSync(ab, 'utf8'));
const { apps } = req('../test/fixtures/plan-live.json');
const groq = req('../test/fixtures/plan-fast.json')['groq:openai/gpt-oss-120b'];
const HAIKU = 'anthropic:claude-haiku-5-5';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const shape = (steps) => steps.map((s) => `${s.do}:${s.app || (s.url ? String(s.url).split(/[?#]/)[0] : '') || s.kind || ''}`).join(' → ');

const out = [];
for (const said of Object.keys(groq)) {
  const h = rows.find((r) => r.arm === HAIKU && r.said === said), g = groq[said];
  const model = async (_b, signal) => { await wait(h.ms); if (signal?.aborted) throw new Error('aborted'); return { content: [{ type: 'text', text: '{"steps":[]}' }] }; };
  const fast = async () => { await wait(g.ms); if (g.error) throw new Error(g.error); return { choices: [{ finish_reason: g.finish, message: { content: g.text } }] }; };
  const r = await plan(said, {}, { apps, home: os.homedir(), model, fast });
  const kept = r.planner === 'fast';
  out.push({ said, kept, haikuMs: h.ms, groqMs: g.ms, ms: kept ? r.ms : h.ms, race: shape(kept ? r.steps : h.steps), haiku: shape(h.steps), steps: kept ? r.steps : null });
}
const kept = out.filter((o) => o.kept);
console.log([`Race re-score ($0) on ${out.length} model commands, ${path.relative(root, ab)} + plan-fast.json`, '',
  '| arm | kept fast | p50 ms | p95 ms |', '|---|---|---|---|',
  `| Haiku alone | - | ${pct(out.map((o) => o.haikuMs), 50)} | ${pct(out.map((o) => o.haikuMs), 95)} |`,
  `| Groq ∥ Haiku race + gate | ${kept.length} | ${pct(out.map((o) => o.ms), 50)} | ${pct(out.map((o) => o.ms), 95)} |`, '',
  ...out.map((o) => `- ${o.kept ? 'KEPT' : 'haiku'} ${String(o.ms).padStart(5)} (H ${o.haikuMs}, G ${o.groqMs}) ${o.said}\n      race:  ${o.race}\n      haiku: ${o.haiku}${o.kept ? `\n      ${JSON.stringify(o.steps.map((s) => ({ do: s.do, app: s.app, url: s.url, kind: s.kind })))}` : ''}`)].join('\n'));
