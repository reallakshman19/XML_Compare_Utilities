// CIIFR Compare & Transfer M3a: transfer into existing TARGET fields, with the automatic proof.
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.8, §7 and §12.2 (M3). The expected rows come from the synthetic edits (each
// edit names its field and value on its own, synthetic-pair.js); the written values are checked against the SOURCE value
// of each row, and the bytes against TARGET, outside the transfer code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planTransfer, writeTransfer, proveTransfer, transferFileName, transferRowKeys, NOT_TRANSFERRED, operationVerdict,
  EXISTING_FIELD_AUTHORITY, TRANSFER_FAMILIES, TRANSFER_AUDIT_SCHEMA } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { readAuxRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { familySummary } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-view.js';
import { REASON_TEXT, reasonText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const EF05 = text('fixtures/uxml-v2-transfer/EF05-on/step10.cii');
const BM2 = text('fixtures/uxml-v2-transfer/BM2-on/step10.cii');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const S1 = text('Benchmark/S1.CII');
const DEMO = JSON.parse(readFileSync(new URL('tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/demo-pair.json', root), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const latin1 = (b) => Buffer.from(b).toString('latin1');
const ALL = [...TRANSFER_FAMILIES];
const field = (element, row, f, value) => ({ kind: 'ELEMENT_FIELD', element, row, field: f, value });
const edited = (t, edits) => makeSyntheticPair(t, edits).text;

function setup(sourceText, targetText, mapOptions = {}) {
  const sb = bytes(sourceText), tb = bytes(targetText);
  const S = readCiiForMap({ text: sourceText, name: 'S.cii', sha256: sha(sb), side: 'SOURCE' });
  const T = readCiiForMap({ text: targetText, name: 'T.cii', sha256: sha(tb), side: 'TARGET' });
  const map = mapCiiPair(S, T, {}, { createdAt: 'T', ...mapOptions });
  return { map, sb, tb, input: { map, source: { bytes: sb, name: 'model_A.cii' }, target: { bytes: tb, name: 'model_B.cii' } } };
}
async function transfer(sourceText, targetText, picks = { families: ALL }, mapOptions = {}) {
  const s = setup(sourceText, targetText, mapOptions);
  const sb0 = s.sb.slice(), tb0 = s.tb.slice();
  const result = await runTransfer(s.input, picks, { createdAt: 'T' });
  assert.ok(sha(s.sb) === sha(sb0) && sha(s.tb) === sha(tb0), 'SOURCE and TARGET bytes are unchanged after the run');
  return { ...s, result };
}
const states = (result) => result.rows.filter((r) => r.family !== 'Geometry').map((r) => [r.family, r.property, r.sourceKey, r.state, r.reason]);
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);
// Every audited change holds the SOURCE value of its row(s), and every byte outside the audited spans equals TARGET.
function assertWrittenFromSource(result, tb) {
  const byKey = new Map(result.rows.map((r) => [r.key, r]));
  for (const c of result.audit.changes) {
    assert.ok(c.rows.length >= 1, 'each change names its report row');
    const row = byKey.get(c.rows[0]);
    assert.equal(row.state, 'WRITE');
    const after = String(c.after).trim();
    if (Number.isFinite(Number(after)) && Number.isFinite(Number(row.sourceValue))) assert.equal(Number(after), Number(row.sourceValue), c.field);
    assert.equal(latin1(result.bytes.subarray(c.byteStart, c.byteEnd)), c.after, 'the new bytes are the audited after-text');
    assert.equal(latin1(tb.subarray(c.byteStart, c.byteEnd)), c.before, 'the audited before-text is TARGET\'s');
  }
  for (let i = 0; i < tb.length; i += 1) {
    if (result.bytes[i] !== tb[i]) assert.ok(result.audit.changes.some((c) => i >= c.byteStart && i < c.byteEnd), 'byte ' + i + ' is audited');
  }
}

// ---- The demo pair (note 9): every writable row written, everything else listed, the proof shown ----
test('demo pair: the 6 writable rows are written from SOURCE, the 9 geometry rows listed; proof all green', async () => {
  const { result, tb } = await transfer(EF05, edited(EF05, DEMO.edits));
  assert.equal(result.written, true);
  assert.deepEqual(states(result), [
    ['Process', 'T1', '10->30', 'WRITE', null], ['Process', 'T1', '30->39', 'WRITE', null], ['Process', 'T1', '39->40', 'WRITE', null],
    ['Process', 'P1', '50->70', 'WRITE', null], ['Restraints', 'Restraint stiffness values', 'node 50', 'WRITE', null],
    ['Rigids', 'Rigid weight', '30->39 rigid', 'WRITE', null]]);
  const geometry = result.rows.filter((r) => r.family === 'Geometry');
  assert.equal(geometry.length, 9);
  assert.ok(geometry.every((r) => r.state === 'NOT_TRANSFERRED' && r.reason === NOT_TRANSFERRED.GEOMETRY_NEVER_WRITTEN));
  assert.deepEqual(result.proof.checks.map((c) => [c.id, c.ok]), [['custody', true], ['sha', true], ['reread', true], ['pairs', true],
    ['recompare', true], ['bytes', true], ['validators', true]]);
  assert.equal(result.proof.ok, true);
  assert.equal(result.fileName, 'model_B_from_model_A.cii');
  assert.equal(result.audit.schema, TRANSFER_AUDIT_SCHEMA);
  assert.equal(result.audit.changes.length, 6);
  assert.equal(result.audit.target.sha256, sha(tb));
  assert.equal(result.audit.output.sha256, sha(result.bytes));
  assertWrittenFromSource(result, tb);
  // The browser run of the same pair downloaded these bytes (local check, 6 Dec): the page and node give one file.
  assert.equal(sha(result.bytes), '46949f9d134e4b191b6039c699c2997de7b5e1a2461fcbc14b2c55c4b5b01d99');
});

test('nothing picked, or nothing writable: no file, every difference listed, the engine says why', async () => {
  const { result } = await transfer(EF05, edited(EF05, DEMO.edits), { families: [] });
  assert.equal(result.written, false);
  assert.equal(result.bytes, undefined);
  assert.ok(result.rows.filter((r) => r.family !== 'Geometry').every((r) => r.state === 'NOT_PICKED'));
  assert.ok(result.blockers.includes('TRANSFER_SCOPE_NO_APPLY_OPERATIONS'));
});

// ---- §12.2 M3: the proof on every fixture ----
for (const [name, base, edits] of [
  ['BM2', BM2, [field(3, 1, 3, 99), field(4, 2, 0, 12), field(5, 1, 0, 7.5)]],
  ['RMS-BLOW-1', RMS, [field(2, 1, 3, 88), field(2, 1, 4, 77)]],
  ['S1 (v14)', S1, [field(2, 1, 3, 151), field(2, 3, 1, 12.5)]],
]) {
  test(name + ': the edited fields are written back from SOURCE and the proof passes', async () => {
    const { result, tb } = await transfer(base, edited(base, edits));
    assert.equal(result.written, true);
    assert.equal(result.rows.filter((r) => r.state === 'WRITE').length, edits.length);
    assert.deepEqual(failed(result.proof), []);
    assertWrittenFromSource(result, tb);
  });
}

// ---- §7.1: families and unticks ----
test('only the picked families are written; the others are "not picked" and keep their TARGET bytes', async () => {
  const { result, tb } = await transfer(EF05, edited(EF05, DEMO.edits), { families: ['Process'] });
  assert.deepEqual(result.rows.filter((r) => r.state === 'WRITE').map((r) => r.family), ['Process', 'Process', 'Process', 'Process']);
  assert.deepEqual(result.rows.filter((r) => r.state === 'NOT_PICKED').map((r) => r.family), ['Restraints', 'Rigids']);
  assert.deepEqual(failed(result.proof), []);
  assertWrittenFromSource(result, tb);
});

test('an unticked row is listed "unticked" and its TARGET bytes stay; the others are written', async () => {
  const t = edited(RMS, [field(2, 1, 3, 88), field(3, 1, 3, 66)]);
  const dry = await transfer(RMS, t, { families: [] });
  const untick = dry.result.rows.filter((r) => r.property === 'T1' && r.state === 'NOT_PICKED').map((r) => r.key).slice(1);
  assert.equal(untick.length, 1);
  const { result, tb } = await transfer(RMS, t, { families: ALL, untick });
  assert.deepEqual(result.rows.map((r) => r.state), ['WRITE', 'NOT_TRANSFERRED']);
  assert.equal(result.rows[1].reason, NOT_TRANSFERRED.UNTICKED);
  assert.equal(result.audit.changes.length, 1);
  assert.deepEqual(failed(result.proof), []);
  assertWrittenFromSource(result, tb);
});

test('a restraint is written whole: unticking one of its rows holds the others of that node', async () => {
  const t = edited(EF05, [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 0, field: 2, value: 1000000 },
    { kind: 'SECTION_FIELD', section: 'RESTRANT', row: 0, field: 3, value: 2 }]);
  const dry = await transfer(EF05, t, { families: [] });
  const rows = dry.result.rows.filter((r) => r.family === 'Restraints');
  assert.deepEqual(rows.map((r) => r.property), ['Restraint gap values', 'Restraint stiffness values']);
  const { result } = await transfer(EF05, t, { families: ALL, untick: [rows[0].key] });
  assert.equal(result.written, false);
  assert.deepEqual(result.rows.filter((r) => r.family === 'Restraints').map((r) => r.reason),
    [NOT_TRANSFERRED.UNTICKED, NOT_TRANSFERRED.RESTRAINT_GROUP_UNTICKED]);
});

// ---- §7.2: held rows are listed, never written ----
test('an element stored reversed needs its own tick; with it, the value is written and proved', async () => {
  const t = edited(EF05, [{ kind: 'REVERSE_ELEMENT', element: 5 }, field(5, 1, 3, 133)]);
  const first = await transfer(EF05, t);
  const reversed = first.result.rows.filter((r) => /^reversed/.test(r.mapStatus || ''));
  assert.deepEqual(reversed.map((r) => [r.property, r.state, r.reason]), [['T1', 'NOT_TRANSFERRED', NOT_TRANSFERRED.OWNER_REVERSED_NOT_TICKED]]);
  assert.equal(first.result.written, false);
  const { result, tb } = await transfer(EF05, t, { families: ALL, tickReversed: reversed.map((r) => r.key) });
  assert.equal(result.rows.find((r) => r.key === reversed[0].key).state, 'WRITE');
  assert.deepEqual(failed(result.proof), []);
  assertWrittenFromSource(result, tb);
});

test('an unticked node pair: its element is "not compared" and listed as not mapped, never written', async () => {
  const t = edited(RMS, [field(2, 1, 3, 88), field(6, 1, 3, 66)]);
  const probe = setup(RMS, t);
  const sixth = probe.map.elements[5];
  const node = sixth.source.split('->')[1];
  const { result, tb } = await transfer(RMS, t, { families: ALL }, { unticks: [node] });
  const written = result.rows.filter((r) => r.state === 'WRITE');
  assert.equal(written.length, 1);
  assert.ok(result.rows.some((r) => r.family === 'Not compared' && r.reason === NOT_TRANSFERRED.NOT_MAPPED));
  assert.ok(!result.audit.changes.some((c) => c.rows.some((k) => k.includes(sixth.source))));
  assertWrittenFromSource(result, tb);
});

test('an engine refusal keeps the engine code (OD on a pipe with a reducer); the other rows are still written and proved', async () => {
  const od = await transfer(EF05, edited(EF05, [field(14, 0, 5, 999), field(1, 1, 3, 150)]));
  const odRow = od.result.rows.find((r) => r.property === 'OD');
  assert.equal(odRow.state, 'NOT_TRANSFERRED');
  assert.match(odRow.reason, /OD_WRITER_1B_PLAIN_PIPE_REQUIRED/);
  assert.deepEqual(failed(od.result.proof), []);
});

test('node names: refused over a TARGET name unless "overwrite" is ticked; then written and proved', async () => {
  const lines = EF05.split('\n');
  for (const n of [9314, 9315]) lines[n] = lines[n].replace('PS-14147.8', 'PS-99999.8');
  const t = lines.join('\n');
  const plain = await transfer(EF05, t);
  assert.deepEqual(states(plain.result), [['Node names', 'Node name / to-name', 'node 140', 'NOT_TRANSFERRED', 'TARGET_NODENAME_NONBLANK']]);
  const { result, tb } = await transfer(EF05, t, { families: ALL, allowNodeNameOverwrite: true });
  assert.deepEqual(states(result), [['Node names', 'Node name / to-name', 'node 140', 'WRITE', null]]);
  assert.deepEqual(failed(result.proof), []);
  assertWrittenFromSource(result, tb);
});

test('SIF values: written only with the same-piping-code attestation; the raw payload row stays listed', async () => {
  const setSif = (value) => { const l = EF05.split('\n'); l[14948] = l[14948].slice(0, 28) + value.padStart(13) + l[14948].slice(41); return l.join('\n'); };
  const s = setSif('2.000000'), t = setSif('1.500000');
  const plain = await transfer(s, t);
  assert.equal(plain.result.written, false);
  assert.match(plain.result.rows.find((r) => /In-Plane/.test(r.property)).reason, /SIF_TEE_PIPING_CODE_CONTEXT_ATTESTATION_REQUIRED/);
  const attest = { authority: 'ENGINEER_ATTESTED_SAME_ACTIVE_PIPING_CODE', sourceCode: 'B31.3', targetCode: 'b31.3 ' };
  const { result, tb } = await transfer(s, t, { families: ALL, sifEngineeringContext: attest });
  assert.deepEqual(states(result).map((r) => r[3]), ['NOT_TRANSFERRED', 'WRITE']);
  assert.equal(states(result)[0][4], 'SIF_TEE_FIELD_SEMANTICS_UNQUALIFIED');
  assert.deepEqual(failed(result.proof), []);
  assertWrittenFromSource(result, tb);
});

// ---- §7.3 custody ----
test('a stale TARGET is refused by the writer and nothing is written', async () => {
  const t = edited(RMS, [field(2, 1, 3, 88)]);
  const { input } = setup(RMS, t);
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const planned = planTransfer(context, report, { families: ALL });
  const other = bytes(edited(t, [field(9, 1, 3, 55)]));
  await assert.rejects(writeTransfer(context, planned, other), /STALE_TARGET_HASH/);
});

test('a report of another map is refused by the planner', async () => {
  const a = setup(RMS, edited(RMS, [field(2, 1, 3, 88)])), b = setup(RMS, edited(RMS, [field(2, 1, 3, 87)]));
  const context = await buildCompareContext(a.input);
  const report = await buildCompareReport(b.input, { createdAt: 'T' });
  assert.throws(() => planTransfer(context, report, { families: ALL }), { code: 'CIIFR_TRANSFER_REPORT_MISMATCH' });
});

// ---- §7.4: the proof fails a file it should fail ----
async function writtenPair() {
  const t = edited(RMS, [field(2, 1, 3, 88), field(2, 1, 4, 77)]);
  const { input, sb, tb } = setup(RMS, t);
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const planned = planTransfer(context, report, { families: ALL });
  const written = await writeTransfer(context, planned, tb, { source: 'a.cii', target: 'b.cii' });
  // An element of RMS-BLOW-1 that points to a BEND record (for the record-removed proof).
  const bend = readAuxRecords(latin1(tb), 'BEND').elements.find((e) => e.pointer).number;
  return { context, report, planned, written, sourceBytes: sb.slice(), targetBytes: tb.slice(), bend };
}
test('proof: a byte changed outside the audited spans fails the sha, byte and re-compare checks', async () => {
  const run = await writtenPair();
  assert.deepEqual(failed(await proveTransfer(run)), []);
  const tampered = bytes(edited(latin1(run.written.bytes), [field(9, 1, 3, 55)]));
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: tampered } });
  assert.equal(proof.ok, false);
  assert.deepEqual(failed(proof), ['sha', 'recompare', 'bytes']);
  assert.equal(proof.newlyDifferent.length, 1);
});
test('proof: a written value put back to TARGET\'s fails the re-compare (the row is not "same")', async () => {
  const run = await writtenPair();
  const back = bytes(edited(latin1(run.written.bytes), [field(2, 1, 3, 88)]));
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: back } });
  assert.ok(failed(proof).includes('recompare'));
  assert.deepEqual(proof.notSame.map((k) => k.split('|').slice(0, 2).join('|')), ['Process|T1']);
});
test('proof: a changed SOURCE or TARGET array fails custody; a failed writer validation fails the proof', async () => {
  const run = await writtenPair();
  const sourceBytes = run.sourceBytes.slice(); sourceBytes[0] ^= 1;
  assert.ok(failed(await proveTransfer({ ...run, sourceBytes })).includes('custody'));
  const applied = { ...run.written.applied, validation: { status: 'FAIL' } };
  assert.ok(failed(await proveTransfer({ ...run, written: { ...run.written, applied } })).includes('validators'));
});
test('proof: a new TARGET the intake refuses is a failed proof, not a thrown error', async () => {
  const run = await writtenPair();
  const broken = bytes(latin1(run.written.bytes).replace('#$ ELEMENTS', '#$ ELEMENTX'));
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: broken } });
  assert.equal(proof.ok, false);
  assert.ok(failed(proof).includes('reread'));
});

test('proof: a node moved 500 mm in the new file breaks the node pairs (and the re-compare)', async () => {
  const run = await writtenPair();
  const node = run.context.map.elements[20].source.split('->')[1];
  const moved = bytes(makeSyntheticPair(latin1(run.written.bytes), [{ kind: 'NODE_MOVE', node, by: [500, 0, 0] }]).text);
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: moved } });
  assert.ok(failed(proof).includes('pairs'), failed(proof).join());
});
test('proof: a record removed from the new file changes the intake counts', async () => {
  const run = await writtenPair();
  const fewer = bytes(makeSyntheticPair(latin1(run.written.bytes), [{ kind: 'AUX_RECORD_DELETE', section: 'BEND', element: run.bend }]).text);
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: fewer } });
  assert.ok(failed(proof).includes('reread'), failed(proof).join());
});

// ---- Rules and words ----
test('only existing-field writer authorities are applied (Writers 1A, 1B, 1C); Writer 2 and gates are not', () => {
  for (const ok of ['CII_WRITER_1A_CARDINALITY_PRESERVING_ELEMENT_FIELD', 'CII_WRITER_1B_CARDINALITY_PRESERVING_ELEMENT_FIELD',
    'CII_WRITER_1A_CARDINALITY_PRESERVING_RESTRAINT_SLOT', 'CII_WRITER_1A_CARDINALITY_PRESERVING_RIGID_RECORD', 'CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT',
    'CII_WRITER_1B_CONDITIONAL_OD_FIXED_FIELD', 'CII_WRITER_1C_NODENAME_EXISTING_ROW_FIELD', 'CII_WRITER_1C_SIF_IN_PLANE_EXISTING_BLOCK',
    'CII_WRITER_1C_SIF_OUT_PLANE_EXISTING_BLOCK']) assert.ok(EXISTING_FIELD_AUTHORITY.test(ok), ok);
  for (const no of ['CII_WRITER_2_NODENAME_ROW', 'CII_WRITER_2_RESTRAINT_ONE_TARGET0_COMPOSITE', 'CII_TRANSFER_PREVIEW_POLICY',
    'CII_WRITER_1B_OD_CONDITIONAL_GATE', 'CII_WRITER_1A_EQUAL_CARDINALITY_ONLY', 'CII_WRITER_1C_BYTE_LENGTH_CHANGED', '']) assert.ok(!EXISTING_FIELD_AUTHORITY.test(no), no);
});
test('operation verdict: only a ready COPY under an existing-field authority is applied', () => {
  const op = (o) => ({ operationId: 'x', status: 'PREVIEW_READY', action: 'COPY', policyAuthority: 'CII_WRITER_1B_CARDINALITY_PRESERVING_ELEMENT_FIELD', blockers: [], ...o });
  assert.equal(operationVerdict(op({})), null);
  assert.equal(operationVerdict(op({ status: 'BLOCKED', blockers: ['A', 'B'] })), 'A, B');
  assert.equal(operationVerdict(op({ status: 'PROTECTED', blockers: [] })), 'PROTECTED');
  assert.equal(operationVerdict(op({ action: 'CREATE' })), NOT_TRANSFERRED.STRUCTURAL_M4);
  assert.equal(operationVerdict(op({ action: 'DELETE', policyAuthority: 'CII_WRITER_1A_CARDINALITY_PRESERVING_RESTRAINT_SLOT' })), NOT_TRANSFERRED.STRUCTURAL_M4);
  assert.equal(operationVerdict(op({ policyAuthority: 'CII_WRITER_2_NODENAME_ROW' })), NOT_TRANSFERRED.STRUCTURAL_M4);
  assert.equal(operationVerdict(op({ policyAuthority: undefined })), NOT_TRANSFERRED.STRUCTURAL_M4);
});
test('file name, row keys and the plain words of every reason', () => {
  assert.equal(transferFileName('EF05 revA.CII', 'EF05_revB.cii'), 'EF05_revB_from_EF05 revA.cii');
  const keys = transferRowKeys({ rows: [{ family: 'F', property: 'p', sourceKey: 'a', targetKey: 'a' }, { family: 'F', property: 'p', sourceKey: 'a', targetKey: 'a' }] });
  assert.deepEqual(keys, ['F|p|a|a|', 'F|p|a|a|#1']);
  for (const code of Object.values(NOT_TRANSFERRED)) assert.ok(REASON_TEXT[code], code);
  assert.equal(reasonText('UNTICKED, SOME_ENGINE_CODE'), 'unticked; SOME_ENGINE_CODE');
});
test('N4: a family compared in part shows its count and the part not compared; one not compared at all says so', () => {
  const counts = (o) => ({ compared: 0, same: 0, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0, ...o });
  const rep = { counts: { Bends: counts({ compared: 12, changed: 1, notCompared: 'NOT MEASURED: expansion joints' }),
    Hangers: counts({ notCompared: 'BLOCKED: x' }), Process: counts({ compared: 4, changed: 2 }) } };
  assert.equal(familySummary(rep), 'Bends 1 (part not compared: NOT MEASURED) · Hangers not compared (BLOCKED) · Process 2');
});
