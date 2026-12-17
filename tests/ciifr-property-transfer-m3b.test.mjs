// CIIFR Compare & Transfer M3b: transfer into the existing number fields of the records TARGET already has (bends, reducers,
// flanges, allowables, displacements, forces, hangers; equipment by place since Rev 4.12; nozzles compared, not written), with
// the M3a proof.
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.9, §7.2 (M3b), §7.4, §7.5. The expected values come from the edits (each names its
// record, field and value on its own); the written bytes are checked against SOURCE and TARGET outside the transfer code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planTransfer, writeTransfer, proveTransfer, transferRowKeys, TRANSFER_FAMILIES } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { formatLike, planRecordField, applyRecordFields, RECORD_RULE, RECORD_NOT_WRITTEN, RECORD_FAMILIES } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/record-writer.js';
import { rowValueSpans, columnSpan } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/record-spans.js';
import { readAuxRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { readMiscelRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/miscel-records.js';
import { transferTickable, RECORD_TRANSFER_FAMILIES } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { REASON_TEXT, refusalText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const S1 = text('Benchmark/S1.CII');
const SRC3 = text('Benchmark/CIICompare/SOURCE 3.CII');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const latin1 = (b) => Buffer.from(b).toString('latin1');
const ALL = [...TRANSFER_FAMILIES];
const edited = (t, edits) => makeSyntheticPair(t, edits).text;
const recordField = (section, element, row, field, value) => ({ kind: 'AUX_RECORD_FIELD', section, element, row, field, value });
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);
const firstWith = (t, kind) => readAuxRecords(t, kind).elements.find((e) => e.pointer);

function setup(sourceText, targetText) {
  const sb = bytes(sourceText), tb = bytes(targetText);
  const S = readCiiForMap({ text: sourceText, name: 'S.cii', sha256: sha(sb), side: 'SOURCE' });
  const T = readCiiForMap({ text: targetText, name: 'T.cii', sha256: sha(tb), side: 'TARGET' });
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  return { map, sb, tb, input: { map, source: { bytes: sb, name: 'a.cii' }, target: { bytes: tb, name: 'b.cii' } } };
}
async function transfer(sourceText, targetText, picks = { families: ALL }) {
  const s = setup(sourceText, targetText);
  const sb0 = s.sb.slice(), tb0 = s.tb.slice();
  const result = await runTransfer(s.input, picks, { createdAt: 'T' });
  assert.ok(sha(s.sb) === sha(sb0) && sha(s.tb) === sha(tb0), 'SOURCE and TARGET bytes are unchanged after the run');
  return { ...s, result };
}
const written = (result) => result.rows.filter((r) => r.state === 'WRITE').map((r) => [r.family, r.property]);
// Every byte outside the audited spans equals TARGET; inside, the field holds the SOURCE number of its row.
function assertRecordChanges(result, tb) {
  const spans = result.audit.changes.map((c) => [c.byteStart, c.byteEnd]);
  for (let i = 0; i < tb.length; i += 1) if (!spans.some(([a, b]) => i >= a && i < b)) assert.equal(result.bytes[i], tb[i], 'byte ' + i);
  const rowOf = new Map(result.rows.map((r) => [r.key, r]));
  for (const c of result.audit.changes.filter((x) => x.rule === RECORD_RULE)) {
    const text = latin1(result.bytes.subarray(c.byteStart, c.byteEnd));
    assert.equal(text, c.after);
    assert.equal(Number(text.trim()), Number(rowOf.get(c.rows[0]).sourceValue.replace(/ \(not set\)$/, '')));
  }
}

// ---- The format rule (survey §4) ----
test('a value is printed in the style of the field it replaces, the same width; one it cannot hold exactly is refused', () => {
  assert.equal(formatLike('   3.778222E+01', 41.23456), '   4.123456E+01');               // v14 E-format, 7 digits
  assert.equal(formatLike('-2.020200E+00', -1234.567), '-1.234567E+03');                 // the field touched already: full width
  assert.equal(formatLike(' 0.000000E+00', -2.0202), ' -2.02020E+00');                    // keeps the space: one digit fewer, exact
  assert.equal(formatLike(' 0.000000E+00', -1234.567), null);                             // keeps the space only by rounding: refused
  assert.equal(formatLike('    152.400    ', 153), '    153.000    ');                   // same length: where the old sat
  assert.equal(formatLike('        152.400', 1500.25), '        1500.25');               // right-aligned
  assert.equal(formatLike('     0.000000', 7.11), '      7.11000');                       // fixed: the engine's 6 significant
  assert.equal(formatLike('     0.000000', 123.4567), null);                             // 7 significant digits: not exact
  assert.equal(formatLike('   3.778222E+01', 1.23456789), null);
  assert.equal(formatLike('     0.000000', NaN), null);
  // Integer fields (the hanger I13 fields; review round 1, S2): a whole number, printed as one; anything else refused.
  assert.equal(formatLike('            0', 2), '            2');
  assert.equal(formatLike('              1', 170), '            170');
  assert.equal(formatLike('            0', 2.5), null);
  assert.equal(formatLike('            0', 2.0000001), null);
});

test('record spans: a row in fixed columns gives each value its span; a row that is not gives none', () => {
  const line = { text: '       0.000000     0.000000     -2.02020', start: 100 };
  assert.deepEqual(rowValueSpans(line, [0, 0, -2.0202]), [[100, 115], [115, 128], [128, 141]]);
  assert.deepEqual(rowValueSpans({ text: '0.0 0.0 -2.0202', start: 0 }, [0, 0, -2.0202]), [null, null, null]);
  assert.deepEqual(rowValueSpans({ ...line, text: line.text + '  9' }, [0, 0, -2.0202]), [null, null, null]);
  assert.deepEqual(rowValueSpans(line, [1, 0, -2.0202]), [null, null, null]);          // columns that give other values
  assert.deepEqual(columnSpan(0), [0, 15]);
  assert.deepEqual(columnSpan(5), [67, 80]);
  // v14 numbers that touch: the fixed columns are the fields
  const touching = { text: '   0.000000E+00-2.500000E+03 2.500000E+03', start: 0 };
  assert.deepEqual(rowValueSpans(touching, [0, -2500, 2500]), [[0, 15], [15, 28], [28, 41]]);
});

// ---- Transfer on the public files ----
test('RMS-BLOW-1 (v11): two bend fields go back to SOURCE; the new file is SOURCE byte for byte; proof all green', async () => {
  const el = firstWith(RMS, 'BEND').number;
  const t = edited(RMS, [recordField('BEND', el, 0, 0, 999), recordField('BEND', el, 1, 3, 2.5)]);
  const { result, sb, tb } = await transfer(RMS, t);
  assert.deepEqual(written(result).sort(), [['Bends', 'Bend fitting thickness'], ['Bends', 'Bend radius']]);
  assert.deepEqual(failed(result.proof), []);
  assert.equal(sha(result.bytes), sha(sb));
  assertRecordChanges(result, tb);
  assert.ok(result.audit.changes.every((c) => c.rule === RECORD_RULE && c.operations.length === 0));
  assert.equal(result.audit.writer, null);
  assert.equal(result.audit.recordWriter, RECORD_RULE);
  assert.match(result.proof.checks.find((c) => c.id === 'validators').text, /not used/);
});

test('S1 (v14, E-format): bend fields edited in CAESAR style go back exactly, in E-format, never touching a neighbour', async () => {
  const rec = [...readAuxRecords(S1, 'BEND').byElement.values()][0];
  const [ra, rb] = rec.valueSpans[0], [a, b] = rec.valueSpans[2];   // bend radius; bend angle 1 (-2.0202, touching in S1)
  assert.equal(S1.slice(ra, rb), '   3.810000E+02');
  const t = S1.slice(0, ra) + '   4.572000E+02' + S1.slice(rb, a) + ' 4.500000E+01' + S1.slice(b);
  assert.equal(t.length, S1.length);
  const { result, tb } = await transfer(S1, t);
  assert.deepEqual(written(result).sort(), [['Bends', 'Bend angle 1'], ['Bends', 'Bend radius']]);
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual(result.audit.changes.map((c) => [c.byteStart, c.after]).sort((x, y) => x[0] - y[0]).map(([, t]) => t),
    ['   3.810000E+02', ' -2.02020E+00']);
  assertRecordChanges(result, tb);
});

test('SOURCE 3 (v11): a reducer wall and a displacement go back to SOURCE; proof all green', async () => {
  const red = firstWith(SRC3, 'REDUCER').number, disp = firstWith(SRC3, 'DISPLMNT').number;
  const t = edited(SRC3, [recordField('REDUCERS', red, 0, 1, 7.11), recordField('DISPLMNT', disp, 1, 1, 12.5)]);
  const { result, tb } = await transfer(SRC3, t);
  assert.deepEqual(written(result).map(([f]) => f).sort(), ['Displacements', 'Reducers']);
  assert.deepEqual(failed(result.proof), []);
  assertRecordChanges(result, tb);
});

test('records stored in another order in TARGET: each field is written in the TARGET record, not at the SOURCE place', async () => {
  const bends = readAuxRecords(RMS, 'BEND').elements.filter((e) => e.pointer);
  const [a, b] = [bends[0].number, bends[2].number];
  const t = edited(RMS, [{ kind: 'AUX_POINTER_SWAP', section: 'BEND', a, b }, recordField('BEND', a, 0, 0, 999)]);
  const tRec = readAuxRecords(t, 'BEND').byElement.get(a), sRec = readAuxRecords(RMS, 'BEND').byElement.get(a);
  assert.notDeepEqual(tRec.valueSpans[0], sRec.valueSpans[0]);
  const { result, tb } = await transfer(RMS, t);
  assert.deepEqual(written(result), [['Bends', 'Bend radius']]);
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual([result.audit.changes[0].byteStart, result.audit.changes[0].byteEnd], tRec.valueSpans[0]);
  assertRecordChanges(result, tb);
});

test('engine fields and record fields in one transfer: both written, one audit, validators PASS for the engine part', async () => {
  const el = firstWith(RMS, 'BEND').number;
  const t = edited(RMS, [{ kind: 'ELEMENT_FIELD', element: 2, row: 1, field: 3, value: 88 }, recordField('BEND', el, 0, 0, 999)]);
  const { result, tb } = await transfer(RMS, t);
  assert.deepEqual(written(result).map(([f]) => f).sort(), ['Bends', 'Process']);
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual([...new Set(result.audit.changes.map((c) => c.rule === RECORD_RULE))].sort(), [false, true]);
  assert.match(result.proof.checks.find((c) => c.id === 'validators').text, /PASS/);
  assertRecordChanges(result, tb);
});

// ---- Hangers, nozzles and equipment (no public XCU file has nozzles or equipment: synthetic records, v11) ----
const els = readAuxRecords(RMS, 'BEND').elements;
const E1 = els[3], E2 = els[10];
const hanger = (node, hgrdat0 = 0) => ({ node, hgrdat: [hgrdat0, 25, 0, 0, 0, 0, 0, 9999.99, 1, 0, 0], tag: 'H' + node, guid: 'G' + node,
  free: [0, 0, 0, 0], num: 0, table: 0, short: 1, cn: 0 });
const nozzle = (node, first = 1) => ({ node, values: Array.from({ length: 19 }, (_, i) => (i === 0 ? first : i)) });
const equipment = (node, last = 5) => [[node, 1, 2, 3, 4, last], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
const withRecords = (t, { nozzles = [], hangers = [], equip = [] }) => makeSyntheticPair(t, [{ kind: 'MISCEL_SET', nozzles, hangers },
  ...equip.map(([el, rows]) => ({ kind: 'AUX_RECORD_ADD', section: 'EQUIPMNT', element: el, rows }))]).text;

const state = (result, family, property) => { const r = result.rows.find((x) => x.family === family && x.property === property); return r && [r.state, r.reason]; };

test('hanger and equipment fields go back to SOURCE (synthetic v11): integers stay integers; node, text and nozzle fields are not written', async () => {
  const S = withRecords(RMS, { nozzles: [nozzle(E1.to, 1)], hangers: [hanger(E2.to, 0)], equip: [[E1.number, equipment(E1.to, 5)]] });
  const T = withRecords(RMS, { nozzles: [nozzle(E1.to, 7)], equip: [[E1.number, equipment(E1.to, 9)]],
    hangers: [{ ...hanger(E2.to, 40), tag: 'X', short: 0, free: [Number(E1.to), 0, 2, 0], cn: Number(E1.from) }] });
  assert.equal(readMiscelRecords(T).state, 'READ');
  const { result, tb } = await transfer(S, T);
  assert.deepEqual(written(result).sort(), [['Equipment', 'Equipment row 1 field 6'], ['Hangers', 'Hanger IHGRFREE 3'], ['Hangers', 'Hanger IHGRSHORT'],
    ['Hangers', 'Hanger stiffness']]);
  // The I13 fields get whole numbers, right-aligned (review round 1, S2), never "1.00000".
  const after = new Map(result.audit.changes.map((c) => [c.field, c.after]));
  assert.match(after.get('Hanger IHGRSHORT'), /^ +1$/);
  assert.match(after.get('Hanger IHGRFREE 3'), /^ +0$/);
  // Node numbers inside the hanger (free anchor, connecting node) and the nozzle's vessel node are never written (S1).
  assert.deepEqual(state(result, 'Hangers', 'Hanger IHGRFREE 1'), ['NOT_TRANSFERRED', RECORD_NOT_WRITTEN.NODE_FIELD]);
  assert.deepEqual(state(result, 'Hangers', 'Hanger IHGRCN'), ['NOT_TRANSFERRED', RECORD_NOT_WRITTEN.NODE_FIELD]);
  assert.deepEqual(state(result, 'Hangers', 'Hanger TAG'), ['NOT_TRANSFERRED', RECORD_NOT_WRITTEN.TEXT_FIELD]);
  // Nozzles: compared, not written (their fields are not named by any CAESAR record in XCU). Equipment: written by place
  // (Rev 4.12; ciifr-property-transfer-equipment.test.mjs has its own cases).
  assert.deepEqual(state(result, 'Nozzles', 'Nozzle row 1 field 2'), ['NOT_TRANSFERRED', 'NO_WRITER_FAMILY']);
  assert.deepEqual(state(result, 'Equipment', 'Equipment row 1 field 6'), ['WRITE', null]);
  assert.deepEqual(failed(result.proof), []);
  assertRecordChanges(result, tb);
});

test('node numbers inside a hanger are compared through the map: a renumbered TARGET shows no difference, a stale number is listed, never written', async () => {
  const at = (node) => String(Number(node) + 1000);
  const S = withRecords(RMS, { nozzles: [nozzle(E1.to, Number(E1.from))], hangers: [{ ...hanger(E2.to), free: [Number(E1.from), 0, 0, 0], cn: Number(E1.from) }] });
  const moved = makeSyntheticPair(RMS, [{ kind: 'RENUMBER', from: 1, add: 1000 }]).text;
  const good = withRecords(moved, { nozzles: [nozzle(at(E1.to), Number(at(E1.from)))], hangers: [{ ...hanger(at(E2.to)), tag: 'H' + E2.to, guid: 'G' + E2.to, free: [Number(at(E1.from)), 0, 0, 0], cn: Number(at(E1.from)) }] });
  const a = await transfer(S, good);
  assert.deepEqual(a.result.rows.filter((r) => r.family === 'Hangers' || r.family === 'Nozzles').map((r) => r.property), []);
  // TARGET still names the SOURCE numbers (no such node in TARGET): "changed", and the SOURCE number is never copied over.
  const stale = withRecords(moved, { nozzles: [nozzle(at(E1.to), Number(E1.from))], hangers: [{ ...hanger(at(E2.to)), tag: 'H' + E2.to, guid: 'G' + E2.to, free: [Number(E1.from), 0, 0, 0], cn: Number(E1.from) }] });
  // Restraints left out: the synthetic RENUMBER keeps the restraint nodes, so M4a would add those restraints (not this test's point).
  const b = await transfer(S, stale, { families: ALL.filter((f) => f !== 'Restraints') });
  assert.deepEqual(b.result.rows.filter((r) => r.family === 'Hangers').map((r) => [r.property, r.state, r.reason]).sort(), [
    ['Hanger IHGRCN', 'NOT_TRANSFERRED', RECORD_NOT_WRITTEN.NODE_FIELD], ['Hanger IHGRFREE 1', 'NOT_TRANSFERRED', RECORD_NOT_WRITTEN.NODE_FIELD]]);
  assert.deepEqual(b.result.rows.filter((r) => r.family === 'Nozzles').map((r) => [r.property, r.reason]), [['Nozzle row 1 field 2', 'NO_WRITER_FAMILY']]);
  assert.equal(b.result.written, false);
});

test('a bend node field differs: listed, never written; a value with too many digits for the field: listed, nothing written', async () => {
  const el = firstWith(RMS, 'BEND');
  const node = edited(RMS, [recordField('BEND', el.number, 0, 3, Number(el.to) + 1)]);
  const a = await transfer(RMS, node);
  const row = a.result.rows.find((r) => r.family === 'Bends');
  assert.deepEqual([row.state, row.reason], ['NOT_TRANSFERRED', RECORD_NOT_WRITTEN.NODE_FIELD]);
  assert.equal(a.result.written, false);
  // SOURCE holds 123.4567 (7 significant digits); a v11 fixed TARGET field holds 6: refused, not rounded.
  const source = edited(RMS, [recordField('BEND', el.number, 0, 0, 123.4567)]);
  const b = await transfer(source, RMS);
  const r = b.result.rows.find((x) => x.family === 'Bends');
  assert.deepEqual([r.state, r.reason], ['NOT_TRANSFERRED', RECORD_NOT_WRITTEN.NOT_EXACT]);
  assert.equal(b.result.written, false);
  // The report already says so: the screen offers no tick for it (review round 1, N2).
  const { report } = await screenPlan(source, RMS);
  const shown = report.rows.find((x) => x.family === 'Bends');
  assert.deepEqual([shown.recordReason, transferTickable(shown)], [RECORD_NOT_WRITTEN.NOT_EXACT, false]);
  assert.ok(b.result.rows.every((x) => x.state !== 'WRITE'));
});

// The screen's way: the report's tickable rows are the tick list (transfer-view.js picks).
async function screenPlan(sourceText, targetText) {
  const { input } = setup(sourceText, targetText);
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const keys = transferRowKeys(report);
  const planned = planTransfer(context, report, { families: ALL, tick: keys.filter((_, i) => transferTickable(report.rows[i])) });
  return { report, planned, reason: (family, property) => planned.rows.find((r) => r.row.family === family && r.row.property === property)?.reason };
}

test('with the screen\'s tick list, a record row it never offers gets its own reason, not "unticked" (review round 1, S3)', async () => {
  const el = firstWith(RMS, 'BEND');
  const t = edited(RMS, [recordField('BEND', el.number, 0, 3, Number(el.to) + 1)]);
  const a = await screenPlan(RMS, t);
  assert.equal(a.reason('Bends', 'Bend node 1 (offset from TO)'), RECORD_NOT_WRITTEN.NODE_FIELD);
  const S = withRecords(RMS, { hangers: [hanger(E2.to), hanger(E1.from)] });
  const T = withRecords(RMS, { hangers: [{ ...hanger(E2.to), tag: 'X' }] });
  const b = await screenPlan(S, T);
  assert.equal(b.reason('Hangers', 'Hanger TAG'), RECORD_NOT_WRITTEN.TEXT_FIELD);
  // The engine's hanger count row is no field: adding or removing a record is M4.
  assert.equal(b.reason('Hangers', 'Hanger record count at node'), 'STRUCTURAL_M4');
});

test('S1 (v14): a TARGET field CAESAR wrote touching its neighbour is listed, not offered; forced anyway, the proof names the count that changed', async () => {
  const rec = [...readAuxRecords(S1, 'BEND').byElement.values()][0];
  const [a, b] = rec.valueSpans[2];                                   // bend angle 1: "-2.020200E+00", touching in S1
  assert.equal(S1.slice(a, b), '-2.020200E+00');
  const source = S1.slice(0, a) + ' 4.500000E+01' + S1.slice(b);
  const { report, planned } = await screenPlan(source, S1);
  const k = report.rows.findIndex((r) => r.family === 'Bends' && r.property === 'Bend angle 1');
  assert.deepEqual([report.rows[k].recordReason, transferTickable(report.rows[k])], [RECORD_NOT_WRITTEN.TARGET_TOUCHING, false]);
  assert.equal(planned.rows.find((r) => r.row === report.rows[k]).reason, RECORD_NOT_WRITTEN.TARGET_TOUCHING);
  assert.equal(planned.writable, false);
  // Written anyway (bypassing the plan), the engine's reader reads one more bend: the re-read fails and says which count.
  const { input, sb, tb } = setup(source, S1);
  const context = await buildCompareContext(input);
  const rep = await buildCompareReport(input, { context, createdAt: 'T' });
  const forced = planTransfer(context, rep, { families: ALL });
  const row = forced.rows.find((r) => r.row.family === 'Bends' && r.row.property === 'Bend angle 1');
  Object.assign(row, { state: 'WRITE', reason: null, record: { byteStart: a, byteEnd: b, before: '-2.020200E+00', after: ' 4.500000E+01', value: 45 } });
  const w = await writeTransfer(context, { ...forced, writable: true }, tb, { source: 'a', target: 'b' });
  const proof = await proveTransfer({ context, report: rep, planned: forced, written: w, sourceBytes: sb.slice(), targetBytes: tb.slice() });
  assert.ok(failed(proof).includes('reread'));
  assert.match(proof.checks.find((c) => c.id === 'reread').text, /record counts CHANGED: \w+ 28 -> 29/);
});

test('record families: unpicked, unticked and reversed rows follow the M3a rules', async () => {
  const el = firstWith(RMS, 'BEND').number;
  const t = edited(RMS, [recordField('BEND', el, 0, 0, 999)]);
  const unpicked = await transfer(RMS, t, { families: ALL.filter((f) => f !== 'Bends') });
  assert.equal(unpicked.result.rows.find((r) => r.family === 'Bends').state, 'NOT_PICKED');
  const key = unpicked.result.rows.find((r) => r.family === 'Bends').key;
  const unticked = await transfer(RMS, t, { families: ALL, untick: [key] });
  assert.deepEqual([unticked.result.rows.find((r) => r.family === 'Bends').reason, unticked.result.written], ['UNTICKED', false]);
});

// ---- Refusals while writing ----
test('records only: a stale TARGET is refused (the map\'s sha); a moved field, overlapping changes and an unreadable row are refused', async () => {
  const el = firstWith(RMS, 'BEND').number;
  const t = edited(RMS, [recordField('BEND', el, 0, 0, 999)]);
  const { input, tb } = setup(RMS, t);
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const planned = planTransfer(context, report, { families: ALL });
  assert.equal(planned.operations.length, 0);
  const other = tb.slice(); other[0] ^= 1;
  await assert.rejects(writeTransfer(context, planned, other), { code: 'CIIFR_M3B_STALE_TARGET_HASH' });
  const change = planned.rows.find((r) => r.state === 'WRITE').record;
  const moved = tb.slice(); moved[change.byteStart + change.before.search(/\S/)] = 0x37;
  assert.throws(() => applyRecordFields(moved, [change]), { code: 'CIIFR_M3B_TARGET_FIELD_CHANGED' });
  assert.throws(() => applyRecordFields(tb, [change, { ...change }]), { code: 'CIIFR_M3B_FIELDS_OVERLAP' });
  // A short row where a full-width negative would touch its neighbour: the reader's decoder would split it otherwise.
  const row = bytes('       0.000000     0.000000\n');
  assert.throws(() => applyRecordFields(row, [{ byteStart: 15, byteEnd: 28, before: '     0.000000', after: '-1.000000E+00', value: -1 }]),
    { code: 'CIIFR_M3B_ROW_NOT_REREADABLE' });
  assert.match(refusalText(new Error('CIIFR_M3B_ROW_NOT_REREADABLE:15')), /would not read back the same\. Nothing was written/);
});

test('proof: a record change at other bytes than planned fails "owners"; a record byte changed after writing fails the proof', async () => {
  const el = firstWith(RMS, 'BEND').number;
  const t = edited(RMS, [recordField('BEND', el, 0, 0, 999)]);
  const { input, sb, tb } = setup(RMS, t);
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const planned = planTransfer(context, report, { families: ALL });
  const w = await writeTransfer(context, planned, tb, { source: 'a', target: 'b' });
  const run = { context, report, planned, written: w, sourceBytes: sb.slice(), targetBytes: tb.slice() };
  assert.deepEqual(failed(await proveTransfer(run)), []);
  const audit = { ...w.audit, changes: w.audit.changes.map((c) => ({ ...c, byteStart: c.byteStart + 1 })) };
  assert.ok(failed(await proveTransfer({ ...run, written: { ...w, audit } })).includes('owners'));
  // records only: an engine result where the plan asked for no engine operation fails the validators line
  const unasked = await proveTransfer({ ...run, written: { ...w, applied: { validation: { status: 'PASS' } } } });
  assert.ok(failed(unasked).includes('validators'));
  assert.match(unasked.checks.find((c) => c.id === 'validators').text, /the engine wrote although no engine field was planned/);
  // The audit's text must be the planned text and the bytes (review round 1, N1); one change per record row.
  const wrongText = { ...w.audit, changes: w.audit.changes.map((c) => ({ ...c, after: c.after.replace(/\S/, '8') })) };
  assert.ok(failed(await proveTransfer({ ...run, written: { ...w, audit: wrongText } })).includes('owners'));
  const twice = { ...w.audit, changes: [...w.audit.changes, ...w.audit.changes] };
  assert.ok(failed(await proveTransfer({ ...run, written: { ...w, audit: twice } })).includes('owners'));
  const none = { ...w.audit, changes: [] };
  assert.ok(failed(await proveTransfer({ ...run, written: { ...w, audit: none } })).includes('owners'));
  const tampered = w.bytes.slice(); tampered[w.audit.changes[0].byteEnd - 2] = 0x39;
  const proof = await proveTransfer({ ...run, written: { ...w, bytes: tampered } });
  assert.ok(failed(proof).includes('sha') && failed(proof).includes('recompare'));
});

// ---- What the screen offers ----
test('the screen offers a record row only when it names its TARGET field and the SOURCE number; reasons in words', () => {
  const row = { family: 'Bends', property: 'Bend radius', outcome: 'changed', targetSpan: [10, 25], sourceNumber: 152.4 };
  assert.equal(transferTickable(row), true);
  assert.equal(transferTickable({ ...row, targetSpan: null }), false);
  assert.equal(transferTickable({ ...row, fieldKind: 'node' }), false);
  assert.equal(transferTickable({ ...row, property: 'Bend presence', outcome: 'only in SOURCE' }), false);
  assert.equal(transferTickable({ ...row, recordReason: RECORD_NOT_WRITTEN.NOT_EXACT }), false);   // review round 1, N2
  assert.equal(transferTickable({ ...row, family: 'Nozzles' }), false);
  assert.equal(transferTickable({ ...row, family: 'Equipment' }), true);    // Rev 4.12: written by place
  assert.equal(transferTickable({ ...row, family: 'Equipment', recordReason: RECORD_NOT_WRITTEN.NODE_LIKE }), false);
  assert.deepEqual([...RECORD_FAMILIES], [...RECORD_TRANSFER_FAMILIES]);
  assert.deepEqual([...RECORD_FAMILIES], ['Bends', 'Reducers', 'Flanges', 'Allowables', 'Displacements', 'Forces', 'Hangers', 'Equipment']);
  for (const code of Object.values(RECORD_NOT_WRITTEN)) assert.ok(REASON_TEXT[code], code);
  assert.equal(planRecordField({ family: 'Bends', property: 'Bend node 1 (offset from TO)', fieldKind: 'node' }, new Uint8Array(0)).reason,
    RECORD_NOT_WRITTEN.NODE_FIELD);
});
