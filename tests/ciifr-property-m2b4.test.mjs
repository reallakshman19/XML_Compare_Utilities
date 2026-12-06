// CIIFR Compare & Transfer M2b-4: hangers, nozzles and equipment, compared per mapped node.
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.7, §6.2 row 10, §6.2.4. Expected values come from the survey
// (D:/t/m2b4-measure/SURVEY.md: independent scripts on the CAESAR-written files) and from the synthetic edits, which write
// the layout down on their own (synthetic-pair.js), not from the readers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { readAuxRecords, nodeVectorRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { readMiscelRecords, HANGER_VALUE_NAMES, nozzleLabel } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/miscel-records.js';
import { LABEL } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/vector-compare.js';
import { buildCompareReport, OUTCOME, FAMILY_ORDER } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const BM = text('Benchmark/CIICompare/BM_CII_SOURCE.CII');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const EF05 = text('fixtures/uxml-v2-transfer/EF05-on/step10.cii');
const T = text('Benchmark/T.CII');
const sha = (t) => createHash('sha256').update(t, 'latin1').digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const doc = (t, side) => readCiiForMap({ text: t, sha256: sha(t), side, name: side.toLowerCase() + '.cii' });
async function report(sourceText, targetText) {
  const S = doc(sourceText, 'SOURCE'), D = doc(targetText, 'TARGET');
  const map = mapCiiPair(S, D, {}, { createdAt: 'T' });
  return buildCompareReport({ map, source: { bytes: bytes(sourceText), name: 's.cii', doc: S },
    target: { bytes: bytes(targetText), name: 't.cii', doc: D } }, { createdAt: 'T' });
}
const FAMILIES = ['Hangers', 'Nozzles', 'Equipment'];
const rowsOf = (rep, family) => rep.rows.filter((r) => r.family === family);
const row = (r) => [r.property, r.outcome, r.sourceValue, r.targetValue, r.delta];
const lines = (t) => t.split('\n');
const sectionAt = (t, name) => lines(t).findIndex((l) => l.trim() === '#$ ' + name);
// CONTROL row r, field f (0-based) set to an integer, in the same fixed-width slot (field 0 is 15 wide, the others 13).
const setControl = (t, r, f, value) => {
  const at = sectionAt(t, 'CONTROL') + 1 + r, [a, b] = f === 0 ? [0, 15] : [2 + 13 * f, 15 + 13 * f];
  return lines(t).map((l, k) => (k === at ? l.slice(0, a) + String(value).padStart(b - a, ' ') + l.slice(b) : l)).join('\n');
};
const removeLine = (t, at) => lines(t).filter((_, k) => k !== at).join('\n');

// RMS-BLOW-1 nodes and elements used below (from the element blocks; no hanger, nozzle or equipment of its own).
const els = readAuxRecords(RMS, 'BEND').elements;
const E1 = els[3], E2 = els[10];
const plus = (node, add) => String(Number(node) + add);
const hanger = (node, set = {}) => ({ node, hgrdat: [0, 25, 0, 0, 0, 0, 0, 9999.99, 1, 0, 0], tag: 'H' + node, guid: 'G' + node,
  free: [0, 0, 0, 0], num: 0, table: 0, short: 1, cn: 0, ...set });
const nozzle = (node, first = 1) => ({ node, values: Array.from({ length: 19 }, (_, i) => (i === 0 ? first : i)) });
const equipment = (node, last = 5) => [[node, 1, 2, 3, 4, last], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
const withRecords = (t, { nozzles = [], hangers = [], equip = [] } = {}) => makeSyntheticPair(t, [{ kind: 'MISCEL_SET', nozzles, hangers },
  ...equip.map(([el, rows]) => ({ kind: 'AUX_RECORD_ADD', section: 'EQUIPMNT', element: el, rows }))]).text;
const BASE = withRecords(RMS, { nozzles: [nozzle(E1.to)], hangers: [hanger(E2.to), hanger(E1.from)], equip: [[E1.number, equipment(E1.to)]] });

// ---- The readers (note §6.2.4) ----
test('MISCEL_1 on BM_CII_SOURCE (CAESAR-written, 1 hanger): node 205, the 21 hanger values as stored, no nozzle', () => {
  const m = readMiscelRecords(BM);
  assert.deepEqual([m.state, m.version, m.nozzleCount, m.hangerCount, m.hangerNodes], ['READ', 11, 0, 1, ['205']]);
  const [h] = m.hangers.get('205');
  assert.deepEqual(h.values, [0, 25, 0, 0, 0, 0, 0, 9999.99, 1, 0, 0, '0', '0', 0, 0, 0, 0, 0, 0, 1, 0]);
  assert.equal(m.nozzles.size, 0);
  assert.equal(HANGER_VALUE_NAMES.length, 21);
});
test('the hanger nodes the reader finds equal the engine IHGRNODE nodes (BM_CII_SOURCE and the synthetic file)', async () => {
  for (const t of [BM, BASE]) {
    const engine = (await intakeCiiWorkspaceDocument(bytes(t), 'x.cii', { side: 'SOURCE' })).hangerEvidence;
    assert.equal(engine.status, 'QUALIFIED');
    assert.equal(engine.layout, 'CAESAR_SYNCHRONIZER_IHGRNODE_FIRST');
    assert.deepEqual([...engine.nodes].map(String), readMiscelRecords(t).hangerNodes);
  }
});
test('files with no nozzle and no hanger read as empty: EF-05, RMS-BLOW-1, T.CII (v14)', () => {
  for (const t of [EF05, RMS, T]) {
    const m = readMiscelRecords(t);
    assert.deepEqual([m.state, m.nozzles.size, m.hangers.size], ['READ', 0, 0]);
  }
});
test('the synthetic MISCEL_1 reads back as written: nozzle node and 19 values, 2 hangers with TAG and GUID as text', () => {
  const m = readMiscelRecords(BASE);
  assert.deepEqual([m.state, m.nozzleCount, m.hangerCount, m.hangerNodes], ['READ', 1, 2, [String(E2.to), String(E1.from)]]);
  assert.deepEqual(m.nozzles.get(String(E1.to))[0].values, nozzle(E1.to).values);
  const h = m.hangers.get(String(E2.to))[0].values;
  assert.deepEqual([h.length, h[11], h[12], h[19]], [21, 'H' + E2.to, 'G' + E2.to, 1]);
});
test('blank TAG and GUID rows keep their place; the packed IHGRNUM .. IHGRCN values belong to their own hanger', () => {
  const t = withRecords(RMS, { hangers: [hanger(E2.to, { tag: '', guid: '', num: 3, table: 4, short: 0, cn: 5, free: [1, 2, 3, 4] }),
    hanger(E1.from, { num: 6, table: 7, short: 1, cn: 8 })] });
  const m = readMiscelRecords(t);
  assert.equal(m.state, 'READ');
  assert.deepEqual(m.hangers.get(String(E2.to))[0].values.slice(11), ['', '', 1, 2, 3, 4, 3, 4, 0, 5]);
  assert.deepEqual(m.hangers.get(String(E1.from))[0].values.slice(11), ['H' + E1.from, 'G' + E1.from, 0, 0, 0, 0, 6, 7, 1, 8]);
});
test('MISCEL_1 fail-closed: row count, unreadable row, node 0, CONTROL, v14: BLOCKED with a code, never empty', () => {
  const start = sectionAt(BASE, 'MISCEL_1') + 1;
  const rrmat = Math.ceil(els.length / 6);
  const nozzleRow = start + rrmat;
  const cases = {
    MISCEL_ROW_COUNT_MISMATCH: removeLine(BASE, nozzleRow + 1),
    MISCEL_ROW_UNREADABLE: lines(BASE).map((l, k) => (k === nozzleRow + 2 ? l + '      1.00000' : l)).join('\n'),
    MISCEL_NOZZLE_NODE_UNREADABLE: withRecords(RMS, { nozzles: [nozzle(0)] }),
    MISCEL_HANGER_NODE_UNREADABLE: withRecords(RMS, { hangers: [hanger(0)] }),
    MISCEL_CONTROL_COUNT_UNREADABLE: setControl(BASE, 0, 2, 'x'),
    MISCEL_VERSION_NOT_MEASURED: setControl(T, 0, 2, 1),
  };
  for (const [code, t] of Object.entries(cases)) {
    const m = readMiscelRecords(t);
    assert.deepEqual([m.state, m.code, m.nozzles.size, m.hangers.size], ['BLOCKED', code, 0, 0], code);
  }
});
test('EQUIPMNT: read by element pointer (row 14 field 2), node at value 1; node 0, CONTROL and v14 fail closed', () => {
  const r = readAuxRecords(BASE, 'EQUIPMNT');
  // 34 values a record (6, 6, 5, 6, 6, 5): the node, then 33.
  assert.deepEqual([r.state, r.recordCount, r.byElement.get(E1.number).values.length], ['READ', 1, 34]);
  const [e] = nodeVectorRecords(r).get(String(E1.to));
  assert.deepEqual([e.values.length, e.values.slice(0, 5)], [33, [1, 2, 3, 4, 5]]);
  // The witness spans the record's own 6 rows (not a displacement slot's 10).
  assert.deepEqual([e.lines[1] - e.lines[0], e.lines], [5, r.byElement.get(E1.number).rowLines.filter((_, k) => k === 0 || k === 5)]);
  assert.equal(readAuxRecords(withRecords(RMS, { equip: [[E1.number, equipment(0)]] }), 'EQUIPMNT').code, 'EQUIPMNT_RECORD_UNREADABLE');
  assert.equal(readAuxRecords(setControl(BASE, 3, 0, 2), 'EQUIPMNT').code, 'EQUIPMNT_CONTROL_COUNT_MISMATCH');
  assert.equal(readAuxRecords(setControl(T, 3, 0, 1), 'EQUIPMNT').code, 'EQUIPMNT_VERSION_NOT_MEASURED');
  for (const t of [EF05, RMS, T]) assert.deepEqual([readAuxRecords(t, 'EQUIPMNT').state, readAuxRecords(t, 'EQUIPMNT').recordCount], ['READ', 0]);
});
test('labels: nozzle and equipment values by row and field (the node is field 1), hanger values by the writer names', () => {
  assert.deepEqual([nozzleLabel(0), nozzleLabel(4), nozzleLabel(5), nozzleLabel(11), nozzleLabel(18)],
    ['Nozzle row 1 field 2', 'Nozzle row 1 field 6', 'Nozzle row 2 field 1', 'Nozzle row 3 field 1', 'Nozzle row 4 field 4']);
  assert.deepEqual([LABEL.EQUIPMNT(0), LABEL.EQUIPMNT(5), LABEL.EQUIPMNT(15), LABEL.EQUIPMNT(16), LABEL.EQUIPMNT(32)],
    ['Equipment row 1 field 2', 'Equipment row 2 field 1', 'Equipment row 3 field 5', 'Equipment row 4 field 1', 'Equipment row 6 field 5']);
  assert.deepEqual([LABEL.HANGER(4), LABEL.HANGER(11), LABEL.HANGER(20)], ['Hanger cold load', 'Hanger TAG', 'Hanger IHGRCN']);
});

// ---- The report ----
test('self-pair with records: every hanger, nozzle and equipment value compared, 0 rows; the total adds them once', async () => {
  const rep = await report(BASE, BASE), plain = await report(RMS, RMS);
  assert.deepEqual(FAMILIES.map((f) => rowsOf(rep, f).length), [0, 0, 0]);
  // Hangers: the engine's 2 rows per hanger (presence, count) + 21 fields; nozzles 1 x 20 (presence + 19); equipment 1 x 34.
  assert.deepEqual(FAMILIES.map((f) => [rep.counts[f].compared, rep.counts[f].same]), [[2 * 2 + 2 * 21, 46], [20, 20], [34, 34]]);
  assert.equal(rep.comparedPropertyCount - plain.comparedPropertyCount, 2 * 2 + 2 * 21 + 20 + 34);
  assert.deepEqual(FAMILIES.map((f) => rep.counts[f].notCompared), [undefined, undefined, undefined]);
  assert.deepEqual(FAMILY_ORDER.slice(FAMILY_ORDER.indexOf('Forces'), FAMILY_ORDER.indexOf('Geometry')), ['Forces', ...FAMILIES]);
});
test('field edits: one changed row each, with the value names; TAG compared as text', async () => {
  const edited = withRecords(RMS, { nozzles: [nozzle(E1.to, 7)], hangers: [hanger(E2.to, { tag: 'HX' }), hanger(E1.from, { hgrdat: [0, 25, 0, 0, 3, 0, 0, 9999.99, 1, 0, 0] })],
    equip: [[E1.number, equipment(E1.to, 8)]] });
  const rep = await report(BASE, edited);
  assert.deepEqual(rowsOf(rep, 'Hangers').map(row).sort(), [['Hanger TAG', OUTCOME.CHANGED, 'H' + E2.to, 'HX', ''],
    ['Hanger cold load', OUTCOME.CHANGED, '0', '3', '3']].sort());
  // Nozzle value 2 is the vessel node: compared through the map, so no numeric delta (M3b review round 1, N5).
  assert.deepEqual(rowsOf(rep, 'Nozzles').map(row), [['Nozzle row 1 field 2', OUTCOME.CHANGED, '1', '7', '']]);
  assert.equal(rowsOf(rep, 'Nozzles')[0].fieldKind, 'node');
  assert.deepEqual(rowsOf(rep, 'Equipment').map(row), [['Equipment row 1 field 6', OUTCOME.CHANGED, '5', '8', '3']]);
  assert.match(rowsOf(rep, 'Nozzles')[0].sourceWitness, /^MISCEL_1 nozzle 1, CII lines \d+-\d+$/);
  assert.match(rowsOf(rep, 'Hangers').find((r) => r.property === 'Hanger TAG').sourceWitness, /^MISCEL_1 hanger 1 \(IHGRNODE \d+\), CII lines/);
});
test('records removed in TARGET: the engine names the hanger once (presence, count); nozzle and equipment presence only in SOURCE', async () => {
  const removed = withRecords(RMS, { hangers: [hanger(E2.to)] });
  const rep = await report(BASE, removed);
  assert.deepEqual(rowsOf(rep, 'Hangers').map((r) => [r.property, r.outcome, r.sourceValue, r.targetValue]).sort(), [
    ['Hanger presence', OUTCOME.ONLY_SOURCE, 'hanger', 'no hanger'], ['Hanger record count at node', OUTCOME.CHANGED, '1', '0']].sort());
  assert.deepEqual(rowsOf(rep, 'Nozzles').map(row), [['Nozzle presence', OUTCOME.ONLY_SOURCE, 'nozzle', 'no nozzle', '']]);
  assert.deepEqual(rowsOf(rep, 'Equipment').map(row), [['Equipment presence', OUTCOME.ONLY_SOURCE, 'equipment', 'no equipment', '']]);
});
test('two hangers (or nozzles) at one node are held, never paired by order', async () => {
  const two = withRecords(RMS, { nozzles: [nozzle(E1.to), nozzle(E1.to, 2)], hangers: [hanger(E2.to), hanger(E2.to, { tag: 'B' })] });
  const rep = await report(two, two);
  assert.deepEqual(rowsOf(rep, 'Hangers').filter((r) => r.outcome === OUTCOME.HELD).map((r) => [r.property, r.sourceValue]), [['Hanger record pairing', '2 hanger records']]);
  assert.deepEqual(rowsOf(rep, 'Nozzles').map((r) => [r.property, r.outcome]), [['Nozzle record pairing', OUTCOME.HELD]]);
  assert.match(rowsOf(rep, 'Nozzles')[0].sourceWitness, /never paired by order/);
  assert.deepEqual([rep.counts.Nozzles.compared, rep.counts.Nozzles.held], [0, 1]);
});
test('renumbered TARGET (aux:true moves the nozzle, hanger and equipment nodes): compared through the map, 0 rows', async () => {
  const ren = makeSyntheticPair(BASE, [{ kind: 'RENUMBER', from: 1, add: 1000, aux: true }]);
  assert.deepEqual(readMiscelRecords(ren.text).hangerNodes, [plus(E2.to, 1000), plus(E1.from, 1000)]);
  const rep = await report(BASE, ren.text);
  assert.deepEqual(FAMILIES.map((f) => rowsOf(rep, f).length), [0, 0, 0]);
  assert.deepEqual(FAMILIES.map((f) => rep.counts[f].compared), [46, 20, 34]);
});
test('a record at a node the map does not pair is "not mapped", not compared', async () => {
  // Renumbered without aux: TARGET's nozzle stays at the old number, which no TARGET element has, so the map pairs no
  // SOURCE node with it; the SOURCE nozzle's paired node (+1000) has none.
  const moved = makeSyntheticPair(BASE, [{ kind: 'RENUMBER', from: 1, add: 1000 }]).text;
  const rep = await report(BASE, moved);
  assert.deepEqual(rowsOf(rep, 'Nozzles').map((r) => [r.property, r.outcome, r.sourceKey, r.targetKey, r.targetValue]).sort(), [
    ['Nozzle presence', OUTCOME.ONLY_SOURCE, 'node ' + E1.to, 'node ' + plus(E1.to, 1000), 'no nozzle'],
    ['Nozzle record (node not mapped)', OUTCOME.NOT_MAPPED, '', 'node ' + E1.to, '1 nozzle record']].sort());
  assert.deepEqual([rep.counts.Nozzles.compared, rep.counts.Nozzles.notMapped], [1, 1]);
});
test('hanger fields refused when the engine cannot read the hangers (node not in the model): named, engine BLOCKED too', async () => {
  const stray = withRecords(RMS, { hangers: [hanger(99999)] });
  assert.equal(readMiscelRecords(stray).state, 'READ');
  const rep = await report(RMS, stray);
  assert.ok(rep.limitations.some((l) => /^Hangers not compared for these files \(BLOCKED: hanger fields: TARGET HANGER_FIELDS_ENGINE_NOT_QUALIFIED \(PARSE_ERROR\)\)/.test(l)));
  assert.ok(rep.limitations.some((l) => /^Hangers not compared for these files \(BLOCKED(\)|:(?! hanger fields))/.test(l)));
  assert.match(rep.counts.Hangers.notCompared, /^BLOCKED/);
});
// Review round 1 (PR #336), S2: the engine and the reader must speak of the same hangers. Blank TAG and GUID rows (accepted
// by CAESAR) let the engine's INPUTXML candidate land on IHGRTABLE; the reader keeps the CAESAR layout.
const blankHanger = (node, set = {}) => hanger(node, { tag: '', guid: '', table: Number(E2.to), ...set });
test('review S2: engine hangers in another layout (INPUTXML, at a different node) leave the hanger fields BLOCKED, named', async () => {
  const other = withRecords(RMS, { hangers: [blankHanger(99999)] });
  const ev = (await intakeCiiWorkspaceDocument(bytes(other), 'o.cii', { side: 'TARGET' })).hangerEvidence;
  assert.deepEqual([ev.status, ev.layout === 'CAESAR_SYNCHRONIZER_IHGRNODE_FIRST' || ev.layout === 'MULTIPLE_LAYOUTS_SAME_IHGRNODE', [...ev.nodes]],
    ['QUALIFIED', false, [String(E2.to)]]);
  assert.deepEqual([...readMiscelRecords(other).hangers.keys()], ['99999']);
  const rep = await report(RMS, other);
  assert.ok(rep.limitations.some((l) => l.startsWith('Hangers not compared for these files (BLOCKED: hanger fields: TARGET HANGER_FIELDS_ENGINE_LAYOUT_DIFFERS')));
  // No field row of a hanger the engine does not see: only the engine's own presence and count rows are listed.
  assert.ok(rowsOf(rep, 'Hangers').every((r) => ['Hanger presence', 'Hanger record count at node'].includes(r.property)));
});
test('review S2: two engine layouts that agree on IHGRNODE (MULTIPLE_LAYOUTS_SAME_IHGRNODE) let the hanger fields be compared', async () => {
  const a = withRecords(RMS, { hangers: [blankHanger(E2.to)] });
  const b = withRecords(RMS, { hangers: [blankHanger(E2.to, { hgrdat: [0, 25, 0, 0, 3, 0, 0, 9999.99, 1, 0, 0] })] });
  const ev = (await intakeCiiWorkspaceDocument(bytes(a), 'a.cii', { side: 'SOURCE' })).hangerEvidence;
  assert.deepEqual([ev.status, ev.layout, [...ev.nodes]], ['QUALIFIED', 'MULTIPLE_LAYOUTS_SAME_IHGRNODE', [String(E2.to)]]);
  const rep = await report(a, b);
  assert.deepEqual(rowsOf(rep, 'Hangers').map(row), [['Hanger cold load', OUTCOME.CHANGED, '0', '3', '3']]);
  assert.equal(rep.counts.Hangers.notCompared, undefined);
});
test('review S1, N2: a huge CONTROL count is refused with a code before anything is built; any marker spacing reads', () => {
  for (const field of [1, 2]) {
    const t0 = Date.now(), m = readMiscelRecords(setControl(BASE, 0, field, 1000000000));
    assert.deepEqual([m.state, m.code, m.conflicts[0].expected > 1e9], ['BLOCKED', 'MISCEL_ROW_COUNT_MISMATCH', true]);
    assert.ok(Date.now() - t0 < 2000, 'refused at once, not after building a plan of 10^9 records');
  }
  const spaced = BASE.replace(/^#\$ MISCEL_1/m, '#$  miscel_1').replace(/^#\$ CONTROL/m, '  #$   CONTROL');
  assert.notEqual(spaced, BASE);
  const m = readMiscelRecords(spaced), base = readMiscelRecords(BASE);
  assert.deepEqual([m.state, [...m.nozzles.keys()], m.hangerNodes], ['READ', [...base.nozzles.keys()], base.hangerNodes]);
});
test('review N1: an equipment node must be an end of its owning element (FROM or TO), else BLOCKED', () => {
  assert.equal(readAuxRecords(withRecords(RMS, { equip: [[E1.number, equipment(E1.from)]] }), 'EQUIPMNT').state, 'READ');
  const r = readAuxRecords(withRecords(RMS, { equip: [[E1.number, equipment(E2.to)]] }), 'EQUIPMNT');
  assert.deepEqual([r.state, r.code, r.conflicts[0].node], ['BLOCKED', 'EQUIPMNT_NODE_NOT_ELEMENT_END', String(E2.to)]);
});
test('v14 with a hanger or equipment record: BLOCKED and named, never "0 differences"', async () => {
  const rep = await report(T, setControl(setControl(T, 0, 2, 1), 3, 0, 1));
  assert.ok(rep.limitations.some((l) => l.includes('TARGET MISCEL_VERSION_NOT_MEASURED')));
  assert.ok(rep.limitations.some((l) => l.startsWith('Equipment not compared for these files (BLOCKED: TARGET EQUIPMNT_VERSION_NOT_MEASURED')));
  assert.match(rep.counts.Nozzles.notCompared, /MISCEL_VERSION_NOT_MEASURED/);
});
test('files without records: no row, no limitation of the three families, totals as before (EF-05 self-pair)', async () => {
  const rep = await report(EF05, EF05);
  assert.deepEqual(FAMILIES.map((f) => [rep.counts[f].compared, rep.counts[f].notCompared]), [[0, undefined], [0, undefined], [0, undefined]]);
  assert.ok(!rep.limitations.some((l) => /^(Hangers|Nozzles|Equipment) not compared/.test(l)));
  assert.ok(!rep.limitations.some((l) => /not compared yet/.test(l)));
});
