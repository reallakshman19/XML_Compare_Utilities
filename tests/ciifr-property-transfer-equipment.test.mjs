// CIIFR Compare & Transfer, equipment write (concept note Rev 4.12, §7.2, §13.9; plan D:/t/noz-measure/NOZ-EQ-PLAN.md §3):
// equipment values go into the record TARGET already has at the mapped node, by place; the node, the pointer and the CONTROL
// count are never written; a record holding a node-like value on either side is not written at all. Synthetic v11 records on
// RMS-BLOW-1 (the map cannot read 1001-P, ciifr-fixture-1001p.test.mjs), with values shaped like 1001-P's own records; the
// expected rows come from the record layout (6 rows of 6, 6, 5, 6, 6, 5 values), not from the labels the code prints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { RECORD_RULE, RECORD_NOT_WRITTEN } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/record-writer.js';
import { readAuxRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { transferTickable } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { nodeLikeEquipmentNodes, EQUIPMENT_NODE_LIKE } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/equipment-rule.js';
import { REASON_TEXT } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const P1001 = text('fixtures/ciifr-property-transfer/1001-P.cii');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);

const els = readAuxRecords(RMS, 'BEND').elements;
const E1 = els[3], E2 = els[10];
const RMS_NODES = new Set(els.flatMap((e) => [String(e.from), String(e.to)]));
const SHAPE = [6, 6, 5, 6, 6, 5];
/** Value n (1-based, as in the record; value 1 is the node) -> "Equipment row r field f". */
function place(n) {
  let k = n - 1;
  for (let r = 0; r < SHAPE.length; r += 1) { if (k < SHAPE[r]) return 'Equipment row ' + (r + 1) + ' field ' + (k + 1); k -= SHAPE[r]; }
  throw new Error('no value ' + n);
}
/** A record's rows from its node, six limits (values 2-7) and five flags (values 8-12); values 13-34 are 0. */
function record(node, limits, flags) {
  const flat = [Number(node), ...limits, ...flags, ...Array(22).fill(0)];
  assert.equal(flat.length, 34);
  const rows = []; let at = 0;
  for (const n of SHAPE) { rows.push(flat.slice(at, at + n)); at += n; }
  return rows;
}
const LIMITS_A = [10699.4, 10699.4, 7999.59, 6400, 4300, 5600], FLAGS_A = [0, 0, 1, 0, 1];   // 1001-P record 1
const LIMITS_B = [4892.8, 3780.8, 3113.6, 2575.94, 3524.98, 1762.49], FLAGS_B = [1, 0, 0, 0, 0];  // 1001-P record 2
const withEquipment = (t, list) => makeSyntheticPair(t, list.map(([el, rows]) => ({ kind: 'AUX_RECORD_ADD', section: 'EQUIPMNT', element: el, rows }))).text;

function setup(sourceText, targetText) {
  const sb = bytes(sourceText), tb = bytes(targetText);
  const S = readCiiForMap({ text: sourceText, name: 'S.cii', sha256: sha(sb), side: 'SOURCE' });
  const T = readCiiForMap({ text: targetText, name: 'T.cii', sha256: sha(tb), side: 'TARGET' });
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  return { sb, tb, input: { map, source: { bytes: sb, name: 'a.cii' }, target: { bytes: tb, name: 'b.cii' } } };
}
async function transfer(sourceText, targetText, families = ['Equipment']) {
  const s = setup(sourceText, targetText);
  const result = await runTransfer(s.input, { families }, { createdAt: 'T' });
  return { ...s, result };
}
const recordValues = (t) => [...readAuxRecords(t, 'EQUIPMNT').byElement.values()].map((r) => r.values.slice(0, 34));
const readBack = (result) => recordValues(Buffer.from(result.bytes).toString('latin1'));
const equipmentRows = (result) => result.rows.filter((r) => r.family === 'Equipment').map((r) => [r.property, r.state, r.reason]);

test('equipment: the changed values of TARGET\'s record go back to SOURCE by place; the record reads back as SOURCE\'s; proof green', async () => {
  const S = withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_A, FLAGS_A)]]);
  const T = withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_B, FLAGS_B)]]);
  const { result, tb } = await transfer(S, T);
  // Values 2-7 all differ; of the flags, values 8, 10 and 12 differ (A 0,1,1 against B 1,0,0).
  const expected = [2, 3, 4, 5, 6, 7, 8, 10, 12].map((n) => [place(n), 'WRITE', null]);
  assert.deepEqual(equipmentRows(result).filter((r) => r[1] === 'WRITE').sort(), expected.sort());
  assert.equal(result.written, true);
  assert.deepEqual(readBack(result), recordValues(S), 'the written record holds SOURCE\'s values');
  assert.deepEqual(failed(result.proof), []);
  // Values print in CAESAR's 6-significant style ("10699.4", "1.00000", as 1001-P stores them), the width of TARGET's field.
  const after = new Map(result.audit.changes.map((c) => [c.field, c.after]));
  assert.deepEqual([after.get(place(2)), after.get(place(7)), after.get(place(10))], ['      10699.4', '        5600.00', '      1.00000']);
  // Only record fields changed (record-writer.js), none of them the node field (value 1), and every other byte is TARGET's.
  const tRec = readAuxRecords(T, 'EQUIPMNT').byElement.get(E1.number);
  const nodeSpan = tRec.valueSpans[0];
  assert.equal(result.audit.changes.length, 9);
  for (const c of result.audit.changes) {
    assert.equal(c.rule, RECORD_RULE);
    assert.ok(c.byteEnd <= nodeSpan[0] || c.byteStart >= nodeSpan[1], 'the node field is never written');
  }
  const spans = result.audit.changes.map((c) => [c.byteStart, c.byteEnd]);
  for (let i = 0; i < tb.length; i += 1) if (!spans.some(([a, b]) => i >= a && i < b)) assert.equal(result.bytes[i], tb[i], 'byte ' + i);
});

test('equipment: a whole number in a record that is not a node of its file (8000, as 1001-P stores) is written like any value', async () => {
  assert.equal(RMS_NODES.has('8000'), false);
  const S = withEquipment(RMS, [[E1.number, record(E1.to, [0, 8000, 0, 0, 0, 0], [1, 0, 0, 0, 0])]]);
  const T = withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_B, FLAGS_B)]]);
  const { result } = await transfer(S, T);
  assert.equal(result.written, true);
  assert.deepEqual(readBack(result), recordValues(S));
  assert.deepEqual(failed(result.proof), []);
});

test('equipment fails closed: a record holding a node number of its file (SOURCE or TARGET side) has none of its fields written', async () => {
  const nodeA = Number(E2.to), nodeB = Number(E2.from);
  assert.ok(RMS_NODES.has(String(nodeA)) && RMS_NODES.has(String(nodeB)) && nodeA > 1 && nodeB > 1);
  for (const [name, S, T] of [
    ['SOURCE', withEquipment(RMS, [[E1.number, record(E1.to, [LIMITS_A[0], nodeA, ...LIMITS_A.slice(2)], FLAGS_A)]]),
      withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_B, FLAGS_B)]])],
    ['TARGET', withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_A, FLAGS_A)]]),
      withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_B, [FLAGS_B[0], 0, 0, nodeB, 0])]])],
  ]) {
    const { result, input } = await transfer(S, T);
    const rows = equipmentRows(result).filter((r) => r[0] !== 'Equipment presence');
    assert.ok(rows.length >= 6, name);
    for (const r of rows) assert.deepEqual(r.slice(1), ['NOT_TRANSFERRED', EQUIPMENT_NODE_LIKE], name + ' ' + r[0]);
    assert.equal(result.written, false, name);
    // The screen offers no tick for them, and says why in words.
    const report = await buildCompareReport(input, { createdAt: 'T' });
    const eq = report.rows.filter((r) => r.family === 'Equipment' && r.outcome === 'changed');
    assert.ok(eq.length && eq.every((r) => r.recordReason === RECORD_NOT_WRITTEN.NODE_LIKE && !transferTickable(r)), name);
  }
  assert.ok(REASON_TEXT[EQUIPMENT_NODE_LIKE]);
});

test('equipment: a record only SOURCE has is not added, one only TARGET has is not removed; unpicked rows are not written', async () => {
  const S = withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_A, FLAGS_A)]]);
  const a = await transfer(S, RMS);
  assert.deepEqual(equipmentRows(a.result), [['Equipment presence', 'NOT_TRANSFERRED', 'STRUCTURAL_M4']]);
  assert.equal(a.result.written, false);
  const b = await transfer(RMS, S);
  assert.deepEqual(equipmentRows(b.result).map((r) => r.slice(1)), [['NOT_TRANSFERRED', 'ONLY_IN_TARGET_M4']]);
  const T = withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_B, FLAGS_B)]]);
  const c = await transfer(S, T, ['Process']);
  assert.ok(equipmentRows(c.result).every((r) => r[1] === 'NOT_PICKED'));
  assert.equal(c.result.written, false);
});

test('equipment rule on the real CAESAR records: 1001-P\'s 4 records hold no node-like value; one value set to a node is caught', () => {
  const read = readAuxRecords(P1001, 'EQUIPMNT');
  const nodes = new Set(read.elements.flatMap((e) => [String(e.from), String(e.to)]));
  assert.equal(read.recordCount, 4);
  assert.deepEqual([...nodeLikeEquipmentNodes(read, nodes)], []);
  // Record 1 (node 10), value 3 "10699.4" -> node 20 of the same file, same width (13 characters).
  const line = '    10.0000      10699.4      10699.4      7999.59      6400.00      4300.00    ';
  assert.equal(P1001.split(line).length, 2);
  const broken = P1001.replace(line, '    10.0000      10699.4      20.0000      7999.59      6400.00      4300.00    ');
  assert.ok(nodes.has('20'));
  assert.deepEqual([...nodeLikeEquipmentNodes(readAuxRecords(broken, 'EQUIPMNT'), nodes)], ['10']);
  // 0 and 1 (the flags) are never node-like, even where a file has a node 1.
  assert.deepEqual([...nodeLikeEquipmentNodes(read, new Set([...nodes, '1']))], []);
});

test('equipment (review round 1, N1): a SOURCE value that is a TARGET node, though not a SOURCE node, is not copied', async () => {
  // TARGET renumbered by +5000: SOURCE's value 3 is then a TARGET node only. Written, it would make a file the rule refuses.
  const moved = makeSyntheticPair(RMS, [{ kind: 'RENUMBER', from: 1, add: 5000 }]).text;
  const tNodeOnly = Number(E2.to) + 5000;
  assert.equal(RMS_NODES.has(String(tNodeOnly)), false);
  const S = withEquipment(RMS, [[E1.number, record(E1.to, [LIMITS_A[0], tNodeOnly, ...LIMITS_A.slice(2)], FLAGS_A)]]);
  const T = withEquipment(moved, [[E1.number, record(Number(E1.to) + 5000, LIMITS_B, FLAGS_B)]]);
  const { result } = await transfer(S, T);
  const rows = equipmentRows(result).filter((r) => r[0] !== 'Equipment presence');
  assert.ok(rows.length >= 6);
  for (const r of rows) assert.deepEqual(r.slice(1), ['NOT_TRANSFERRED', EQUIPMENT_NODE_LIKE], r[0]);
  assert.equal(result.written, false);
  // The same SOURCE into an un-renumbered TARGET: the value is no node of either file, so it is written.
  const plain = await transfer(S, withEquipment(RMS, [[E1.number, record(E1.to, LIMITS_B, FLAGS_B)]]));
  assert.equal(plain.result.written, true);
  assert.deepEqual(failed(plain.result.proof), []);
});

test('equipment (review round 1, N2): a 1 is exempt only at values 8-12, where the flags were measured', () => {
  const read = readAuxRecords(P1001, 'EQUIPMNT');
  const nodes = new Set([...read.elements.flatMap((e) => [String(e.from), String(e.to)]), '1']);
  assert.deepEqual([...nodeLikeEquipmentNodes(read, nodes)], [], 'the flags (1 at values 8-12) are not nodes');
  // Record 1 (node 10), value 2 "10699.4" -> 1 (width kept): with a node 1 in the file, the record is refused; without, not.
  const line = '    10.0000      10699.4      10699.4      7999.59      6400.00      4300.00    ';
  const one = P1001.replace(line, '    10.0000      1.00000      10699.4      7999.59      6400.00      4300.00    ');
  assert.deepEqual([...nodeLikeEquipmentNodes(readAuxRecords(one, 'EQUIPMNT'), nodes)], ['10']);
  nodes.delete('1');
  assert.deepEqual([...nodeLikeEquipmentNodes(readAuxRecords(one, 'EQUIPMNT'), nodes)], []);
});
