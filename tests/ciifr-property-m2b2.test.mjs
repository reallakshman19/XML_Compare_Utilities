// CIIFR Compare & Transfer M2b-2: reducers, flanges and allowables from exact records; families without a measured layout.
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.5, §6.2 rows 8 and 11, §6.2.2. Expected values come from the survey
// (D:/t/m2b2-measure/SURVEY.md, shapes.out: independent scripts) and from the synthetic edits, not from the reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { readAuxRecords, presentUnmeasuredFamilies, ciiVersion } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { compareAuxFamily } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-compare.js';
import { buildCompareReport, OUTCOME } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const EF05 = text('fixtures/uxml-v2-transfer/EF05-on/step10.cii');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const SRC3 = text('Benchmark/CIICompare/SOURCE 3.CII');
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
// The same file on both sides: every element mapped to itself (for the reader-level compare of T.CII, 1614 elements).
const idMap = (read) => ({ elements: read.elements.map((e) => ({ status: 'mapped', source: e.from + '->' + e.to, target: e.from + '->' + e.to,
  sourceElement: e.number, targetElement: e.number })) });
const firstWith = (read) => read.elements.find((e) => e.pointer > 0).number;
/** Replace line `i` (0-based, counted in the whole file) of a text. */
const setLine = (t, i, f) => t.split('\n').map((l, k) => (k === i ? f(l) : l)).join('\n');
const lineOf = (t, re) => t.split('\n').findIndex((l) => re.test(l));

// ---- The reader (note §6.2.2) ----
test('records per file and family equal CONTROL and the survey counts; each family reads on every public file', () => {
  const expected = {
    'fixtures/uxml-v2-transfer/EF05-on/step10.cii': { REDUCER: 3, FLANGE: 0, ALLOWABLE: 0 },
    'fixtures/uxml-v2-transfer/BM2-on/step10.cii': { REDUCER: 9, FLANGE: 0, ALLOWABLE: 0 },
    'fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii': { REDUCER: 1, FLANGE: 0, ALLOWABLE: 0 },
    'Benchmark/CIICompare/SOURCE 3.CII': { REDUCER: 1, FLANGE: 0, ALLOWABLE: 3 },
    'Benchmark/CIICompare/TARGET 3-1.CII': { REDUCER: 1, FLANGE: 0, ALLOWABLE: 3 },
    'Benchmark/CIICompare/BM_CII_SOURCE.CII': { REDUCER: 0, FLANGE: 0, ALLOWABLE: 1 },
    'Benchmark/CIICompare/BM_CII_TARGET1.CII': { REDUCER: 0, FLANGE: 0, ALLOWABLE: 1 },
    'Benchmark/S1.CII': { REDUCER: 0, FLANGE: 0, ALLOWABLE: 0 },
    'Benchmark/T.CII': { REDUCER: 9, FLANGE: 16, ALLOWABLE: 8 },
  };
  for (const [file, counts] of Object.entries(expected)) {
    const t = text(file);
    for (const [kind, n] of Object.entries(counts)) {
      const r = readAuxRecords(t, kind);
      assert.deepEqual([r.state, r.code, r.recordCount, r.byElement.size], ['READ', null, n, n], file + ' ' + kind);
    }
    assert.deepEqual(presentUnmeasuredFamilies(t), [], file + ': no expansion joint, uniform load, wind or offset record');
  }
  assert.equal(readAuxRecords(T, 'BEND').recordCount, 317, 'BEND reads v14 T.CII (317 records = CONTROL)');
  assert.deepEqual([ciiVersion(EF05), ciiVersion(T)], [11, 14]);
});
test('record content as stored: reducers in v11 (1 row) and v14 (2 rows), a flange with its name, allowables 26 / 28 rows', () => {
  const ef = readAuxRecords(EF05, 'REDUCER'), t = readAuxRecords(T, 'REDUCER');
  assert.deepEqual([...ef.byElement.get(firstWith(ef)).values], [219.1, 0, 49.83, 0, 0]);
  assert.deepEqual([...t.byElement.values()].find((r) => r.pointer === 1).values.slice(0, 3), [168.3, 10.9728, 30.8]);
  assert.equal([...t.byElement.values()][0].values.length, 10);
  const flange = [...readAuxRecords(T, 'FLANGE').byElement.values()].find((r) => r.pointer === 1);
  assert.deepEqual([flange.values.length, flange.values[0], flange.values[14]], [5 + 6 + 3 + 1 + 48, 2, 'ASME-2009-900-1.1']);
  assert.equal(flange.lines[1] - flange.lines[0], 11, 'a flange record is 12 lines');
  assert.equal([...readAuxRecords(SRC3, 'ALLOWABLE').byElement.values()][0].values.length, 25 * 6 + 3);
  assert.equal([...readAuxRecords(T, 'ALLOWABLE').byElement.values()][0].values.length, 25 * 6 + 2 + 12);
});
test('fail-closed: a version not measured, a flange in v11, a broken flange section; a numeric flange name and blank-only FLANGES read', () => {
  // VERSION 12: the reducer (and bend) of RMS-BLOW-1 are never read with a v11 or v14 layout.
  const v = lineOf(RMS, /^#\$ VERSION/) + 1;
  const v12 = setLine(RMS, v, (l) => l.replace('11.0000', '12.0000'));
  assert.equal(ciiVersion(v12), 12);
  assert.equal(readAuxRecords(v12, 'REDUCER').code, 'REDUCER_VERSION_NOT_MEASURED');
  assert.equal(readAuxRecords(v12, 'BEND').code, 'BEND_VERSION_NOT_MEASURED');
  assert.deepEqual([readAuxRecords(v12, 'FLANGE').state, readAuxRecords(v12, 'FLANGE').recordCount], ['READ', 0], 'no flange: nothing to refuse');
  // A v11 file whose CONTROL counts a flange: flanges are measured on v14 only.
  const c = lineOf(EF05, /^#\$ CONTROL/) + 1;
  const flangeV11 = setLine(EF05, c, (l) => l.slice(0, 2 + 13 * 5) + '1'.padStart(13, ' ') + l.slice(2 + 13 * 6));
  assert.equal(readAuxRecords(flangeV11, 'FLANGE').code, 'FLANGE_VERSION_NOT_MEASURED');
  // A line missing inside FLANGES (a blank name line counts): 191 lines, not a multiple of 12.
  const f = lineOf(T, /^#\$ FLANGES/) + 4;
  const broken = T.split('\n').filter((_, k) => k !== f).join('\n');
  assert.equal(readAuxRecords(broken, 'FLANGE').code, 'FLANGE_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_12');
  // Review round 1: a name that reads as a number ("150") is a name; the record is still checked by its number rows.
  const named150 = setLine(T, f, () => '150');
  const r150 = readAuxRecords(named150, 'FLANGE');
  assert.deepEqual([r150.state, [...r150.byElement.values()].find((r) => r.pointer === 1).values[14]], ['READ', '150']);
  // A record out of place: one line lost from record 1 and one blank line added at the end of FLANGES (the row count stays
  // 192 = 16 x 12) shifts every row after it, so a 3-number row meets a 6-number place and the record is unreadable.
  const lines = T.split('\n'); const end = lines.findIndex((l, k) => k > f && /^#\$/.test(l));
  lines.splice(end, 0, ''); lines.splice(f - 2, 1);
  assert.equal(readAuxRecords(lines.join('\n'), 'FLANGE').code, 'FLANGE_RECORD_UNREADABLE');
  // Review round 1: blank lines alone in FLANGES are no record (v11 EF-05 stays READ); one blank line inside a section with
  // records still breaks the row count (v14 T.CII).
  const fe = lineOf(EF05, /^#\$ FLANGES/);
  const blankV11 = setLine(EF05, fe, (l) => l + '\n\n   ');
  assert.deepEqual([readAuxRecords(blankV11, 'FLANGE').state, readAuxRecords(blankV11, 'FLANGE').recordCount], ['READ', 0]);
  const blankV14 = setLine(T, f, (l) => l + '\n');
  assert.equal(readAuxRecords(blankV14, 'FLANGE').code, 'FLANGE_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_12');
});

// ---- Reducers in the report (note §6.2 row 8) ----
test('reducers: self-pair 0 rows (presence + 5 fields compared); one far-end OD edit gives exactly its row', async () => {
  const self = (await report(RMS, RMS)).rep;
  assert.deepEqual(familyRows(self, 'Reducers'), []);
  assert.deepEqual(self.counts.Reducers, { compared: 6, same: 6, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0 });
  const el = firstWith(readAuxRecords(RMS, 'REDUCER'));
  const { text: edited } = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_FIELD', section: 'REDUCERS', element: el, row: 0, field: 0, value: 88.9 }]);
  const { rep } = await report(RMS, edited);
  assert.deepEqual(familyRows(rep, 'Reducers').map(row), [['Reducer far-end OD', OUTCOME.CHANGED, '114.3', '88.9', '-25.4']]);
  assert.match(familyRows(rep, 'Reducers')[0].sourceWitness, /^REDUCERS record 1, CII lines \d+-\d+$/);
});
test('reducers: removed is "only in SOURCE", added is "only in TARGET", a broken section is BLOCKED and named', async () => {
  const el = firstWith(readAuxRecords(RMS, 'REDUCER'));
  const removed = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_DELETE', section: 'REDUCERS', element: el }]).text;
  assert.deepEqual(familyRows((await report(RMS, removed)).rep, 'Reducers').map((r) => [r.property, r.outcome]), [['Reducer presence', OUTCOME.ONLY_SOURCE]]);
  const added = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section: 'REDUCERS', element: 1, rows: [[60.3, 3.91, 0, 0, 0]] }]);
  assert.deepEqual(familyRows((await report(RMS, added.text)).rep, 'Reducers').map((r) => [r.property, r.outcome]), [['Reducer presence', OUTCOME.ONLY_TARGET]]);
  const shared = makeSyntheticPair(RMS, [{ kind: 'AUX_POINTER_SET', section: 'REDUCERS', element: el === 1 ? 2 : 1, pointer: 1 }]).text;
  const { rep } = await report(RMS, shared);
  assert.match(rep.counts.Reducers.notCompared || '', /^BLOCKED: TARGET REDUCER_POINTER_SHARED/);
  assert.ok(rep.limitations.some((l) => /^Reducers not compared for these files \(BLOCKED: TARGET REDUCER_POINTER_SHARED/.test(l)));
  assert.equal(rep.counts.Reducers.compared, 0);
});
test('a reducer on a reversed element: its fields are held (the far end changes with the direction), its presence is compared', async () => {
  const el = firstWith(readAuxRecords(RMS, 'REDUCER'));
  const { rep, map } = await report(RMS, makeSyntheticPair(RMS, [{ kind: 'REVERSE_ELEMENT', element: el }]).text);
  const e = readAuxRecords(RMS, 'REDUCER').elements[el - 1];
  assert.equal(map.elements.find((m) => m.source === e.from + '->' + e.to).status, 'reversed');
  assert.deepEqual(familyRows(rep, 'Reducers').map((r) => [r.property, r.outcome]), [['Reducer record (reversed element)', OUTCOME.HELD]]);
  assert.match(familyRows(rep, 'Reducers')[0].sourceWitness, /^AUX_RECORD_ON_REVERSED_ELEMENT \(the far end changes with the direction\); REDUCERS record 1/);
  assert.deepEqual([rep.counts.Reducers.held, rep.counts.Reducers.compared], [1, 1], 'held fields not counted; presence counted');
  // Review round 1: a reducer removed on a reversed element is "only in SOURCE", not held.
  const gone = makeSyntheticPair(RMS, [{ kind: 'REVERSE_ELEMENT', element: el }, { kind: 'AUX_RECORD_DELETE', section: 'REDUCERS', element: el }]).text;
  const g = (await report(RMS, gone)).rep;
  assert.deepEqual(familyRows(g, 'Reducers').map((r) => [r.property, r.outcome]), [['Reducer presence', OUTCOME.ONLY_SOURCE]]);
  assert.deepEqual([g.counts.Reducers.onlyInSource, g.counts.Reducers.held], [1, 0]);
});
test('v11 against v14: reducers are BLOCKED (layouts differ), never compared field by field', () => {
  const s = readAuxRecords(EF05, 'REDUCER');
  const out = compareAuxFamily('REDUCER', 'Reducers', idMap(s), s, { ...s, version: 14 }, () => '');
  assert.deepEqual(out.items, []);
  assert.equal(out.blocked.reason, 'CIIFR_AUX_LAYOUT_DIFFERS_BY_VERSION (SOURCE v11, TARGET v14)');
});

// ---- Allowables (note §6.2 row 11) ----
test('allowables: SOURCE 3 self-pair 0 rows (3 x (1 + 153) compared); one field edit gives one row; a reversed element is compared, not held', async () => {
  const self = (await report(SRC3, SRC3)).rep;
  assert.deepEqual(familyRows(self, 'Allowables'), []);
  assert.equal(self.counts.Allowables.compared, 3 * (1 + 153));
  const el = firstWith(readAuxRecords(SRC3, 'ALLOWABLE'));
  const { text: edited } = makeSyntheticPair(SRC3, [{ kind: 'AUX_RECORD_FIELD', section: 'ALLOWBLS', element: el, row: 1, field: 3, value: 1234.5 }]);
  const { rep } = await report(SRC3, edited);
  assert.deepEqual(familyRows(rep, 'Allowables').map(row), [['Allowables row 2 field 4', OUTCOME.CHANGED, '9999.99', '1234.5', '-8765.49']]);
  assert.equal(rep.counts.Allowables.compared, 3 * (1 + 153), 'unchanged fields are counted, not listed');
  const rev = (await report(SRC3, makeSyntheticPair(SRC3, [{ kind: 'REVERSE_ELEMENT', element: el }]).text)).rep;
  assert.deepEqual([familyRows(rev, 'Allowables').length, rev.counts.Allowables.held, rev.counts.Allowables.compared], [0, 0, 3 * (1 + 153)]);
});

// ---- Flanges (v14, T.CII) ----
test('flanges (T.CII, v14): self 0 changes (16 x 64 compared); a name change and a value change give exactly their rows', () => {
  const s = readAuxRecords(T, 'FLANGE');
  const self = compareAuxFamily('FLANGE', 'Flanges', idMap(s), s, s, () => '');
  assert.equal(self.blocked, null);
  assert.deepEqual([self.items.length, self.items.filter((i) => i.outcome !== OUTCOME.SAME).length], [16 * 64, 0]);
  const n = lineOf(T, /^#\$ FLANGES/) + 4;
  const renamed = setLine(T, n, (l) => l.replace('ASME-2009-900-1.1', 'ASME-2009-900-1.2'));
  const a = compareAuxFamily('FLANGE', 'Flanges', idMap(s), s, readAuxRecords(renamed, 'FLANGE'), () => '');
  assert.deepEqual(a.items.filter((i) => i.outcome !== OUTCOME.SAME).map(row), [['Flange name', OUTCOME.CHANGED, 'ASME-2009-900-1.1', 'ASME-2009-900-1.2', '']]);
  const el = s.elements.find((e) => e.pointer === 1).number;
  const valued = makeSyntheticPair(T, [{ kind: 'AUX_RECORD_FIELD', section: 'FLANGES', element: el, row: 0, field: 2, value: 700 }]).text;
  const b = compareAuxFamily('FLANGE', 'Flanges', idMap(s), s, readAuxRecords(valued, 'FLANGE'), () => '');
  assert.deepEqual(b.items.filter((i) => i.outcome !== OUTCOME.SAME).map(row), [['Flange row 1 field 3', OUTCOME.CHANGED, '616', '700', '84']]);
  // A flange on a reversed element: presence compared, fields held (the flange end changes with the direction).
  const rev = idMap(s); rev.elements[el - 1].status = 'reversed';
  const h = compareAuxFamily('FLANGE', 'Flanges', rev, s, s, () => '');
  const held = h.items.filter((i) => i.outcome !== OUTCOME.SAME);
  assert.deepEqual(held.map((i) => [i.property, i.outcome]), [['Flange record (reversed element)', OUTCOME.HELD]]);
  assert.match(held[0].sourceWitness, /^AUX_RECORD_ON_REVERSED_ELEMENT \(the flange end changes with the direction\); FLANGES record 1/);
  assert.equal(h.items.length, 15 * 64 + 2);
});
test('flanges in the report (T.CII self-pair): 16 x 64 compared, no row, counted in the total', async () => {
  const { rep } = await report(T, T);
  assert.deepEqual(familyRows(rep, 'Flanges'), []);
  assert.deepEqual([rep.counts.Flanges.compared, rep.counts.Flanges.same, rep.counts.Flanges.notCompared], [16 * 64, 16 * 64, undefined]);
  const aux = ['Bends', 'Reducers', 'Flanges', 'Allowables', 'Displacements', 'Forces'].reduce((n, f) => n + rep.counts[f].compared, 0);
  assert.equal(rep.comparedPropertyCount, rep.engine.comparedPropertyCount + aux);
});

// ---- Families without a measured layout ----
test('expansion joints, uniform loads, wind, offsets: a file with any is named "not compared (NOT MEASURED)", never 0 differences', async () => {
  const at = lineOf(RMS, /^#\$ EXPJT/);
  const withEj = setLine(RMS, at, (l) => l + '\n     1.00000      2.00000      3.00000');
  assert.deepEqual(presentUnmeasuredFamilies(withEj).map((f) => [f.family, f.rows, f.pointers, f.control]), [['Expansion joints', 1, 0, 0]]);
  const { rep } = await report(RMS, withEj);
  assert.match(rep.counts['Expansion joints'].notCompared, /^NOT MEASURED: CIIFR_AUX_LAYOUT_NOT_MEASURED TARGET EXPJT \(1 rows, 0 element pointers, CONTROL 0\)$/);
  assert.ok(rep.limitations.some((l) => l.startsWith('Expansion joints not compared for these files (NOT MEASURED')));
  const clean = (await report(RMS, RMS)).rep;
  assert.equal(clean.counts['Expansion joints'], undefined);
  // A wind pointer alone (ELEMENTS block row 13, field 2) is enough to name the family.
  const e = lineOf(RMS, /^#\$ ELEMENTS/) + 1 + 13;
  const wind = setLine(RMS, e, (l) => l.slice(0, 15) + '1'.padStart(13, ' ') + l.slice(28));
  assert.deepEqual(presentUnmeasuredFamilies(wind).map((f) => [f.family, f.pointers]), [['Wind', 1]]);
  // Review round 1: a blank pointer field is not "none": blanking the uniform-load pointer (row 13, field 1) names the family.
  const blank = setLine(RMS, e, (l) => ' '.repeat(15) + l.slice(15));
  assert.deepEqual(presentUnmeasuredFamilies(blank).map((f) => [f.family, f.pointers, f.unreadable]), [['Uniform loads', 0, 1]]);
  // A pointer row of another length cannot show "none" for any of its fields.
  const short = setLine(RMS, e, (l) => l.slice(0, 41));
  assert.deepEqual(presentUnmeasuredFamilies(short).map((f) => [f.family, f.unreadable]), [['Uniform loads', 1], ['Wind', 1], ['Offsets', 1]]);
  // Through the report the engine already refuses such a pointer row for the whole report (no "0 differences" either way).
  await assert.rejects(report(RMS, blank), /CII_WORKSPACE_RIGID_AUXILIARY_PARSE_BLOCKED/);
  await assert.rejects(report(RMS, short), /CII_WORKSPACE_RIGID_AUXILIARY_PARSE_BLOCKED/);
  // A CONTROL count alone names the family (CONTROL row 2, field 1 = uniform loads); an unreadable CONTROL row says so.
  const c = lineOf(RMS, /^#\$ CONTROL/) + 3;
  const ctl = setLine(RMS, c, (l) => l.slice(0, 2) + '1'.padStart(13, ' ') + l.slice(15));
  assert.deepEqual(presentUnmeasuredFamilies(ctl).map((f) => [f.family, f.control]), [['Uniform loads', 1]]);
  assert.equal((await report(RMS, ctl)).rep.counts['Uniform loads'].notCompared,
    'NOT MEASURED: CIIFR_AUX_LAYOUT_NOT_MEASURED TARGET UNIFORM (0 rows, 0 element pointers, CONTROL 1)');
  const junk = (await report(RMS, setLine(RMS, c, () => '  garbage'))).rep;
  assert.equal(junk.counts['Uniform loads'].notCompared, 'NOT MEASURED: CIIFR_AUX_LAYOUT_NOT_MEASURED TARGET UNIFORM (0 rows, 0 element pointers, CONTROL unreadable)');
  assert.equal(junk.counts.Allowables.notCompared, 'BLOCKED: TARGET ALLOWABLE_CONTROL_COUNT_UNREADABLE');
});
test('the total adds every exact-record family to the engine count', async () => {
  const { rep } = await report(SRC3, SRC3);
  const aux = ['Bends', 'Reducers', 'Flanges', 'Allowables', 'Displacements', 'Forces'].reduce((n, f) => n + rep.counts[f].compared, 0);
  assert.equal(aux, 37 * 15 + 1 * 6 + 3 * 154 + 1 * 55, 'M2b-3: plus the one displacement record (presence + 54 values)');
  assert.equal(rep.comparedPropertyCount, rep.engine.comparedPropertyCount + aux);
});
