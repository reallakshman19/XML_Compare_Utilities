// CIIFR Compare & Transfer M4d: a rigid SOURCE has and TARGET lacks is added (a new RIGID row with SOURCE's weight and type,
// after the last one, as CAESAR II's own files keep them), and one only TARGET has is removed (with the remove box; the later
// rigids are renumbered), by the engine's Writer 2 rule CII_WRITER_2_RIGID_ADD_DELETE (change E3), on a copy of TARGET first;
// then the other stages (M4b, M4c, the values) run on that copy. Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 4.2, §7.2, §7.4,
// §7.5. No public pair has a rigid added or removed (M4d plan, 8 Dec 2026), so the pairs are synthetic, made from the public
// EF-05 and BM2 files by the synthetic pair maker (RIGID rows added and deleted as CAESAR II lays them out).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planRigids, carryRigids, planBlockDeletes, carryBlockDeletes, planNewBlocks, writeTransfer, proveTransfer,
  NOT_TRANSFERRED } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { RIGID_PRESENCE, transferTickable } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { REASON_TEXT, reasonText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';
import { RIGID_E3, rigidPointerCustody } from '../tabs/cii-workspace/cii-workspace-writer2-rigid-plan.js';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const FILES = {
  efs: 'fixtures/uxml-v2-transfer/EF05/source.cii', efe: 'fixtures/uxml-v2-transfer/EF05/supports-edits.cii',
  bms: 'fixtures/uxml-v2-transfer/BM2/source.cii', bm10: 'fixtures/uxml-v2-transfer/BM2-on/step10.cii',
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const latin1 = (b) => Buffer.from(b).toString('latin1');
const RIG = ['Rigids'];
const REMOVE = { removeTargetOnly: true };
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);
const checkText = (proof, id) => proof.checks.find((c) => c.id === id)?.text || '';
const intake = (b, name = 't.cii') => intakeCiiWorkspaceDocument(b.slice(), name, { side: 'TARGET' });
const elementsOf = async (t) => Object.values((await intake(bytes(t))).auxiliaryEvidence.elements).sort((a, b) => a.parsedElementIndex - b.parsedElementIndex);
const name = (e) => e.from + '-' + e.to;
const rowKey = (e) => e.from + '->' + e.to + ' rigid';
const rigidRows = (t) => { const l = t.split('\n'); const s = l.indexOf('#$ RIGID'); let e = s + 1; while (!l[e].startsWith('#$')) e += 1; return l.slice(s + 1, e); };
const controlRow2 = (t) => t.split('\n')[t.split('\n').indexOf('#$ CONTROL') + 2];

function input(st, tt, a, b) {
  const sb = bytes(st), tb = bytes(tt);
  const S = readCiiForMap({ text: st, name: a, sha256: sha(sb), side: 'SOURCE' });
  const T = readCiiForMap({ text: tt, name: b, sha256: sha(tb), side: 'TARGET' });
  return { sb, tb, st, tt, map: mapCiiPair(S, T, {}, { createdAt: 'T' }), S, T };
}
const transfer = (p, picks = {}) => runTransfer({ map: p.map, source: { bytes: p.sb, name: 's.cii' }, target: { bytes: p.tb, name: 't.cii' } },
  { families: RIG, ...picks }, { createdAt: 'T' });
const rigidRowsOf = (result) => result.rows.filter((r) => r.family === 'Rigids' && r.property === RIGID_PRESENCE);
const outcome = (result) => Object.fromEntries(rigidRowsOf(result).map((r) => [r.targetKey, [r.state, r.reason]]));

// EF-05: rigid 4 (element 20-25... found on the file) and rigid 101 get their own weight and type in SOURCE; TARGET is that
// file without those two rigids and with two plain elements made rigid. The pair has two rigids to add and two to remove.
const EF05 = text(FILES.efs);
let ef;
async function efPair() {
  if (ef) return ef;
  const els = await elementsOf(EF05);
  const rig = els.filter((e) => Number(e.pointers.rigid) > 0), plain = els.filter((e) => !Number(e.pointers.rigid) && !Number(e.pointers.bend));
  const no = (e) => e.parsedElementIndex + 1;
  const [a1, a2, r1, r2] = [rig[3], rig[100], plain[10], plain[200]];
  const S = makeSyntheticPair(EF05, [{ kind: 'AUX_RECORD_FIELD', section: 'RIGID', element: no(a1), row: 0, field: 0, value: 250 },
    { kind: 'AUX_RECORD_FIELD', section: 'RIGID', element: no(a1), row: 0, field: 1, value: 2 },
    { kind: 'AUX_RECORD_FIELD', section: 'RIGID', element: no(a2), row: 0, field: 0, value: 37.5 }]).text;
  const T = makeSyntheticPair(S, [{ kind: 'AUX_RECORD_DELETE', section: 'RIGID', element: no(a1) },
    { kind: 'AUX_RECORD_DELETE', section: 'RIGID', element: no(a2) },
    { kind: 'AUX_RECORD_ADD', section: 'RIGID', element: no(r1), rows: [[55, 1]] },
    { kind: 'AUX_RECORD_ADD', section: 'RIGID', element: no(r2), rows: [[0, 0]] }]).text;
  ef = { S, T, a1, a2, r1, r2 };
  return ef;
}

test('EF-05 synthetic: two rigids added with SOURCE\'s weight and type, two removed; CONTROL stays; proof all green', async () => {
  const { S, T, a1, a2, r1, r2 } = await efPair();
  const p = input(S, T, 's.cii', 't.cii');
  const result = await transfer(p, REMOVE);
  assert.equal(result.written, true, JSON.stringify(result.blockers));
  assert.deepEqual(failed(result.proof), []);
  const key = rowKey;
  assert.deepEqual(outcome(result), { [key(a1)]: ['WRITE', null], [key(a2)]: ['WRITE', null], [key(r1)]: ['WRITE', null], [key(r2)]: ['WRITE', null] });
  // The rows say what was done; the audit lists it (TARGET's row numbers for the removals, the new ones for the adds).
  assert.deepEqual(result.audit.rigids.added, [{ element: name(a1), pointer: 210, weight: 250, type: 2 }, { element: name(a2), pointer: 211, weight: 37.5, type: 0 }]);
  assert.deepEqual(result.audit.rigids.removed, [{ element: name(r1), pointer: 210 }, { element: name(r2), pointer: 211 }]);
  assert.equal(result.audit.rigids.validation, 'PASS');
  assert.ok(result.rows.some((r) => r.rigidAdded?.element === name(a1)) && result.rows.some((r) => r.rigidRemoved?.element === name(r2)));
  // Line by line: TARGET's rigid rows less the two removed (its last two), then SOURCE's two rows, printed as Writer 1A prints.
  const nt = latin1(result.bytes);
  assert.deepEqual(rigidRows(nt), [...rigidRows(T).slice(0, 209), '        250.000      2.00000', '        37.5000     0.000000']);
  assert.equal(controlRow2(nt), controlRow2(T));
  // The engine's read of the new file: SOURCE's rigids, element by element (pointers differ: the rows are in another order).
  const sEl = await elementsOf(S), nEl = await elementsOf(nt);
  assert.deepEqual(nEl.map((e) => Number(e.pointers.rigid) > 0), sEl.map((e) => Number(e.pointers.rigid) > 0));
  assert.deepEqual(nEl.map((e) => (e.rigidRecord?.rawFields || []).map(Number)), sEl.map((e) => (e.rigidRecord?.rawFields || []).map(Number)));
  // SOURCE and TARGET untouched; the new file named after both.
  assert.equal(sha(p.tb), sha(bytes(T)));
});

test('a rigid removed from the middle of the section, one added: the 111 later rigids renumbered, each owned by the removal', async () => {
  const els = await elementsOf(EF05);
  const rig = els.filter((e) => Number(e.pointers.rigid) > 0), plain = els.filter((e) => !Number(e.pointers.rigid) && !Number(e.pointers.bend));
  const [x, b, y] = [plain[10], rig[100], plain[300]];
  // SOURCE: EF-05 with a rigid on y (weight 12, type 3), which TARGET lacks.
  const S = makeSyntheticPair(EF05, [{ kind: 'AUX_RECORD_ADD', section: 'RIGID', element: y.parsedElementIndex + 1, rows: [[12, 3]] }]).text;
  assert.equal(Number(b.pointers.rigid), 101);
  // TARGET: EF-05 with a rigid on x whose row is 101 (b's row moved to the end, as CAESAR II's own files keep them).
  const T = makeSyntheticPair(EF05, [{ kind: 'AUX_RECORD_ADD', section: 'RIGID', element: x.parsedElementIndex + 1, rows: [[55, 1]] },
    { kind: 'AUX_POINTER_SWAP', section: 'RIGID', a: x.parsedElementIndex + 1, b: b.parsedElementIndex + 1 }]).text;
  const tEl = await elementsOf(T);
  assert.deepEqual([x, b].map((e) => Number(tEl[e.parsedElementIndex].pointers.rigid)), [101, 212]);
  const result = await transfer(input(S, T, 's.cii', 't.cii'), REMOVE);
  assert.equal(result.written, true);
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual(result.audit.rigids.removed, [{ element: name(x), pointer: 101 }]);
  assert.deepEqual(result.audit.rigids.added, [{ element: name(y), pointer: 212, weight: 12, type: 3 }]);
  assert.equal(result.audit.rigids.pointersMoved, 113);
  // Each pointer moved down is owned by the removal's row only (not by the add); the add owns its pointer and the rows
  // appended. As many added as removed: no CONTROL change.
  const key = rigidRowsOf(result).find((r) => r.targetKey === rowKey(x)).key, addKey = rigidRowsOf(result).find((r) => r.targetKey === rowKey(y)).key;
  const rigidChanges = result.audit.changes.filter((c) => c.stage === 'rigids');
  assert.equal(rigidChanges.length, 113 + 1 + 1);
  const ownedByAdd = rigidChanges.filter((c) => JSON.stringify(c.rows) === JSON.stringify([addKey]));
  assert.deepEqual(ownedByAdd.map((c) => c.field).sort(), ['ELEMENT_RIGID_POINTER', 'RIGID_ROWS_APPENDED']);
  assert.ok(rigidChanges.filter((c) => !ownedByAdd.includes(c)).every((c) => JSON.stringify(c.rows) === JSON.stringify([key])));
  // The new file: EF-05's rigids, b's row after them (row 211), then y's new row (212); every other row where it was.
  const nt = latin1(result.bytes), nEl = await elementsOf(nt), sEl = await elementsOf(S);
  assert.deepEqual(rigidRows(nt), [...rigidRows(EF05).slice(0, 100), ...rigidRows(EF05).slice(101), rigidRows(EF05)[100], '        12.0000      3.00000']);
  assert.deepEqual([b, y].map((e) => Number(nEl[e.parsedElementIndex].pointers.rigid)), [211, 212]);
  assert.deepEqual(nEl.map((e) => (e.rigidRecord?.rawFields || []).map(Number)), sEl.map((e) => (e.rigidRecord?.rawFields || []).map(Number)));
});

test('the remove box off: the two rigids only TARGET has stay, and say why; the two adds are written (CONTROL 211 -> 213)', async () => {
  const { S, T, a1, r1 } = await efPair();
  const result = await transfer(input(S, T, 's.cii', 't.cii'));
  assert.equal(result.written, true);
  assert.deepEqual(failed(result.proof), []);
  const removal = rigidRowsOf(result).find((r) => r.targetKey === rowKey(r1));
  assert.deepEqual([removal.state, removal.reason, removal.rigid], ['NOT_TRANSFERRED', NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN, 'REMOVE']);
  assert.equal(reasonText(removal.reason, removal.slot, removal.rigid),
    'only TARGET has this rigid: tick "remove restraints and rigids only TARGET has" to remove it');
  assert.equal(reasonText(NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN),
    'only TARGET has this restraint: tick "remove restraints and rigids only TARGET has" to remove it');
  assert.deepEqual(result.audit.rigids.added.map((a) => [a.element, a.pointer]), [[name(a1), 212], [result.audit.rigids.added[1].element, 213]]);
  assert.deepEqual(result.audit.rigids.removed, []);
  assert.equal(controlRow2(latin1(result.bytes)).slice(15, 28), '213'.padStart(13));
});

test('picks.rigids false: no rigid stage, each rigid row says it is not planned, nothing written; an unticked rigid stays', async () => {
  const { S, T, a1, a2 } = await efPair();
  const p = input(S, T, 's.cii', 't.cii');
  // One add unticked: the other three are written, it says why.
  const first = await transfer(p, REMOVE);
  const k1 = rigidRowsOf(first).find((r) => r.targetKey === rowKey(a1)).key;
  const unticked = await transfer(p, { ...REMOVE, untick: [k1] });
  assert.deepEqual(failed(unticked.proof), []);
  assert.deepEqual(unticked.audit.rigids.added.map((x) => x.element), [name(a2)]);
  assert.equal(unticked.audit.rigids.removed.length, 2);
  assert.deepEqual(outcome(unticked)[rowKey(a1)], ['NOT_TRANSFERRED', NOT_TRANSFERRED.UNTICKED]);
  const result = await transfer(p, { ...REMOVE, rigids: false });
  assert.equal(result.written, false);
  assert.ok(rigidRowsOf(result).length === 4 && rigidRowsOf(result).every((r) => r.state !== 'WRITE' && r.reason === NOT_TRANSFERRED.RIGID_NOT_PLANNED));
  assert.match(reasonText(NOT_TRANSFERRED.RIGID_NOT_PLANNED), /could not be added or removed on a copy of TARGET/);
});

test('a rigid SOURCE has on an element TARGET has a bend on is refused by E3 (no CAESAR file holds both), in words', async () => {
  const els = await elementsOf(EF05);
  const bend = els.find((e) => Number(e.pointers.bend) > 0 && !Number(e.pointers.rigid));
  const S = makeSyntheticPair(EF05, [{ kind: 'AUX_RECORD_ADD', section: 'RIGID', element: bend.parsedElementIndex + 1, rows: [[12, 1]] }]).text;
  const result = await transfer(input(S, EF05, 's.cii', 't.cii'), REMOVE);
  assert.equal(result.written, false);
  assert.deepEqual(outcome(result), { [rowKey(bend)]: ['NOT_TRANSFERRED', RIGID_E3.HAS_BEND] });
  assert.equal(reasonText(RIGID_E3.HAS_BEND), REASON_TEXT.RIGID_E3_ELEMENT_HAS_BEND);
  assert.match(reasonText(RIGID_E3.HAS_BEND), /has a bend/);
});

test('BM2 source -> step10 with a rigid added and one removed: rigids first, then the eight blocks out, then the new block', async () => {
  const st = text(FILES.bms), t10 = text(FILES.bm10);
  const sEl = await elementsOf(st), tEl = await elementsOf(t10);
  const sOf = new Map(sEl.map((e) => [name(e), e]));
  // A rigid both files have (TARGET loses it: an add) and a plain element both have (TARGET gains a rigid: a removal).
  const both = tEl.filter((e) => Number(e.pointers.rigid) > 0 && Number(sOf.get(name(e))?.pointers.rigid) > 0);
  const plain = tEl.filter((e) => !Number(e.pointers.rigid) && !Number(e.pointers.bend) && sOf.has(name(e))
    && !Number(sOf.get(name(e)).pointers.rigid) && !Number(sOf.get(name(e)).pointers.bend));
  const [a, r] = [both[5], plain[5]];
  const tt = makeSyntheticPair(t10, [{ kind: 'AUX_RECORD_DELETE', section: 'RIGID', element: a.parsedElementIndex + 1 },
    { kind: 'AUX_RECORD_ADD', section: 'RIGID', element: r.parsedElementIndex + 1, rows: [[3, 1]] }]).text;
  const result = await runTransfer({ map: input(st, tt, 'bms.cii', 'bm10.cii').map, source: { bytes: bytes(st), name: 'bms.cii' }, target: { bytes: bytes(tt), name: 'bm10.cii' } },
    { families: ['Restraints', 'Rigids'], ...REMOVE }, { createdAt: 'T' });
  assert.equal(result.written, true);
  assert.deepEqual(failed(result.proof), [], checkText(result.proof, 'reread'));
  assert.deepEqual([result.audit.rigids.added.map((x) => x.element), result.audit.rigids.removed.map((x) => x.element)], [[name(a)], [name(r)]]);
  // M4b and M4c as on the real pair (the M4b tests): eight blocks out in three rounds, node 3379 into a new block.
  assert.deepEqual(result.audit.deletedBlocks.blocks.map((b) => [b.round, b.pointer]), [[1, 3], [1, 4], [1, 5], [1, 53], [1, 58], [2, 52], [2, 57], [3, 51]]);
  assert.deepEqual(result.audit.newBlocks.blocks.map((b) => [b.node, b.pointer]), [['3379', 51]]);
  // The audit lists the rigid changes first (at TARGET's offsets), then the block delete's, then E2's, then the values.
  const stages = [...new Set(result.audit.changes.map((c) => c.stage || 'values'))];
  assert.equal(stages[0], 'rigids');
  // The new file holds SOURCE's rigid at a and none at r; with the Rigids family ticked the weights differing between BM2 and
  // step 10 are written too (M3a), so every rigid holds SOURCE's values, element by element (an element only step 10 has keeps
  // its own).
  const nEl = await elementsOf(latin1(result.bytes)), tOf = new Map(tEl.map((e) => [name(e), e]));
  for (const e of nEl) {
    assert.deepEqual(e.rigidRecord?.rawFields?.map(Number), (sOf.get(name(e)) || tOf.get(name(e)))?.rigidRecord?.rawFields?.map(Number), name(e));
  }
  assert.equal(nEl.find((e) => name(e) === name(r)).rigidRecord ?? null, null);
});

test('proof: the rigid stage must give exactly its copy; each tamper is caught', async () => {
  const { S, T } = await efPair();
  const p = input(S, T, 's.cii', 't.cii');
  const i = { map: p.map, source: { bytes: p.sb, name: 's.cii', doc: p.S }, target: { bytes: p.tb, name: 't.cii', doc: p.T } };
  const context = await buildCompareContext(i);
  const report = await buildCompareReport(i, { context, createdAt: 'T' });
  const picks = { families: RIG, ...REMOVE };
  const rig = await planRigids(context, report, picks);
  const del = await planBlockDeletes(rig.context, rig.report, picks, () => {}, rig.planned);
  const nb = await planNewBlocks(del.context, del.report, picks, () => {}, del.planned);
  const planned = carryRigids(carryBlockDeletes(nb.planned, del), rig), rigids = rig.rigids;
  assert.deepEqual([del.deleted, nb.staged, rigids.adds.length, rigids.removes.length], [null, null, 2, 2]);
  // The values must be written into the copy, never into TARGET.
  await assert.rejects(writeTransfer(nb.context, planned, p.tb, {}, null, null, rigids), /CIIFR_M4D_STAGED_COPY_REQUIRED/);
  const written = await writeTransfer(nb.context, planned, rigids.bytes, {}, null, null, rigids);
  const prove = (o = {}) => proveTransfer({ context, report, planned, written, sourceBytes: p.sb.slice(), targetBytes: p.tb.slice(), staged: null, deleted: null, rigids, ...o });
  assert.deepEqual(failed(await prove()), []);
  const changes = written.audit.changes, isRig = (c) => c.stage === 'rigids';
  const withChanges = (list) => ({ ...written, audit: { ...written.audit, changes: list } });
  // A pointer change audited as something it did not write.
  const ptr = changes.find((c) => isRig(c) && c.field === 'ELEMENT_RIGID_POINTER' && Number(c.after) > 1);
  const t1 = await prove({ written: withChanges(changes.map((c) => (c === ptr ? { ...c, after: String(Number(c.after) - 1).padStart(13) } : c))) });
  assert.deepEqual(failed(t1), ['bytes']);
  assert.match(checkText(t1, 'bytes'), /2 rigid\(s\) added, 2 removed by \d+ audited change\(s\), NOT as audited/);
  // A pointer audited as two changes.
  const half = changes.flatMap((c) => (c === ptr ? [{ ...c, byteEnd: c.byteStart + 6, before: c.before.slice(0, 6), after: c.after.slice(0, 6) },
    { ...c, byteStart: c.byteStart + 6, before: c.before.slice(6), after: c.after.slice(6) }] : [c]));
  assert.deepEqual(failed(await prove({ written: withChanges(half) })), ['bytes']);
  // A rigid change left out of the audit.
  assert.ok(failed(await prove({ written: withChanges(changes.filter((c) => c !== ptr)) })).includes('bytes'));
  // A pointer of an element that is not touched, audited as moved (it did not move): the bytes replay; the count does not.
  const t0 = latin1(p.tb), still = rigidPointerCustody(context.targetDocument).find((c) => c.pointer > 0
    && !changes.some((x) => isRig(x) && x.byteStart === c.pointerField.byteStart)).pointerField;
  const noop = { ...ptr, byteStart: still.byteStart, byteEnd: still.byteEnd, before: still.rawField, after: still.rawField };
  assert.deepEqual(failed(await prove({ written: withChanges([...changes, noop]) })), ['bytes']);
  // Two pointer moves audited as one change, the count kept by that unmoved pointer: only the shape of the change is wrong.
  const [pa, pb] = changes.filter((c) => isRig(c) && c.field === 'ELEMENT_RIGID_POINTER').sort((a, b) => a.byteStart - b.byteStart);
  const merged = { ...pa, byteEnd: pb.byteEnd, before: t0.slice(pa.byteStart, pb.byteEnd), after: pa.after + t0.slice(pa.byteEnd, pb.byteStart) + pb.after };
  assert.deepEqual(failed(await prove({ written: withChanges([...changes.filter((c) => c !== pa && c !== pb), merged, noop]) })), ['bytes']);
  // A pointer change filed under another name: the bytes and the total count hold; the pointer count does not.
  assert.deepEqual(failed(await prove({ written: withChanges(changes.map((c) => (c === ptr ? { ...c, field: 'ELEMENT_RIGID_POINTER_MOVED' } : c))) })), ['bytes']);
  // The audit names another copy.
  assert.deepEqual(failed(await prove({ written: { ...written, audit: { ...written.audit, rigids: { ...written.audit.rigids, copySha256: 'a'.repeat(64) } } } })),
    ['bytes', 'validators']);
  // The writer's plan said to add another element: E3's validator, run again, disagrees.
  const w = rigids.write, other = { ...w, plan: { ...w.plan, adds: [{ ...w.plan.adds[0], parsedElementIndex: w.plan.adds[0].parsedElementIndex + 1 }, ...w.plan.adds.slice(1)] } };
  assert.deepEqual(failed(await prove({ rigids: { ...rigids, write: other } })), ['bytes', 'validators']);
  // An added rigid's weight said to be another (in the plan and the audit alike): the re-read does not hold.
  const adds = planned.rigids.adds.map((x, k) => (k === 0 ? { ...x, weight: x.weight + 1 } : x));
  const t5 = await prove({ planned: { ...planned, rigids: { ...planned.rigids, adds } }, written: { ...written, audit: { ...written.audit, rigids: { ...written.audit.rigids, added: adds } } } });
  assert.deepEqual(failed(t5), ['reread']);
  assert.match(checkText(t5, 'reread'), new RegExp('element ' + adds[0].element + ' rigid not added as planned'));
  // The plan and the audit disagree on the rigids added.
  assert.deepEqual(failed(await prove({ planned: { ...planned, rigids: { ...planned.rigids, adds } } })), ['reread', 'bytes']);
  // A removal listed at another row (in the plan and the audit): its cut is not where that row starts.
  const removes = planned.rigids.removes.map((x, k) => (k === 0 ? { ...x, pointer: x.pointer - 1 } : x));
  assert.deepEqual(failed(await prove({ planned: { ...planned, rigids: { ...planned.rigids, removes } },
    written: { ...written, audit: { ...written.audit, rigids: { ...written.audit.rigids, removed: removes } } } })), ['bytes']);
  // (Review round 1, N7 and N1) SOURCE's own row read in the proof: the paired SOURCE element with another type, or with a
  // third value, and the added rigid is not SOURCE's row (the plan, the audit and the new file all agree with each other).
  const sEls = context.sourceDocument.auxiliaryEvidence.elements;
  const [sKey, sEl] = Object.entries(sEls).find(([, e]) => name(e) === planned.rigids.adds[0].element);
  const withSource = (rawFields) => ({ ...context, sourceDocument: { ...context.sourceDocument, auxiliaryEvidence: { ...context.sourceDocument.auxiliaryEvidence,
    elements: { ...sEls, [sKey]: { ...sEl, rigidRecord: { ...sEl.rigidRecord, rawFields } } } } } });
  const rf = sEl.rigidRecord.rawFields;
  for (const fields of [[rf[0], String(Number(rf[1]) + 1)], [...rf, '9']]) {
    const t9 = await prove({ context: withSource(fields) });
    assert.deepEqual(failed(t9), ['reread']);
    assert.match(checkText(t9, 'reread'), new RegExp('element ' + planned.rigids.adds[0].element + ' rigid is not SOURCE\'s row'));
  }
  // No rigid stage given, while the audit holds its changes.
  assert.ok(failed(await prove({ rigids: null })).includes('bytes'));
  // The new file changed outside the audit (its sha restated): an untouched rigid's weight. The re-read names it.
  const nt = latin1(written.bytes), L = nt.split('\n'), at = L.indexOf('#$ RIGID') + 1;
  L[at] = '        7.00000' + L[at].slice(15);
  const b1 = bytes(L.join('\n')), s1 = sha(b1);
  const t8 = await prove({ written: { ...written, bytes: b1, sha256: s1, audit: { ...written.audit, output: { ...written.audit.output, sha256: s1 } } } });
  assert.ok(failed(t8).includes('reread') && failed(t8).includes('bytes'));
  const first = (await elementsOf(T)).find((e) => Number(e.pointers.rigid) === 1);
  assert.match(checkText(t8, 'reread'), new RegExp('element ' + name(first) + ' rigid changed'));
});

test('a SOURCE rigid row with more than two values is not added, and says why (review round 1, N1)', async () => {
  const els = await elementsOf(EF05);
  const y = els.filter((e) => !Number(e.pointers.rigid) && !Number(e.pointers.bend))[300];
  const S = makeSyntheticPair(EF05, [{ kind: 'AUX_RECORD_ADD', section: 'RIGID', element: y.parsedElementIndex + 1, rows: [[12, 3, 9]] }]).text;
  const p = input(S, EF05, 's.cii', 't.cii');
  const i = { map: p.map, source: { bytes: p.sb, name: 's.cii', doc: p.S }, target: { bytes: p.tb, name: 't.cii', doc: p.T } };
  const context = await buildCompareContext(i);
  const report = await buildCompareReport(i, { context, createdAt: 'T' });
  const rig = await planRigids(context, report, { families: RIG });
  const row = rig.planned.rows.find((r) => r.rigid && r.row.targetKey === rowKey(y));
  assert.deepEqual([rig.rigids, rig.kept.get(row.key)], [null, NOT_TRANSFERRED.RIGID_SOURCE_ROW_REQUIRED]);
});

test('screen: rigid presence rows only one file has are ticks; every E3 code and every rigid code is in words', () => {
  const row = (outcome) => ({ family: 'Rigids', property: RIGID_PRESENCE, outcome });
  assert.deepEqual(['only in SOURCE', 'only in TARGET', 'different', 'same'].map((o) => transferTickable(row(o))), [true, true, false, false]);
  for (const code of [...Object.values(RIGID_E3), NOT_TRANSFERRED.RIGID_NOT_PLANNED, NOT_TRANSFERRED.RIGID_ELEMENT_NOT_UNIQUE, NOT_TRANSFERRED.RIGID_SOURCE_ROW_REQUIRED]) {
    assert.equal(typeof REASON_TEXT[code], 'string', code);
    assert.equal(reasonText(code), REASON_TEXT[code]);
  }
  const page = readFileSync(new URL('docs/cii-fnr-vnext.html', root), 'utf8');
  assert.match(page, /remove restraints and rigids only TARGET has/);
  assert.match(page, /TARGET must already have at least one rigid row/);
  assert.match(REASON_TEXT[RIGID_E3.VALUE_NOT_EXACT], /6 significant/);
  assert.equal(readFileSync(new URL('docs/tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js', root), 'utf8'),
    readFileSync(new URL('tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js', root), 'utf8'));
});
