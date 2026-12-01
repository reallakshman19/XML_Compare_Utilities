// E5c (Owner 1 Dec 2026, "Yes, build A"): the supports stage gives 3D_Converters' restraint audit the records today's
// route gives it: each sub-stage's XML under today's journal stage name and today's write events (parent loop, DTXR REST,
// MDS closure). Asked for with restraintAudit: true; the XML is the same with or without it.
// GOLDEN-30 is an invented public benchmark. With U3B_3DC set (a 3D_Converters copy), the events are compared with
// today's route's own journal on the same input.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import test from 'node:test';
import { runSupportsStage } from '../uxml/v2/supports/SupportsStage.js';

const fixture = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
const input = () => ({ xmlText: fixture('uxml-v2/golden-30.xml'), stagedJsonText: fixture('uxml-v2-supports/bench/golden-30_staged.json'),
  supportConfig: JSON.parse(fixture('uxml-v2-supports/bench/golden-30-job-config.json')) });
const run = (restraintAudit) => runSupportsStage({ ...input(), diagnostics: [], restraintAudit });
const shared = new Map();
const once = (key, make) => (shared.has(key) ? shared.get(key) : shared.set(key, make()).get(key));
const on = () => once('on', () => run(true));

test('E5c: asking for the restraint audit changes no XML; without asking there is none', () => {
  const off = once('off', () => run(false));
  assert.equal(off.restraintAudit, undefined);
  assert.equal(on().xmlText, off.xmlText);
  assert.deepEqual(on().stages, off.stages);
  assert.deepEqual(Object.keys(on().restraintAudit.stages), ['parent-enrichment', 'dtxr-enrichment', 'process-parity', 'atta-default', 'mds-closure']);
  assert.equal(on().restraintAudit.stages['mds-closure'], off.stages['04-mds-closure']);
});

test('E5c: GOLDEN-30 with staged JSON: the write events name the staged item and the rule behind each restraint', () => {
  const events = on().restraintAudit.events;
  const count = (stage) => events.filter((e) => e.stage === stage).length;
  assert.deepEqual([count('parent-enrichment'), count('dtxr-enrichment'), count('mds-closure')], [17, 2, 1]);
  // The MDS closure appends a guide after the node's rest: its source is the staged ATTA "=9030/1112" (Pipe Guide).
  const mds = events.find((e) => e.stage === 'mds-closure');
  assert.deepEqual(mds.sources.map((s) => [s.path, s.name, s.fields.DTXR, s.outputOrdinals]), [['$[2].children[3]', '=9030/1112', 'Pipe Guide', [1]]]);
  assert.equal(mds.entries[0], null);
  assert.equal(mds.entries[1].supportKind, 'GUIDE');
  assert.deepEqual([mds.before.restraints.length, mds.after.restraints.length], [1, 2]);
  // DTXR: the REST rule's decision and its inputs; parent loop: each staged match with its output places.
  for (const e of events.filter((x) => x.stage === 'dtxr-enrichment')) assert.ok(e.policy?.authority && e.policyInputs, JSON.stringify(e.policy));
  for (const e of events.filter((x) => x.stage === 'parent-enrichment')) {
    for (const s of e.sources) assert.ok(s.outputOrdinals.every((i) => i >= 0 && i < e.entries.length), JSON.stringify(s));
  }
});

test('E5c: the events equal today\'s route\'s journal (U3B_3DC), all but the node\'s place at the moment of the write', async (t) => {
  if (!process.env.U3B_3DC) return t.skip('U3B_3DC is not set (a 3D_Converters copy)');
  const at = (p) => pathToFileURL(path.join(process.env.U3B_3DC, p)).href;
  const { installWeightBasisXmlDom } = await import(at('tabs/xml-cii-2019-standalone/workers/weight-basis-xml-dom.js'));
  installWeightBasisXmlDom(globalThis);
  const { enrichStandaloneXmlForRun } = await import(at('v045/tabs/xml-cii-2019-standalone/xml-cii-standalone-run-parity-mds-restraints.js'));
  const job = input();
  const today = await enrichStandaloneXmlForRun({ sourceKind: 'xml', sourceName: 'golden-30.xml', sourceText: job.xmlText,
    stagedJsonText: job.stagedJsonText, supportConfigJson: JSON.stringify(job.supportConfig), options: { outputMode: 'both' } });
  // sourceNodeOrdinal is the node's place when it was written: today's loop has already removed duplicate nodes the
  // stage's loop still holds. The audit matches nodes by branch, position, name, reference and number, not by it.
  const place = (n) => ({ ...n, target: { ...n.target, sourceNodeOrdinal: null } });
  const key = (e) => JSON.stringify([e.stage, place(e.after).target]);
  const norm = (e) => JSON.stringify({ ...e, before: place(e.before), after: place(e.after) });
  const byKey = (list) => new Map(list.map((e) => [key(e), norm(e)]));
  const want = byKey(today.restraintAuditJournal.events);
  assert.equal(want.size, 20);
  assert.deepEqual(byKey(on().restraintAudit.events), want);
  assert.deepEqual(today.restraintAuditJournal.stages.map((s) => s.name), Object.keys(on().restraintAudit.stages));
});
