// CIIFR S1 (transfer speed, concept note §12.5): loadNodeMap mapped the pair twice, once to compare the saved picks and
// unticks and once more to apply them. With none carried (every stage copy of a transfer and its proof) the second call has
// the same inputs as the first, so the first map is used. With a pick or an untick the map is made again, as before.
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
const TT = makeSyntheticPair(EF05, DEMO.edits).text;
const S = readCiiForMap({ text: EF05, name: 'S.cii', sha256: sha(EF05), side: 'SOURCE' });
const T = readCiiForMap({ text: TT, name: 'T.cii', sha256: sha(TT), side: 'TARGET' });
const first = mapCiiPair(S, T, {}, { createdAt: 'T' });

test('no pick and no untick: the loaded map is the map made again, byte for byte', () => {
  const out = loadNodeMap(nodeMapJsonText(first), S, T, { createdAt: 'T' });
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
  const out = loadNodeMap(JSON.stringify(saved), S, T, { createdAt: 'T' });
  assert.deepEqual(out.changed, []);
  const now = out.map.nodes.find((r) => r.source === row.source);
  assert.equal(now.decidedBy, 'UNTICKED');
  assert.equal(nodeMapJsonText(out.map), nodeMapJsonText(mapCiiPair(S, T, {}, { createdAt: 'T', unticks: [row.source] })));
  assert.notEqual(nodeMapJsonText(out.map), nodeMapJsonText(first));
});

test('map.js reuses the first map only when no pick and no untick is carried', () => {
  const src = readFileSync(new URL(PT + 'map.js', root), 'utf8');
  assert.ok(src.includes('  const map = picks.size || unticks.length\n    ? mapCiiPair(source, target, settings, { poses, picks, unticks, '
    + 'createdAt: overrides.createdAt, tool: overrides.tool }) : base;\n'));
});
