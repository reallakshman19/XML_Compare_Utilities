// CIIFR Compare & Transfer M2b-3: displacements and forces from exact node vector records, compared per mapped node.
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.6, §6.2 row 9, §6.2.3. Expected values come from the survey
// (D:/t/m2b3-measure/SURVEY.md, shapes.out: independent scripts) and from the synthetic edits, not from the reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { readAuxRecords, nodeVectorRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { compareNodeVectors } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/vector-compare.js';
import { buildCompareReport, OUTCOME } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { familySummary, OUTCOME_FILTERS } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const SRC3 = text('Benchmark/CIICompare/SOURCE 3.CII');
const TGT31 = text('Benchmark/CIICompare/TARGET 3-1.CII');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const T = text('Benchmark/T.CII');
const sha = (t) => createHash('sha256').update(t, 'latin1').digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const doc = (t, side) => readCiiForMap({ text: t, sha256: sha(t), side, name: side.toLowerCase() + '.cii' });
async function report(sourceText, targetText) {
  const S = doc(sourceText, 'SOURCE'), D = doc(targetText, 'TARGET');
  const map = mapCiiPair(S, D, {}, { createdAt: 'T' });
  const rep = await buildCompareReport({ map, source: { bytes: bytes(sourceText), name: 's.cii', doc: S },
    target: { bytes: bytes(targetText), name: 't.cii', doc: D } }, { createdAt: 'T' });
  return { map, rep };
}
const familyRows = (rep, family) => rep.rows.filter((r) => r.family === family);
const row = (r) => [r.property, r.outcome, r.sourceValue, r.targetValue, r.delta];
const setLine = (t, i, f) => t.split('\n').map((l, k) => (k === i ? f(l) : l)).join('\n');
const lineOf = (t, re) => t.split('\n').findIndex((l) => re.test(l));
// A displacement / force record: 2 slots x [node line, 9 lines of 6]; `set` = { 'slot:vector': [6 values] }; rest 9999.99.
const record = (node1, node2 = 0, set = {}, empty = 9999.99) => [1, 2].flatMap((slot) => [[slot === 1 ? node1 : node2],
  ...Array.from({ length: 9 }, (_, v) => set[slot + ':' + (v + 1)] || Array(6).fill(empty))]);
// Identity node pairs for a reader-level compare of a file with itself.
const identity = (...reads) => new Map(reads.flatMap((r) => [...nodeVectorRecords(r).keys()]).map((n) => [n, n]));
const elementOf = (t, kind) => readAuxRecords(t, kind).elements.find((e) => e.pointer > 0).number;
const rmsElements = readAuxRecords(RMS, 'BEND').elements;

// ---- The reader (note §6.2.3) ----
test('records per file equal CONTROL and the survey: SOURCE 3 / TARGET 3-1 one displacement, T.CII six forces, others none', () => {
  const expected = {
    'Benchmark/CIICompare/SOURCE 3.CII': { DISPLMNT: 1, FORCMNT: 0 },
    'Benchmark/CIICompare/TARGET 3-1.CII': { DISPLMNT: 1, FORCMNT: 0 },
    'Benchmark/T.CII': { DISPLMNT: 0, FORCMNT: 6 },
    'fixtures/uxml-v2-transfer/EF05-on/step10.cii': { DISPLMNT: 0, FORCMNT: 0 },
    'fixtures/uxml-v2-transfer/BM2-on/step10.cii': { DISPLMNT: 0, FORCMNT: 0 },
    'fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii': { DISPLMNT: 0, FORCMNT: 0 },
    'Benchmark/S1.CII': { DISPLMNT: 0, FORCMNT: 0 },
  };
  for (const [file, counts] of Object.entries(expected)) {
    for (const [kind, n] of Object.entries(counts)) {
      const r = readAuxRecords(text(file), kind);
      assert.deepEqual([r.state, r.code, r.recordCount, r.byElement.size], ['READ', null, n, n], file + ' ' + kind);
    }
  }
  // Slot 1 holds the owning element's TO node in every public record; slot 2 is never used (node 0).
  assert.deepEqual([...nodeVectorRecords(readAuxRecords(T, 'FORCMNT')).keys()].sort(), ['3385', '600', '665', '670', '690', '695']);
  for (const list of nodeVectorRecords(readAuxRecords(T, 'FORCMNT')).values()) {
    assert.deepEqual([list.length, list[0].slot, list[0].node], [1, 1, list[0].to]);
  }
});
test('record content as stored: v11 F-format with 9999.99, v14 E-format fields that touch (fixed-width decode)', () => {
  const [d] = nodeVectorRecords(readAuxRecords(SRC3, 'DISPLMNT')).get('15450');
  assert.deepEqual([d.element, d.from, d.to, d.pointer, d.slot, d.values.length], [219, '15440', '15450', 1, 1, 54]);
  assert.deepEqual(d.values.slice(0, 6), [-20, -1, 5, 9999.99, 9999.99, 9999.99]);
  assert.equal(d.lines[1] - d.lines[0], 9, 'a slot is 10 lines');
  // T.CII element 136 (635->690), vector 4: "0.000000E+00-2.500000E+03-2.500000E+03 ..." (a whitespace split reads 4 numbers).
  const [f] = nodeVectorRecords(readAuxRecords(T, 'FORCMNT')).get('690');
  assert.deepEqual(f.values.slice(18, 24), [0, -2500, -2500, 0, 0, 0]);
});
test('fail-closed: a version not measured, a node line that is not a whole number, a broken section, a CONTROL mismatch', () => {
  const v = lineOf(SRC3, /^#\$ VERSION/) + 1;
  assert.equal(readAuxRecords(setLine(SRC3, v, (l) => l.replace('11.0000', '12.0000')), 'DISPLMNT').code, 'DISPLMNT_VERSION_NOT_MEASURED');
  const d = lineOf(SRC3, /^#\$ DISPLMNT/) + 1;
  assert.equal(readAuxRecords(setLine(SRC3, d, () => '    15450.5'), 'DISPLMNT').code, 'DISPLMNT_RECORD_UNREADABLE');
  assert.equal(readAuxRecords(setLine(SRC3, d, () => '   -15450.0'), 'DISPLMNT').code, 'DISPLMNT_RECORD_UNREADABLE');
  const lines = SRC3.split('\n'); lines.splice(d + 3, 1);
  assert.equal(readAuxRecords(lines.join('\n'), 'DISPLMNT').code, 'DISPLMNT_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_20');
  const c = lineOf(SRC3, /^#\$ CONTROL/) + 2;
  const ctl = setLine(SRC3, c, (l) => l.slice(0, 2 + 13 * 4) + '2'.padStart(13, ' ') + l.slice(2 + 13 * 5));
  assert.equal(readAuxRecords(ctl, 'DISPLMNT').code, 'DISPLMNT_CONTROL_COUNT_MISMATCH');
});

// ---- Displacements in the report (note §6.2 row 9) ----
test('displacements: SOURCE 3 self-pair 0 rows (presence + 54 values compared); a value edit gives exactly its row', async () => {
  const self = (await report(SRC3, SRC3)).rep;
  assert.deepEqual(familyRows(self, 'Displacements'), []);
  assert.deepEqual(self.counts.Displacements, { compared: 55, same: 55, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0 });
  const el = elementOf(SRC3, 'DISPLMNT');
  const edited = makeSyntheticPair(SRC3, [{ kind: 'AUX_RECORD_FIELD', section: 'DISPLMNT', element: el, row: 1, field: 0, value: -25 },
    { kind: 'AUX_RECORD_FIELD', section: 'DISPLMNT', element: el, row: 2, field: 1, value: 3 }]).text;
  const { rep } = await report(SRC3, edited);
  assert.deepEqual(familyRows(rep, 'Displacements').map(row), [
    ['Displacement D1 DX', OUTCOME.CHANGED, '-20', '-25', '-5'],
    ['Displacement D2 DY', OUTCOME.CHANGED, '9999.99 (not set)', '3', '']]); // no delta against "not set" (review N3)
  assert.match(familyRows(rep, 'Displacements')[0].sourceWitness, /^DISPLMNT record 1 slot 1 \(element 15440->15450\), CII lines \d+-\d+$/);
  assert.deepEqual([familyRows(rep, 'Displacements')[0].sourceKey, familyRows(rep, 'Displacements')[0].targetKey], ['node 15450', 'node 15450']);
  assert.equal(rep.counts.Displacements.compared, 55);
});
test('displacements: removed is "only in SOURCE", added is "only in TARGET", a broken section is BLOCKED and named', async () => {
  const el = elementOf(SRC3, 'DISPLMNT');
  const removed = makeSyntheticPair(SRC3, [{ kind: 'AUX_RECORD_DELETE', section: 'DISPLMNT', element: el }]).text;
  assert.deepEqual(familyRows((await report(SRC3, removed)).rep, 'Displacements').map(row),
    [['Displacement presence', OUTCOME.ONLY_SOURCE, 'displacement', 'no displacement', '']]);
  const e = rmsElements[9];
  const added = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section: 'DISPLMNT', element: e.number, rows: record(Number(e.to), 0, { '1:1': [0, 0, 0, 9999.99, 9999.99, 9999.99] }) }]).text;
  const a = (await report(RMS, added)).rep;
  assert.deepEqual(familyRows(a, 'Displacements').map((r) => [r.property, r.outcome, r.targetKey]), [['Displacement presence', OUTCOME.ONLY_TARGET, 'node ' + e.to]]);
  const broken = makeSyntheticPair(SRC3, [{ kind: 'AUX_POINTER_SET', section: 'DISPLMNT', element: 1, pointer: 2 }]).text;
  const b = (await report(SRC3, broken)).rep;
  assert.match(b.counts.Displacements.notCompared, /^BLOCKED: TARGET DISPLMNT_POINTER_OUT_OF_RANGE/);
  assert.equal(b.counts.Displacements.compared, 0);
});
test('records are node-owned: a node renumbered with its record gives no row; the node is translated through the map', async () => {
  const { text: renumbered, manifest } = makeSyntheticPair(SRC3, [{ kind: 'RENUMBER', from: 15000, add: 10000, aux: true }]);
  assert.ok(manifest[0].auxFieldsChanged > 0);
  assert.ok(nodeVectorRecords(readAuxRecords(renumbered, 'DISPLMNT')).has('25450'));
  const { rep } = await report(SRC3, renumbered);
  assert.deepEqual(familyRows(rep, 'Displacements'), []);
  assert.equal(rep.counts.Displacements.compared, 55);
  // The same record on a reversed element (its pointer moves with the element; the node stays): still the same.
  const reversed = makeSyntheticPair(SRC3, [{ kind: 'REVERSE_ELEMENT', element: elementOf(SRC3, 'DISPLMNT') }]).text;
  assert.deepEqual(familyRows((await report(SRC3, reversed)).rep, 'Displacements'), []);
});
test('two records at one node are held (never paired by order); a record at a node the map does not pair is "not mapped"', async () => {
  const [a, b] = [rmsElements[9], rmsElements[10]];
  assert.equal(b.from, a.to, 'consecutive elements share a node');
  const two = makeSyntheticPair(RMS, [
    { kind: 'AUX_RECORD_ADD', section: 'DISPLMNT', element: a.number, rows: record(Number(a.to), 0, { '1:1': [1, 0, 0, 0, 0, 0] }) },
    { kind: 'AUX_RECORD_ADD', section: 'DISPLMNT', element: b.number, rows: record(Number(a.to), 0, { '1:1': [2, 0, 0, 0, 0, 0] }) }]).text;
  const one = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section: 'DISPLMNT', element: a.number, rows: record(Number(a.to), 0, { '1:1': [1, 0, 0, 0, 0, 0] }) }]).text;
  const { rep } = await report(one, two);
  assert.deepEqual(familyRows(rep, 'Displacements').map(row), [['Displacement record pairing', OUTCOME.HELD, '1 displacement record', '2 displacement records', '']]);
  assert.match(familyRows(rep, 'Displacements')[0].sourceWitness, /^VECTOR_RECORD_PAIRING_REFUSED \(1 SOURCE, 2 TARGET records at the node; never paired by order\); DISPLMNT record 1 slot 1/);
  assert.deepEqual([rep.counts.Displacements.held, rep.counts.Displacements.compared], [1, 0]);
  // Both sides with the same two records: still held, because which record pairs with which is not known.
  assert.deepEqual(familyRows((await report(two, two)).rep, 'Displacements').map((r) => r.outcome), [OUTCOME.HELD]);
  // A record at node 99999, which no element of either file has: named "not mapped", not compared.
  const lost = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section: 'DISPLMNT', element: a.number, rows: record(99999) }]).text;
  const n = (await report(RMS, lost)).rep;
  assert.deepEqual(familyRows(n, 'Displacements').map(row), [['Displacement record (node not mapped)', OUTCOME.NOT_MAPPED, '', '1 displacement record', '']]);
  assert.deepEqual([n.counts.Displacements.notMapped, n.counts.Displacements.compared], [1, 0]);
});
test('slot 2 (never filled in a public file) is compared like slot 1 when its node is not 0', async () => {
  const e = rmsElements[9];
  const base = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section: 'DISPLMNT', element: e.number,
    rows: record(Number(e.to), Number(e.from), { '1:1': [1, 1, 1, 9999.99, 9999.99, 9999.99], '2:3': [0, 0, 7, 0, 0, 0] }) }]).text;
  const edited = makeSyntheticPair(base, [{ kind: 'AUX_RECORD_FIELD', section: 'DISPLMNT', element: e.number, row: 13, field: 2, value: 8 }]).text;
  const { rep } = await report(base, edited);
  assert.deepEqual(familyRows(rep, 'Displacements').map((r) => [...row(r), r.sourceKey]), [['Displacement D3 DZ', OUTCOME.CHANGED, '7', '8', '1', 'node ' + e.from]]);
  assert.match(familyRows(rep, 'Displacements')[0].sourceWitness, /slot 2 \(element/);
  assert.equal(rep.counts.Displacements.compared, 2 * 55);
});

// ---- Forces (v14, T.CII) ----
test('forces (T.CII): self 0 changes (6 x 55 compared); a value of vector 5 and of vector 7 each give their own row', () => {
  const s = readAuxRecords(T, 'FORCMNT');
  const self = compareNodeVectors('FORCMNT', 'Forces', identity(s), s, s, () => '');
  assert.equal(self.blocked, null);
  assert.deepEqual([self.items.length, self.items.filter((i) => i.outcome !== OUTCOME.SAME).length], [6 * 55, 0]);
  const el665 = s.elements.find((e) => e.to === '665').number, el670 = s.elements.find((e) => e.to === '670').number;
  const edited = makeSyntheticPair(T, [{ kind: 'AUX_RECORD_FIELD', section: 'FORCMNT', element: el665, row: 5, field: 1, value: -3000 },
    { kind: 'AUX_RECORD_FIELD', section: 'FORCMNT', element: el670, row: 7, field: 0, value: 2600 }]).text;
  const t = readAuxRecords(edited, 'FORCMNT');
  const out = compareNodeVectors('FORCMNT', 'Forces', identity(s, t), s, t, () => '');
  assert.deepEqual(out.items.filter((i) => i.outcome !== OUTCOME.SAME).map((i) => [...row(i), i.sourceKey]), [
    ['Force F5 value 2', OUTCOME.CHANGED, '-2500', '-3000', '-500', 'node 665'],
    ['Force F7 value 1', OUTCOME.CHANGED, '2500', '2600', '100', 'node 670']]);
});
test('forces in the report (T.CII self-pair): 6 x 55 compared, no row, counted in the total', async () => {
  const { rep } = await report(T, T);
  assert.deepEqual(familyRows(rep, 'Forces'), []);
  assert.deepEqual([rep.counts.Forces.compared, rep.counts.Forces.same, rep.counts.Forces.notCompared], [6 * 55, 6 * 55, undefined]);
  const aux = ['Bends', 'Reducers', 'Flanges', 'Allowables', 'Displacements', 'Forces'].reduce((n, f) => n + rep.counts[f].compared, 0);
  assert.equal(rep.comparedPropertyCount, rep.engine.comparedPropertyCount + aux);
});
test('a family that cannot be read is BLOCKED on the side that cannot be read; no "not compared yet" line is left (M2b-4)', async () => {
  const s = readAuxRecords(SRC3, 'DISPLMNT');
  const broken = { ...s, state: 'BLOCKED', code: 'DISPLMNT_POINTER_SHARED' };
  assert.deepEqual(compareNodeVectors('DISPLMNT', 'Displacements', identity(s), broken, s, () => '').blocked,
    { family: 'Displacements', state: 'BLOCKED', reason: 'SOURCE DISPLMNT_POINTER_SHARED' });
  const { rep } = await report(RMS, RMS);
  assert.ok(!rep.limitations.some((l) => /not compared yet/.test(l)));
  assert.ok(rep.limitations.some((l) => l.startsWith('Hanger presence and count at a node come from the engine')));
  assert.ok(!rep.limitations.some((l) => /^Displacements, forces, hangers/.test(l)));
  assert.deepEqual([rep.counts.Displacements.compared, rep.counts.Forces.compared], [0, 0]);
});

// ---- Review round 1 (PR #335) ----
test('review S1: SOURCE 3 against TARGET 3-1 (no node pairs): both records "not mapped", named in the count, listed as not compared', async () => {
  const { rep } = await report(SRC3, TGT31);
  assert.deepEqual(rep.counts.Displacements, { compared: 0, same: 0, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 2 });
  assert.deepEqual(familyRows(rep, 'Displacements').map((r) => [r.property, r.outcome, r.sourceKey, r.targetKey]).sort(), [
    ['Displacement record (node not mapped)', OUTCOME.NOT_MAPPED, '', 'node 9200'],
    ['Displacement record (node not mapped)', OUTCOME.NOT_MAPPED, 'node 15450', '']]);
  assert.ok(familySummary(rep).split(' · ').includes('Displacements 0 (+2 not mapped)'), 'never a bare "Displacements 0"');
  const listed = (filter) => familyRows(rep, 'Displacements').filter(OUTCOME_FILTERS[filter]).length;
  assert.deepEqual([listed('differences'), listed('notCompared'), listed('held'), listed('all')], [0, 2, 0, 2]);
});
test('review S1: the counts line and filters of the older families are unchanged', () => {
  const counts = (o) => ({ compared: 0, same: 0, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0, ...o });
  const rep = { counts: { Restraints: counts({ changed: 1, held: 2 }), Bends: counts({ notCompared: 'BLOCKED: x' }),
    'Not compared': counts({ notMapped: 3, onlyInSource: 1 }) } };
  assert.equal(familySummary(rep), 'Restraints 1 (+2 held) · Bends not compared (BLOCKED) · Not compared 4');
  const r = (family, outcome) => ({ family, outcome });
  assert.deepEqual([r('Restraints', 'changed'), r('Restraints', 'held'), r('Not compared', 'not mapped'), r('Forces', 'not mapped')]
    .map((x) => Object.keys(OUTCOME_FILTERS).filter((k) => OUTCOME_FILTERS[k](x)).join(',')),
  ['differences,all', 'held,all', 'notCompared,all', 'notCompared,all']);
});
test('review N1: values in a slot whose node is 0 block the family (never read as nothing)', () => {
  const e = rmsElements[9];
  const add = (section, rows) => makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section, element: e.number, rows }]).text;
  const clean = readAuxRecords(add('DISPLMNT', record(Number(e.to))), 'DISPLMNT');
  assert.deepEqual([clean.state, clean.code], ['READ', null]);
  const hidden = readAuxRecords(add('DISPLMNT', record(Number(e.to), 0, { '2:1': [5, 9999.99, 9999.99, 9999.99, 9999.99, 9999.99] })), 'DISPLMNT');
  assert.deepEqual([hidden.state, hidden.code], ['BLOCKED', 'DISPLMNT_UNUSED_SLOT_HAS_VALUES']);
  // Forces: the empty value is 0, so 0 is clean and 9999.99 in an unused slot is not.
  assert.deepEqual(readAuxRecords(add('FORCMNT', record(Number(e.to), 0, {}, 0)), 'FORCMNT').code, null);
  const forces = readAuxRecords(add('FORCMNT', record(Number(e.to), 0, { '2:9': [0, 0, 0, 0, 0, 1] }, 0)), 'FORCMNT');
  assert.deepEqual([forces.state, forces.code], ['BLOCKED', 'FORCMNT_UNUSED_SLOT_HAS_VALUES']);
  // A record whose both nodes are 0 and whose values are empty holds nothing: read, no node record.
  assert.equal(nodeVectorRecords(readAuxRecords(add('DISPLMNT', record(0)), 'DISPLMNT')).size, 0);
});
