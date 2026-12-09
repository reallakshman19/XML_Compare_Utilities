// Engine change E3 (CIIFR M4d, Owner: "Build on synthetic", 8 Dec 2026): Writer 2 rigid ADD and DELETE, its plan, physical
// write and separate validator, on the public EF-05 file (CII v11, 616 elements, 211 rigids, one RIGID row each, CONTROL row 2
// field 2 = 211) and BM2. A rigid added gets a new row after the last one (as CAESAR II's own files keep them out of element
// order); a rigid removed loses its row and every later rigid pointer goes down by one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';
import { buildCiiWriter2RigidPlan, RIGID_E3, CII_WRITER_2_RIGID_POLICY, rigidPointerCustody, rigidFieldText }
  from '../tabs/cii-workspace/cii-workspace-writer2-rigid-plan.js';
import { applyCiiWriter2Rigid, RIGID_E3_CHANGES } from '../tabs/cii-workspace/cii-workspace-writer2-rigid-write.js';
import { validateCiiWriter2Rigid } from '../tabs/cii-workspace/cii-workspace-writer2-rigid-validation.js';

const EF05 = readFileSync(new URL('../fixtures/uxml-v2-transfer/EF05/source.cii', import.meta.url), 'latin1');
const BM2 = readFileSync(new URL('../fixtures/uxml-v2-transfer/BM2/source.cii', import.meta.url), 'latin1');
const bytesOf = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const intake = (t) => intakeCiiWorkspaceDocument(bytesOf(t), 't.cii', { side: 'TARGET' });
const B = RIGID_E3, K = RIGID_E3_CHANGES;
const lines = (t) => t.split('\n');
const rigidRows = (t) => { const l = lines(t); const s = l.indexOf('#$ RIGID'); let e = s + 1; while (!l[e].startsWith('#$')) e += 1; return l.slice(s + 1, e); };
const controlRow2 = (t) => lines(t)[lines(t).indexOf('#$ CONTROL') + 2];
const i13 = (n) => String(n).padStart(13, ' ');
let target;
const doc = async () => (target ||= await intake(EF05));
const elements = (d) => Object.values(d.auxiliaryEvidence.elements).sort((a, b) => a.parsedElementIndex - b.parsedElementIndex);
const byPointer = (d, p) => elements(d).find((e) => Number(e.pointers.rigid) === p);
const kinds = (w) => w.mutations.reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] || 0) + 1 }), {});
const strip = (list) => list.map(({ parsedElementIndex, weight, type }) => (weight === undefined ? { parsedElementIndex } : { parsedElementIndex, weight, type }));
async function written(d, adds, removes) {
  const w = applyCiiWriter2Rigid({ targetDocument: d, adds, removes });
  const after = await intakeCiiWorkspaceDocument(w.bytes.slice(), 'a.cii', { side: 'TARGET' });
  return { w, after, v: validateCiiWriter2Rigid({ before: d, after, writerResult: w }) };
}
async function validated(d, w, text) {
  const after = await intake(text);
  return validateCiiWriter2Rigid({ before: d, after, writerResult: { ...w, sha256: after.contentSha256 } });
}
// EF-05: elements 0 (10-30) and 2 (39-40) are plain; element 1 (30-39) holds rigid 1, element 615 (7910-7930) rigid 211;
// element 13 (210-230) has a bend.
const ADDS = [{ parsedElementIndex: 0, weight: 250, type: 2 }, { parsedElementIndex: 2, weight: 0.5, type: 0 }];

test('plan: two rigids added after row 211, rigid 1 removed; 210 later rigids renumbered; CONTROL 211 -> 212', async () => {
  const d = await doc();
  assert.equal(rigidRows(EF05).length, 211);
  assert.equal(controlRow2(EF05).slice(15, 28), i13(211));
  const plan = buildCiiWriter2RigidPlan({ targetDocument: d, adds: [...ADDS].reverse(), removes: [{ parsedElementIndex: 1 }] });
  assert.equal(plan.ready, true);
  assert.equal(plan.policy, CII_WRITER_2_RIGID_POLICY);
  assert.deepEqual([plan.rowCountBefore, plan.rowCountAfter, plan.controlCountBefore, plan.controlCountAfter], [211, 212, 211, 212]);
  // New rows in element order, after the 210 kept; weight and type printed as Writer 1A prints them, TARGET's line ending.
  assert.deepEqual(plan.adds.map((a) => [a.parsedElementIndex, a.from + '-' + a.to, a.pointer, a.rowText]),
    [[0, '10-30', 211, '        250.000      2.00000'], [2, '39-40', 212, '       0.500000     0.000000']]);
  assert.deepEqual(plan.template, { row: 211, lineEnding: '\n' });
  assert.deepEqual(plan.removes, [{ parsedElementIndex: 1, from: '30', to: '39', pointer: 1 }]);
  assert.equal(plan.moves.length, 213);
  const m = new Map(plan.moves.map((x) => [x.parsedElementIndex, [x.oldPointer, x.newPointer]]));
  assert.deepEqual([m.get(1), m.get(0), m.get(2), m.get(615), m.get(19)], [[1, 0], [0, 211], [0, 212], [211, 210], [2, 1]]);
  assert.deepEqual(plan.refused, []);
  // Removing only the last rigid moves no other pointer.
  const last = buildCiiWriter2RigidPlan({ targetDocument: d, removes: [{ parsedElementIndex: 615 }] });
  assert.deepEqual(last.moves.map((x) => [x.parsedElementIndex, x.oldPointer, x.newPointer]), [[615, 211, 0]]);
  assert.equal(last.controlCountAfter, 210);
  // Nothing to do is not ready.
  assert.equal(buildCiiWriter2RigidPlan({ targetDocument: d }).ready, false);
});

test('plan: each element refusal has its own code, and the others still go', async () => {
  const d = await doc();
  const plan = buildCiiWriter2RigidPlan({ targetDocument: d,
    adds: [{ parsedElementIndex: 1, weight: 1, type: 1 }, { parsedElementIndex: 13, weight: 1, type: 1 }, { parsedElementIndex: 9999, weight: 1, type: 1 },
      { parsedElementIndex: 3, weight: 1.2345678, type: 0 }, { parsedElementIndex: 4, weight: 1, type: Number.NaN }, { parsedElementIndex: 0, weight: 1, type: 1 },
      { parsedElementIndex: 2, weight: 1, type: 1 }],
    removes: [{ parsedElementIndex: 0 }, { parsedElementIndex: 5 }, { parsedElementIndex: 615 }] });
  // Element 0 is refused twice: as an add, and as a removal (where it is not rigid either).
  assert.deepEqual(plan.refused.map((r) => [r.parsedElementIndex, r.blockers]), [
    [1, [B.ALREADY_RIGID]], [13, [B.HAS_BEND]], [9999, [B.ELEMENT_INVALID]], [3, [B.VALUE_NOT_EXACT]], [4, [B.VALUE_NOT_EXACT]],
    [0, [B.ELEMENT_LISTED_TWICE]], [0, [B.ELEMENT_LISTED_TWICE, B.NOT_RIGID]], [5, [B.NOT_RIGID]],
  ]);
  assert.equal(plan.ready, true);
  assert.deepEqual(plan.adds.map((a) => a.parsedElementIndex), [2]);
  assert.deepEqual(plan.removes.map((r) => r.pointer), [211]);
  // A value is printed in the 15 and 13 wide fields, or refused (never rounded).
  assert.equal(rigidFieldText(250, 15), '        250.000');
  assert.equal(rigidFieldText(1.2345678, 15), null);
});

test('plan (review round 1): a type not a whole number 0-4, a value not a number, a tiny value printed as 0, a template row with a third field', async () => {
  const d = await doc();
  const plain = elements(d).filter((e) => !Number(e.pointers.rigid) && !Number(e.pointers.bend)).map((e) => e.parsedElementIndex);
  const asks = [[1, 2.5], [1, -7], [1, 5], [null, 0], ['', 0], [5e-13, 0], ['1', 0], [1, '2'], [12, 4], [0, 0]];
  const plan = buildCiiWriter2RigidPlan({ targetDocument: d, adds: asks.map(([weight, type], k) => ({ parsedElementIndex: plain[k], weight, type })) });
  assert.deepEqual(plan.refused.map((r) => [plain.indexOf(r.parsedElementIndex), r.blockers]), [
    [0, [B.TYPE_NOT_KNOWN]], [1, [B.TYPE_NOT_KNOWN]], [2, [B.TYPE_NOT_KNOWN]], [3, [B.VALUE_NOT_EXACT]], [4, [B.VALUE_NOT_EXACT]],
    [5, [B.VALUE_NOT_EXACT]], [6, [B.VALUE_NOT_EXACT]], [7, [B.VALUE_NOT_EXACT]],
  ]);
  assert.deepEqual(plan.adds.map((a) => [a.weight, a.type, a.rowText]), [[12, 4, '        12.0000      4.00000'], [0, 0, '       0.000000     0.000000']]);
  assert.deepEqual([rigidFieldText(5e-13, 15), rigidFieldText(0, 15), rigidFieldText(null, 15), rigidFieldText('3', 13)], [null, '       0.000000', null, null]);
  // TARGET's last RIGID row with a third field: a new row would carry it, so no rigid is added (a removal still goes).
  const rows = rigidRows(EF05), at = EF05.indexOf('\n' + rows[210] + '\n#$ EXPJT') + 1;
  const tail = await intake(EF05.slice(0, at) + rows[210] + '      9.00000' + EF05.slice(at + rows[210].length));
  const pt = buildCiiWriter2RigidPlan({ targetDocument: tail, adds: ADDS, removes: [{ parsedElementIndex: 1 }] });
  assert.deepEqual(pt.refused.map((r) => r.blockers), [[B.TEMPLATE_NOT_TWO_FIELDS], [B.TEMPLATE_NOT_TWO_FIELDS]]);
  assert.deepEqual([pt.ready, pt.adds.length, pt.removes.map((r) => r.pointer)], [true, 0, [1]]);
});

test('plan: whole-file refusals: not v11, CONTROL count, its layout, pointers not one per row, no row to copy', async () => {
  const d = await doc();
  const all = (p) => p.refused.every((r) => r.blockers.length && p.blockers.every((b) => r.blockers.includes(b)));
  const v14 = await intake(EF05.replace('5.00000      11.0000', '5.00000      14.0000'));
  const p14 = buildCiiWriter2RigidPlan({ targetDocument: v14, adds: ADDS });
  assert.deepEqual([p14.ready, p14.blockers.includes(B.V11_REQUIRED), p14.adds.length, all(p14)], [false, true, 0, true]);
  const row2 = controlRow2(EF05);
  const wrong = await intake(EF05.replace(row2, row2.slice(0, 15) + i13(210) + row2.slice(28)));
  assert.deepEqual(buildCiiWriter2RigidPlan({ targetDocument: wrong, adds: ADDS }).blockers, [B.CONTROL_MISMATCH]);
  const zeros = await intake(EF05.replace(row2, row2.slice(0, 15) + '0000000000211' + row2.slice(28)));
  assert.deepEqual(buildCiiWriter2RigidPlan({ targetDocument: zeros, adds: ADDS }).blockers, [B.CONTROL_LAYOUT]);
  assert.throws(() => applyCiiWriter2Rigid({ targetDocument: zeros, adds: ADDS }), /CII_WRITER_2_RIGID_BLOCKED:RIGID_E3_CONTROL_COUNT_NOT_RIGHT_JUSTIFIED/);
  // Element 19 made to point at row 1 too: two elements on one row, none on row 2.
  const f = rigidPointerCustody(d).find((c) => c.parsedElementIndex === 19).pointerField;
  const shared = await intake(EF05.slice(0, f.byteStart) + i13(1) + EF05.slice(f.byteEnd));
  assert.deepEqual(buildCiiWriter2RigidPlan({ targetDocument: shared, adds: ADDS }).blockers, [B.POINTERS_NOT_ONE_PER_ROW]);
  // The last RIGID row cut short: no row whose layout a new row can copy (a removal alone still goes).
  const rows = rigidRows(EF05), at = EF05.indexOf('\n' + rows[210] + '\n#$ EXPJT') + 1;
  const short = await intake(EF05.slice(0, at) + rows[210].slice(0, 15) + EF05.slice(at + rows[210].length));
  const ps = buildCiiWriter2RigidPlan({ targetDocument: short, adds: ADDS, removes: [{ parsedElementIndex: 1 }] });
  assert.deepEqual(ps.refused.map((r) => r.blockers), [[B.TEMPLATE_REQUIRED], [B.TEMPLATE_REQUIRED]]);
  assert.deepEqual(ps.removes.map((r) => r.pointer), [1]);
});

test('write: CONTROL, 213 pointers, one row out, two rows appended; nothing else; validator PASS; read again', async () => {
  const d = await doc();
  const { w, after, v } = await written(d, ADDS, [{ parsedElementIndex: 1 }]);
  assert.equal(v.status, 'PASS', v.failures.join('; '));
  assert.deepEqual([v.added, v.removed, v.pointersMoved], [2, 1, 213]);
  assert.deepEqual(kinds(w), { [K.CONTROL]: 1, [K.POINTER]: 213, [K.ROW_REMOVED]: 1, [K.ROWS_APPENDED]: 1 });
  assert.equal(w.byteLengthAfter - w.byteLengthBefore, 2 * 29 - 29);
  const nt = w.byteString;
  assert.equal(controlRow2(nt), controlRow2(EF05).slice(0, 15) + i13(212) + controlRow2(EF05).slice(28));
  assert.deepEqual(rigidRows(nt), [...rigidRows(EF05).slice(1), '        250.000      2.00000', '       0.500000     0.000000']);
  // Every line outside CONTROL row 2, the pointer rows and RIGID is the same.
  const a = lines(EF05), b = lines(nt), s = a.indexOf('#$ RIGID');
  assert.deepEqual(a.slice(s + 212), b.slice(s + 213));
  const differ = a.slice(0, s).map((x, i) => (x === b[i] ? null : i)).filter((i) => i !== null);
  assert.equal(differ.length, 214);
  assert.ok(differ.every((i) => a[i].slice(0, 15) === b[i].slice(0, 15) && a[i].slice(28) === b[i].slice(28)));
  // Read again by the engine: pointers and values element by element.
  assert.equal(after.summary.rigidRecordCount, 212);
  const el = (i) => after.auxiliaryEvidence.elements[Object.keys(after.auxiliaryEvidence.elements).find((k) => after.auxiliaryEvidence.elements[k].parsedElementIndex === i)];
  assert.deepEqual([0, 2, 1, 19, 615].map((i) => Number(el(i).pointers.rigid)), [211, 212, 0, 1, 210]);
  assert.deepEqual(el(0).rigidRecord.rawFields.map(Number), [250, 2]);
  assert.deepEqual(el(2).rigidRecord.rawFields.map(Number), [0.5, 0]);
  assert.equal(byPointer(after, 1).parsedElementIndex, 19);
});

test('write: as many added as removed keeps CONTROL (no change of it); removing the last rigid moves one pointer', async () => {
  const d = await doc();
  const same = await written(d, ADDS, [{ parsedElementIndex: 1 }, { parsedElementIndex: 615 }]);
  assert.equal(same.v.status, 'PASS', same.v.failures.join('; '));
  assert.equal(kinds(same.w)[K.CONTROL], undefined);
  assert.equal(controlRow2(same.w.byteString), controlRow2(EF05));
  assert.equal(same.after.summary.rigidRecordCount, 211);
  const last = await written(d, [], [{ parsedElementIndex: 615 }]);
  assert.equal(last.v.status, 'PASS', last.v.failures.join('; '));
  assert.deepEqual(kinds(last.w), { [K.CONTROL]: 1, [K.POINTER]: 1, [K.ROW_REMOVED]: 1 });
  const add = await written(d, [ADDS[0]], []);
  assert.equal(add.v.status, 'PASS', add.v.failures.join('; '));
  assert.deepEqual(kinds(add.w), { [K.CONTROL]: 1, [K.POINTER]: 1, [K.ROWS_APPENDED]: 1 });
});

test('write: BM2 (another file CAESAR II wrote): adds and removes, validator PASS', async () => {
  const d = await intake(BM2);
  const els = elements(d);
  const plain = els.filter((e) => !Number(e.pointers.rigid) && !Number(e.pointers.bend)).slice(0, 2);
  const rig = els.filter((e) => Number(e.pointers.rigid) > 0);
  const { w, v, after } = await written(d, plain.map((e, i) => ({ parsedElementIndex: e.parsedElementIndex, weight: 10 * (i + 1), type: 1 })),
    [rig[0], rig[Math.floor(rig.length / 2)], rig[rig.length - 1]].map((e) => ({ parsedElementIndex: e.parsedElementIndex })));
  assert.equal(v.status, 'PASS', v.failures.join('; '));
  assert.equal(after.summary.rigidRecordCount, d.summary.rigidRecordCount - 1);
  assert.equal(w.plan.rowCountBefore, rig.length);
});

test('writer: refuses a TARGET whose sha is not its intake\'s, and a plan that is not ready', async () => {
  const d = await doc();
  assert.throws(() => applyCiiWriter2Rigid({ targetDocument: { ...d, contentSha256: 'a'.repeat(64) }, adds: ADDS }), /CII_WRITER_2_RIGID_TARGET0_SHA256_MISMATCH/);
  assert.throws(() => applyCiiWriter2Rigid({ targetDocument: d, adds: [{ parsedElementIndex: 1, weight: 1, type: 1 }] }), /CII_WRITER_2_RIGID_BLOCKED/);
});

test('validator: each stray byte fails it (RIGID row, CONTROL, a pointer, a line elsewhere, a line ending, the writer\'s lists)', async () => {
  const d = await doc();
  const { w } = await written(d, ADDS, [{ parsedElementIndex: 1 }]);
  const t = w.byteString, swap = (at, c) => t.slice(0, at) + c + t.slice(at + 1);
  const rigidAt = t.indexOf('#$ RIGID') + 9;
  const failures = async (text) => (await validated(d, w, text)).failures;
  // A kept RIGID row changed.
  assert.ok((await failures(swap(rigidAt + 7, '1'))).some((x) => /RIGID row 1 is not TARGET's/.test(x)));
  // A new row's value changed.
  const newRow = t.indexOf('        250.000      2.00000');
  assert.ok((await failures(swap(newRow + 8, '3'))).some((x) => /new RIGID row 211/.test(x)));
  // The new row's line ending: CRLF where TARGET has LF.
  assert.ok((await failures(t.slice(0, newRow + 28) + '\r' + t.slice(newRow + 28))).length);
  // CONTROL left at 211.
  const c = t.split('\n'), ci = c.indexOf('#$ CONTROL') + 2;
  c[ci] = c[ci].slice(0, 15) + i13(211) + c[ci].slice(28);
  assert.ok((await failures(c.join('\n'))).some((x) => /^line 65 should have changed$/.test(x)));
  // A rigid pointer left where it was (element 615 still 211), and a byte in a line that must not change (the title).
  const f = rigidPointerCustody(await intake(t)).find((x) => x.parsedElementIndex === 615).pointerField;
  assert.ok((await failures(t.slice(0, f.byteStart) + i13(211) + t.slice(f.byteEnd))).length);
  assert.ok((await failures(swap(t.indexOf('#$ VERSION') + 20, 'Z'))).some((x) => /changed/.test(x)));
  // A byte in the first line after the RIGID section.
  const expjt = t.indexOf('#$ EXPJT\n') + 9;
  assert.ok((await failures(swap(expjt + 3, t[expjt + 3] === '1' ? '2' : '1'))).some((x) => /after RIGID changed/.test(x)));
  // The writer's own lists: a result that claims another element was added does not hold on TARGET.
  const other = { ...w, plan: { ...w.plan, adds: [{ ...w.plan.adds[0], parsedElementIndex: 3 }, w.plan.adds[1]] } };
  assert.equal(validateCiiWriter2Rigid({ before: d, after: await intake(t), writerResult: other }).status, 'FAIL');
  assert.equal(strip(w.plan.adds).length, 2);
});
