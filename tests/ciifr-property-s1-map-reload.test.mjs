// CIIFR S1 (transfer speed, concept note §12.5): loadNodeMap mapped the pair twice, once to compare the saved picks and
// unticks and once more to apply them. When the saved map carries no pick and no untick (a transfer's stage reloads and
// proof, unless the user picked or unticked a pair on the map screen) the second call has the same inputs as the first, so
// the first map is used. With a pick or an untick the map is made again, as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair, loadNodeMap, nodeMapJsonText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';

const root = new URL('../', import.meta.url);
const PT = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/';
const sha = (t) => createHash('sha256').update(Buffer.from(t, 'latin1')).digest('hex');
const EF05 = readFileSync(new URL('fixtures/uxml-v2-transfer/EF05-on/step10.cii', root), 'latin1');
const DEMO = JSON.parse(readFileSync(new URL(PT + 'demo-pair.json', root), 'utf8'));
const read = (text, side) => readCiiForMap({ text, name: side + '.cii', sha256: sha(text), side });
const S = read(EF05, 'SOURCE');
const T = read(makeSyntheticPair(EF05, DEMO.edits).text, 'TARGET');
// A pair with a "your pick" row: node 3150 moved 2.5 mm down sits 3 mm from node 10070 (review round 1, M2).
const TP = read(makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 3150, by: [0, 0, -2.5] }]).text, 'TARGET');
const first = mapCiiPair(S, T, {}, { createdAt: 'T' });

// mapCiiPair reads source.units exactly once per call: a copy of SOURCE that counts those reads counts the calls.
function counted(source) {
  let reads = 0;
  const copy = { ...source };
  Object.defineProperty(copy, 'units', { get() { reads += 1; return source.units; } });
  return { source: copy, calls: () => reads };
}

test('no pick and no untick: one map, byte-equal to the map made again', () => {
  const c = counted(S);
  const out = loadNodeMap(nodeMapJsonText(first), c.source, T, { createdAt: 'T' });
  assert.equal(c.calls(), 1, 'mapCiiPair called once');
  assert.deepEqual(out.changed, []);
  assert.equal(out.settingsChanged, false);
  assert.equal(nodeMapJsonText(out.map), nodeMapJsonText(mapCiiPair(S, T, {}, { createdAt: 'T' })));
  assert.equal(nodeMapJsonText(out.map), nodeMapJsonText(first));
});

test('an untick carried in the saved map is applied (the map is made again with it)', () => {
  const saved = JSON.parse(nodeMapJsonText(first));
  const row = saved.nodes.find((r) => r.source && r.target && r.decidedBy === 'AUTO' && r.status === 'same place');
  assert.ok(row, 'an automatic pair to untick');
  row.decidedBy = 'UNTICKED';
  const c = counted(S);
  const out = loadNodeMap(JSON.stringify(saved), c.source, T, { createdAt: 'T' });
  assert.equal(c.calls(), 2, 'mapCiiPair called again to apply the untick');
  assert.deepEqual(out.changed, []);
  assert.equal(out.map.nodes.find((r) => r.source === row.source).decidedBy, 'UNTICKED');
  assert.equal(nodeMapJsonText(out.map), nodeMapJsonText(mapCiiPair(S, T, {}, { createdAt: 'T', unticks: [row.source] })));
  assert.notEqual(nodeMapJsonText(out.map), nodeMapJsonText(first));
});

test('a pick carried in the saved map (and no untick) is applied (the map is made again with it)', () => {
  const firstP = mapCiiPair(S, TP, {}, { createdAt: 'T' });
  const saved = JSON.parse(nodeMapJsonText(firstP));
  const row = saved.nodes.find((r) => r.source === '3150');
  assert.equal(row.status, 'your pick');
  assert.deepEqual(row.candidates.map((x) => x.target), ['3150', '10070']);
  Object.assign(row, { target: '3150', decidedBy: 'USER' });
  const c = counted(S);
  const out = loadNodeMap(JSON.stringify(saved), c.source, TP, { createdAt: 'T' });
  assert.equal(c.calls(), 2, 'mapCiiPair called again to apply the pick');
  assert.deepEqual(out.changed, []);
  const now = out.map.nodes.find((r) => r.source === '3150');
  assert.equal(now.target, '3150');
  assert.equal(now.decidedBy, 'USER');
  assert.equal(nodeMapJsonText(out.map), nodeMapJsonText(mapCiiPair(S, TP, {}, { createdAt: 'T', picks: new Map([['3150', '3150']]) })));
});
