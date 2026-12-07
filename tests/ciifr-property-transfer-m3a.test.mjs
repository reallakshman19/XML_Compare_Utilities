// CIIFR Compare & Transfer M3a: transfer into existing TARGET fields, with the automatic proof.
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.8, §7 and §12.2 (M3). The expected rows come from the synthetic edits (each
// edit names its field and value on its own, synthetic-pair.js); the written values are checked against the SOURCE value
// of each row, and the bytes against TARGET, outside the transfer code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair, loadNodeMap } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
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
    ['recompare', true], ['bytes', true], ['owners', true], ['validators', true]]);
  assert.equal(result.proof.ok, true);
  assert.equal(result.fileName, 'model_B_from_model_A.cii');
  assert.equal(result.audit.schema, TRANSFER_AUDIT_SCHEMA);
  assert.equal(result.audit.changes.length, 6);
  assert.equal(result.audit.target.sha256, sha(tb));
  assert.equal(result.audit.output.sha256, sha(result.bytes));
  assertWrittenFromSource(result, tb);
  // The browser run of the same pair downloaded these bytes (local check, 6 Dec): the page and node give one file.
  assert.equal(sha(result.bytes), '46949f9d134e4b191b6039c699c2997de7b5e1a2461fcbc14b2c55c4b5b01d99');
  // Review round 1: the audit names each change's writer rule and the user's choices (N5); the map offered is bound to the
  // NEW TARGET and loads with it (N10).
  assert.deepEqual([...new Set(result.audit.changes.map((c) => c.rule))].sort(), ['CII_WRITER_1A_CARDINALITY_PRESERVING_ELEMENT_FIELD',
    'CII_WRITER_1A_CARDINALITY_PRESERVING_RESTRAINT_SLOT', 'CII_WRITER_1A_CARDINALITY_PRESERVING_RIGID_RECORD']);
  assert.deepEqual(result.audit.choices, { families: ALL, ticked: 6, untick: [], tickList: null, tickReversed: [], allowNodeNameOverwrite: false, sifEngineeringContext: null,
    removeTargetOnly: false, restraintsAdded: 0, restraintsRemoved: 0 });
  const newMap = JSON.parse(result.newMapJson);
  assert.equal(newMap.target.sha256, sha(result.bytes));
  const S = readCiiForMap({ text: EF05, name: 'S.cii', sha256: sha(bytes(EF05)), side: 'SOURCE' });
  const T2 = readCiiForMap({ text: latin1(result.bytes), name: result.fileName, sha256: sha(result.bytes), side: 'TARGET' });
  assert.equal(loadNodeMap(result.newMapJson, S, T2).changed.length, 0);
});

test('a tick list (what the screen sends): only the listed rows are written, any other is "unticked"', async () => {
  const t = edited(RMS, [field(2, 1, 3, 88), field(3, 1, 3, 66), field(4, 1, 3, 55)]);
  const dry = await transfer(RMS, t, { families: [] });
  const keys = dry.result.rows.map((r) => r.key);
  assert.equal(keys.length, 3);
  const { result, tb } = await transfer(RMS, t, { families: ALL, tick: [keys[1]] });
  assert.deepEqual(result.rows.map((r) => [r.state, r.reason]), [['NOT_TRANSFERRED', 'UNTICKED'], ['WRITE', null], ['NOT_TRANSFERRED', 'UNTICKED']]);
  assert.equal(result.audit.choices.tickList, 1);
  assert.deepEqual(failed(result.proof), []);
  assertWrittenFromSource(result, tb);
  const none = await transfer(RMS, t, { families: ALL, tick: [] });
  assert.equal(none.result.written, false);
  assert.deepEqual(none.result.rows.map((r) => r.reason), ['UNTICKED', 'UNTICKED', 'UNTICKED']);
});

test('nothing picked, or nothing writable: no file, every difference listed, the engine says why', async () => {
  const { result } = await transfer(EF05, edited(EF05, DEMO.edits), { families: [] });
  assert.equal(result.written, false);
  assert.equal(result.bytes, undefined);
  assert.ok(result.rows.filter((r) => r.family !== 'Geometry').every((r) => r.state === 'NOT_PICKED'));
  assert.ok(result.blockers.includes('TRANSFER_SCOPE_NO_APPLY_OPERATIONS'));
  assert.ok(result.rows.every((r) => r.state !== 'WRITE')); // review round 1, N7: no row says WRITE when nothing is written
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

test('a report of another map is refused by the planner (other files, or the same files under another map)', async () => {
  const t = edited(RMS, [field(2, 1, 3, 88)]);
  const a = setup(RMS, t), b = setup(RMS, edited(RMS, [field(2, 1, 3, 87)]));
  const context = await buildCompareContext(a.input);
  const report = await buildCompareReport(b.input, { createdAt: 'T' });
  assert.throws(() => planTransfer(context, report, { families: ALL }), { code: 'CIIFR_TRANSFER_REPORT_MISMATCH' });
  const node = a.map.elements[5].source.split('->')[1];
  const c = setup(RMS, t, { unticks: [node] });
  const other = await buildCompareReport(c.input, { createdAt: 'T' });
  assert.throws(() => planTransfer(context, other, { families: ALL }), { code: 'CIIFR_TRANSFER_REPORT_MISMATCH' });
  const own = await buildCompareReport(a.input, { context, createdAt: 'T' });
  assert.equal(planTransfer(context, own, { families: ALL }).writable, true);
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
test('proof: a change no ticked row or applied operation owns fails "owners"; a written family compared less fails the re-compare', async () => {
  const run = await writtenPair();
  assert.deepEqual(failed(await proveTransfer(run)), []);
  // review round 1, N2: the plan applied none of the audited operations
  // (M3b: an engine write with no planned engine operation also fails the validators line.)
  assert.deepEqual(failed(await proveTransfer({ ...run, planned: { ...run.planned, operations: [] } })), ['owners', 'validators']);
  const audit = { ...run.written.audit, changes: run.written.audit.changes.map((c) => ({ ...c, rows: [] })) };
  assert.ok(failed(await proveTransfer({ ...run, written: { ...run.written, audit } })).includes('owners'));
  // review round 1, N3: the report before had compared more of a written family than the re-compare does
  const family = run.planned.rows.find((r) => r.state === 'WRITE').row.family;
  const counts = { ...run.report.counts, [family]: { ...run.report.counts[family], compared: run.report.counts[family].compared + 1 } };
  assert.deepEqual(failed(await proveTransfer({ ...run, report: { ...run.report, counts } })), ['recompare']);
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
    'CII_WRITER_1A_CARDINALITY_PRESERVING_RESTRAINT_SLOT', 'CII_WRITER_1A_CARDINALITY_PRESERVING_RIGID_RECORD',
    'CII_WRITER_1B_CONDITIONAL_OD_FIXED_FIELD', 'CII_WRITER_1C_NODENAME_EXISTING_ROW_FIELD', 'CII_WRITER_1C_SIF_IN_PLANE_EXISTING_BLOCK',
    'CII_WRITER_1C_SIF_OUT_PLANE_EXISTING_BLOCK']) assert.ok(EXISTING_FIELD_AUTHORITY.test(ok), ok);
  for (const no of ['CII_WRITER_2_NODENAME_ROW', 'CII_WRITER_2_RESTRAINT_ONE_TARGET0_COMPOSITE', 'CII_TRANSFER_PREVIEW_POLICY',
    'CII_WRITER_1B_OD_CONDITIONAL_GATE', 'CII_WRITER_1A_EQUAL_CARDINALITY_ONLY', 'CII_WRITER_1C_BYTE_LENGTH_CHANGED', '',
    // review round 1, N8: only CREATE / DELETE come with this one, and a future CARDINALITY_PRESERVING_* is not applied unseen
    'CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT', 'CII_WRITER_1B_CARDINALITY_PRESERVING_RESTRAINT_SLOT', 'CII_WRITER_1A_CARDINALITY_PRESERVING_NEW_THING'])
    assert.ok(!EXISTING_FIELD_AUTHORITY.test(no), no);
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
  // review round 1, N11: every limit's state is named, also when a reason holds '; ' itself
  const two = { counts: { Bends: counts({ compared: 3, changed: 1, notCompared: 'NOT MEASURED: CIIFR_AUX_LAYOUT_NOT_MEASURED Wind; Offsets; BLOCKED: X_Y:SOURCE' }) } };
  assert.equal(familySummary(two), 'Bends 1 (part not compared: NOT MEASURED, BLOCKED)');
});

// ---- The screen (U2), on a fake page (review round 1: S1, S2, S3) ----
function fakeScreen() {
  const el = (tag = 'div') => ({ tag, children: [], dataset: {}, attrs: {}, textContent: '', disabled: false, hidden: false, checked: false, value: '',
    append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {}, closest() { return { querySelector: () => el('span') }; }, matches() { return false; }, remove() {}, click() {} });
  globalThis.document = { createElement: (t) => el(t), body: el('body') };
  const families = ALL.map((v, i) => { const b = el('input'); b.value = v; b.checked = i < 4; b.dataset.ctFamily = ''; return b; });
  const downloads = ['cii', 'audit', 'map', 'list'].map((d) => { const b = el('button'); b.dataset.ctDownload = d; return b; });
  const nodes = {};
  for (const s of ['[data-ct-status]', '[data-ct-names]', '[data-ct-sif]', '[data-ct-sif-source]', '[data-ct-sif-target]', '[data-ct-counts]',
    '[data-ct-write]', '[data-ct-rows]', '[data-ct-result]', '[data-ct-proof]', '[data-ct-not-n]', '[data-ct-not]']) nodes[s] = el();
  const handlers = {};
  const area = { querySelector: (s) => nodes[s], addEventListener: (t, fn) => { handlers[t] = fn; },
    querySelectorAll: (s) => (s === '[data-ct-family]' ? families : s === '[data-ct-download]' ? downloads
      : s.startsWith('[data-ct-family],') ? [...families, nodes['[data-ct-names]'], nodes['[data-ct-sif]']] : []) };
  const posted = [], worker = { onmessage: null, onerror: null, postMessage(m) { posted.push(m); }, terminate() {} };
  const pair = { map: { schema: 'x' }, source: { bytes: new Uint8Array(1), name: 's' }, target: { bytes: new Uint8Array(1), name: 't' } };
  let listener;
  return { families, downloads, nodes, handlers, posted, worker, pair, area,
    panel: { querySelector: (s) => (s === '[data-ct]' ? area : null) }, mapApi: { pair: () => pair },
    reportApi: { onReport: (fn) => { listener = fn; } }, report: (r) => listener(r, pair),
    press: () => { const b = el('button'); b.dataset.ctWrite = ''; return handlers.click({ target: { closest: () => b } }); } };
}
const fakeRows = (n) => Array.from({ length: n }, (_, i) => ({ family: 'Process', property: 'T1', sourceKey: i + '->' + (i + 1), targetKey: i + '->' + (i + 1),
  outcome: 'changed', mapStatus: 'same place', deltaId: 'd' + i, sourceValue: '150', targetValue: '120' }));
const fakeResult = (keys, ok = true) => ({ written: true, fileName: 't_from_s.cii', bytes: new Uint8Array(1), newMapJson: '{}',
  audit: { changes: [] }, proof: { ok, checks: [{ id: 'bytes', ok, text: 'x' }] }, rows: keys.map((key) => ({ key, state: 'WRITE' })) });

test('screen: every tickable row is shown and sent as a tick (520 rows); the inputs are locked while Write runs', async () => {
  const { mountCiifrTransfer } = await import('../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js');
  const f = fakeScreen();
  mountCiifrTransfer(f.panel, f.mapApi, f.reportApi, { createWorker: () => f.worker, workerSilenceMs: 100000 });
  await f.report({ rows: fakeRows(520), map: {} });
  assert.equal(f.nodes['[data-ct-rows]'].children.length, 520);
  assert.match(f.nodes['[data-ct-counts]'].textContent, /^Rows: 520 ticked · 0 unticked/);
  const running = f.press();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(f.posted[0].picks.tick.length, 520);
  assert.equal(f.nodes['[data-ct-write]'].disabled, true);
  assert.ok(f.families.every((b) => b.disabled) && f.nodes['[data-ct-names]'].disabled);
  f.worker.onmessage({ data: { id: f.posted[0].id, result: fakeResult(f.posted[0].picks.tick) } });
  await running;
  assert.equal(f.nodes['[data-ct-write]'].disabled, false);
  assert.ok(f.families.every((b) => !b.disabled));
});

test('screen: a tick changed while Write runs stops that run; its result is never shown or offered (S1)', async () => {
  const { mountCiifrTransfer } = await import('../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js');
  const f = fakeScreen();
  const api = mountCiifrTransfer(f.panel, f.mapApi, f.reportApi, { createWorker: () => f.worker, workerSilenceMs: 100000 });
  await f.report({ rows: fakeRows(3), map: {} });
  const running = f.press();
  await new Promise((r) => setTimeout(r, 0));
  const first = f.posted[0];
  f.handlers.change({ target: { dataset: { ctTick: first.picks.tick[0] }, checked: false, matches: () => false } });
  f.worker.onmessage({ data: { id: first.id, result: fakeResult(first.picks.tick) } });
  await running;
  assert.equal(api.result(), null);
  assert.ok(f.downloads.every((b) => b.disabled));
  assert.match(f.nodes['[data-ct-status]'].textContent, /picks changed while writing/);
  assert.match(f.nodes['[data-ct-counts]'].textContent, /^Rows: 2 ticked · 1 unticked/);
});

test('screen: a file whose proof failed cannot be downloaded; its audit can (S3)', async () => {
  const { mountCiifrTransfer } = await import('../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js');
  const f = fakeScreen();
  mountCiifrTransfer(f.panel, f.mapApi, f.reportApi, { createWorker: () => f.worker, workerSilenceMs: 100000 });
  await f.report({ rows: fakeRows(2), map: {} });
  const running = f.press();
  await new Promise((r) => setTimeout(r, 0));
  f.worker.onmessage({ data: { id: f.posted[0].id, result: fakeResult(f.posted[0].picks.tick, false) } });
  await running;
  const state = Object.fromEntries(f.downloads.map((b) => [b.dataset.ctDownload, b.disabled]));
  assert.deepEqual(state, { cii: true, audit: false, map: false, list: false });
  assert.match(f.nodes['[data-ct-status]'].textContent, /proof FAILED/);
  assert.match(f.nodes['[data-ct-proof]'].textContent, /CII download is off/);
});

test('a plan that cannot be written leaves no row saying WRITE; the blocker is the reason (N7)', async () => {
  const { transferResultRows } = await import('../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js');
  const row = { family: 'Process', property: 'T1', sourceKey: '10->20', targetKey: '10->20', outcome: 'changed', mapStatus: 'same place' };
  const rows = [{ key: 'a', row, state: 'WRITE', reason: null }, { key: 'b', row, state: 'NOT_TRANSFERRED', reason: 'UNTICKED' },
    { key: 'c', row, state: 'SAME', reason: null }];
  assert.deepEqual(transferResultRows({ writable: false, blockers: ['TRANSFER_SCOPE_X'], rows }).map((r) => [r.key, r.state, r.reason]),
    [['a', 'NOT_TRANSFERRED', 'TRANSFER_SCOPE_X'], ['b', 'NOT_TRANSFERRED', 'UNTICKED']]);
  assert.deepEqual(transferResultRows({ writable: true, blockers: [], rows }).map((r) => r.state), ['WRITE', 'NOT_TRANSFERRED']);
});

test('a value the writer cannot print exactly: the refusal is named in words (N13)', async () => {
  const { refusalText } = await import('../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js');
  // The engine's refusal itself was reproduced by the review (an edited 150.123456); here, its words.
  assert.match(refusalText(new Error('CII_WRITER_1B_COMPONENT_NEGATIVE_ASSURANCE_FAILED:ELEMENT_0_T1_EXPECTED_VALUE_MISMATCH')),
    /^Transfer refused: the SOURCE value of T1 on element 1 has more digits .*\(CII_WRITER_1B_COMPONENT_NEGATIVE_ASSURANCE_FAILED/);
  assert.equal(refusalText(new Error('X_STALE_TARGET_HASH')), 'Transfer refused: X_STALE_TARGET_HASH');
});
