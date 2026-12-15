// CIIFR Compare & Transfer M4e: elements TARGET split into pieces (concept note Rev 4.3 §5.6). Element-wide values are
// compared and written per piece; the pieces must add up to the element, be of one OD and keep its direction; end data
// (rigids, SIF & tees, bends, reducers, flanges, allowables) is held. Splits are made by the generator (SPLIT_ELEMENT), checked
// here against the file itself (lines, CONTROL, RRMAT), outside the code under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planTransfer, writeTransfer, proveTransfer, NOT_TRANSFERRED, TRANSFER_FAMILIES } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { transferTickable } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { REASON_TEXT } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const EF05 = text('fixtures/uxml-v2-transfer/EF05-on/step10.cii');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const latin1 = (b) => Buffer.from(b).toString('latin1');
const ALL = [...TRANSFER_FAMILIES];
const field = (element, row, f, value) => ({ kind: 'ELEMENT_FIELD', element, row, field: f, value });
const edited = (t, edits) => makeSyntheticPair(t, edits).text;
const split = (element, at, nodes) => ({ kind: 'SPLIT_ELEMENT', element, at, nodes });
// T1 (row 1 field 3), P1 (row 3 field 0) and wall (row 1 field 0) of one element: SOURCE's values for the transfer.
const values = (element) => [field(element, 1, 3, 177), field(element, 3, 0, 21.5), field(element, 1, 0, 9.5)];
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);

function setup(sourceText, targetText) {
  const sb = bytes(sourceText), tb = bytes(targetText);
  const S = readCiiForMap({ text: sourceText, name: 'S.cii', sha256: sha(sb), side: 'SOURCE' });
  const T = readCiiForMap({ text: targetText, name: 'T.cii', sha256: sha(tb), side: 'TARGET' });
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  return { map, sb, tb, input: { map, source: { bytes: sb, name: 'model_A.cii' }, target: { bytes: tb, name: 'model_B.cii' } } };
}
async function report(sourceText, targetText) {
  const s = setup(sourceText, targetText);
  return { ...s, report: await buildCompareReport(s.input, { createdAt: 'T' }) };
}
async function transfer(sourceText, targetText, picks = { families: ALL }) {
  const s = setup(sourceText, targetText);
  return { ...s, result: await runTransfer(s.input, picks, { createdAt: 'T' }) };
}
// The element blocks as the file holds them (15 lines each), read here on their own.
function blocks(t) {
  const lines = t.split(/\r?\n/), at = lines.findIndex((l) => l.trim() === '#$ ELEMENTS') + 1;
  const end = lines.findIndex((l, i) => i >= at && l.startsWith('#$'));
  return Array.from({ length: (end - at) / 15 }, (_, e) => lines.slice(at + 15 * e, at + 15 * e + 15));
}
const num = (line, f) => Number(line.slice(2 + 13 * f, 15 + 13 * f));
const rowKey = (r) => [r.family, r.property, r.sourceKey, r.targetKey].join('|');
const pieceRows = (rows) => rows.filter((r) => /^split · piece/.test(r.mapStatus || '')).map((r) => [r.family, r.property, r.targetKey]);

// ---- The generator ----
test('generator: SPLIT_ELEMENT gives chained pieces, deltas in proportion, rows 1-11 copied, pointers on the last piece (allowables on the first)', () => {
  const t = edited(EF05, [split(3, [0.25, 0.75], [90000, 90010])]);
  const b0 = blocks(EF05), b1 = blocks(t);
  assert.equal(b1.length, b0.length + 2);
  const pieces = b1.slice(2, 5), el = b0[2];
  assert.deepEqual(pieces.map((p) => [num(p[0], 0), num(p[0], 1)]), [[39, 90000], [90000, 90010], [90010, 40]]);
  for (const f of [2, 3, 4]) {
    assert.ok(Math.abs(pieces.reduce((a, p) => a + num(p[0], f), 0) - num(el[0], f)) < 1e-6, 'delta ' + f);
    assert.ok(Math.abs(num(pieces[1][0], f) - 0.5 * num(el[0], f)) < 1e-6);
  }
  for (const p of pieces) {
    assert.equal(p[0].slice(2 + 13 * 5), el[0].slice(2 + 13 * 5), 'diameter');
    assert.deepEqual(p.slice(1, 12), el.slice(1, 12));
  }
  // Each pointer on exactly one piece: the allowables pointer (row 13 field 3) on the first, every other on the last.
  for (const r of [12, 13, 14]) for (let f = 0; f < 6; f++) {
    const owner = r === 13 && f === 3 ? 0 : 2;
    pieces.forEach((p, k) => assert.equal(num(p[r], f) || 0, k === owner ? num(el[r], f) || 0 : 0, 'piece ' + (k + 1) + ' row ' + r + ' field ' + f));
  }
  // An element with an allowables pointer keeps it on piece 1 (CAESAR carries it forward from there). No public element
  // has one on its own, so element 3 is given one here first (the generator reads pointer fields only).
  assert.equal(num(el[13], 3) || 0, 0);
  const ba = blocks(edited(EF05, [field(3, 13, 3, 7), split(3, [0.5], [90000])]));
  assert.deepEqual([num(ba[2][13], 3), num(ba[3][13], 3) || 0], [7, 0]);
  // Every other element block is byte-equal.
  assert.deepEqual([...b1.slice(0, 2), ...b1.slice(5)], [...b0.slice(0, 2), ...b0.slice(3)]);
  // CONTROL NUMELT and the RRMAT values (one per element, 6 a row; the pieces repeat the element's value).
  const control = (s) => Number(s.split(/\r?\n/)[s.split(/\r?\n/).findIndex((l) => l.trim() === '#$ CONTROL') + 1].slice(0, 15));
  assert.equal(control(t), control(EF05) + 2);
  const rrmat = (s, n) => {
    const lines = s.split(/\r?\n/), m = lines.findIndex((l) => l.trim() === '#$ MISCEL_1') + 1;
    return lines.slice(m, m + Math.ceil(n / 6)).flatMap((l) => l.slice(2).match(/.{13}/g));
  };
  const r0 = rrmat(EF05, b0.length), r1 = rrmat(t, b1.length);
  assert.deepEqual(r1, [...r0.slice(0, 3), r0[2], r0[2], ...r0.slice(3)]);
  assert.equal(edited(EF05, []), EF05);
});
test('generator: SPLIT_ELEMENT refuses a node in use, bad fractions and an element with a restraint block or node names', () => {
  assert.throws(() => edited(EF05, [split(3, [0.5], [40])]), /SYNTHETIC_SPLIT_NODE_IN_USE/);
  assert.throws(() => edited(EF05, [split(3, [0.5, 0.4], [90000, 90010])]), /SYNTHETIC_SPLIT_FRACTIONS/);
  assert.throws(() => edited(EF05, [split(3, [1], [90000])]), /SYNTHETIC_SPLIT_FRACTIONS/);
  // EF-05 element 40 points at a restraint block and at node names (D:/t/m4e-measure pointer-fill).
  assert.throws(() => edited(EF05, [split(40, [0.5], [90000])]), /SYNTHETIC_SPLIT_FROM_END_DATA:RESTRANT/);
  // (review round 1, N3) each refusal on its own: node names, displacements, forces, equipment (where a public file has one).
  for (const [t, r, f, name] of [[EF05, 13, 5, 'NODENAME'], [EF05, 12, 4, 'DISPLMNT'], [EF05, 12, 5, 'FORCMNT'], [RMS, 12, 4, 'DISPLMNT'],
    [RMS, 12, 5, 'FORCMNT'], [RMS, 14, 2, 'EQUIPMNT'], [EF05, 14, 2, 'EQUIPMNT']]) {
    const e = blocks(t).findIndex((b) => num(b[r], f) && !num(b[12], 3) && (name === 'NODENAME' || !num(b[13], 5))) + 1;
    if (e > 0) assert.throws(() => edited(t, [split(e, [0.5], [90000])]), new RegExp('SYNTHETIC_SPLIT_FROM_END_DATA:' + name), name);
    else assert.notEqual(name, 'NODENAME', 'EF-05 has node names without a restraint block');
  }
  // Each refused pointer made on a plain element here (the public files have no displacement, force or equipment element on
  // its own), so every refusal is checked whatever the files hold; the element without it splits.
  assert.equal(blocks(edited(EF05, [split(3, [0.5], [90000])])).length, blocks(EF05).length + 1);
  for (const [r, f, name] of [[12, 3, 'RESTRANT'], [13, 5, 'NODENAME'], [12, 4, 'DISPLMNT'], [12, 5, 'FORCMNT'], [14, 2, 'EQUIPMNT']]) {
    assert.throws(() => edited(EF05, [field(3, r, f, 1), split(3, [0.5], [90000])]), new RegExp('SYNTHETIC_SPLIT_FROM_END_DATA:' + name + '$'), name);
  }
});

// ---- The report ----
test('report: a split element is compared piece by piece (T1, P1, wall on each piece); one geometry row; not "Not compared"', async () => {
  const { map, report: r } = await report(edited(EF05, values(1)), edited(EF05, [split(1, [0.5], [90000])]));
  assert.deepEqual(map.counts.elements, { mapped: 615, reversed: 0, split: 1, merged: 0, ambiguous: 0, notMapped: 0 });
  assert.deepEqual(pieceRows(r.rows).sort(), [
    ['Pipe size and wall', 'Wall thickness', '10->90000'], ['Pipe size and wall', 'Wall thickness', '90000->30'],
    ['Process', 'P1', '10->90000'], ['Process', 'P1', '90000->30'], ['Process', 'T1', '10->90000'], ['Process', 'T1', '90000->30']]);
  const t1 = r.rows.find((x) => x.property === 'T1' && x.targetKey === '10->90000');
  assert.equal(t1.mapStatus, 'split · piece 1 of 2 · same place');
  assert.deepEqual([t1.sourceElement, t1.targetElement, t1.sourceValue], [1, 1, '177']);
  assert.equal(r.rows.find((x) => x.targetKey === '90000->30').targetElement, 2);
  assert.ok(!r.rows.some((x) => x.family === 'Not compared' && x.property === 'Element'));
  assert.ok(!r.rows.some((x) => x.family === 'Geometry'), 'the pieces add up: no geometry row is listed');
  // The unsplit pair compares one element's Process fields once; the split pair once more for piece 2, and one geometry row
  // for the element in place of the engine's own geometry rows of each piece.
  const one = await report(edited(EF05, values(1)), EF05);
  const perElement = one.report.counts.Process.compared / 616;
  assert.equal(r.counts.Process.compared, one.report.counts.Process.compared + perElement);
  const pipe = one.report.counts['Pipe size and wall'].compared;
  assert.equal(r.counts['Pipe size and wall'].compared, pipe + pipe / 616);
  assert.ok(Number.isFinite(r.comparedPropertyCount));
});
test('report: SIF, rigid and reducer on a split element are held once per family, with no false "only in SOURCE"', async () => {
  for (const [element, family] of [[3, 'SIF & tees'], [2, 'Rigids'], [1, 'Reducers']]) {
    const { report: r } = await report(EF05, edited(EF05, [split(element, [0.5], [90000])]));
    const held = r.rows.filter((x) => x.outcome === 'held');
    assert.deepEqual(held.map((x) => [x.family, x.property, x.sourceValue, x.targetValue]),
      [[family, family + ' on a split element', 'record', 'record on piece 2']], family);
    assert.match(held[0].sourceWitness, /^SPLIT_ELEMENT_END_DATA_HELD/);
    assert.ok(!r.rows.some((x) => /only in SOURCE|only in TARGET/.test(x.outcome) && x.family !== 'Not compared'), family);
    assert.ok(!r.rows.some((x) => x.family === 'Geometry'), family);
    assert.equal(r.counts[family].held, 1);
  }
});
test('report: a held row also when only TARGET has the record on a piece', async () => {
  const { report: r } = await report(edited(EF05, [{ kind: 'AUX_RECORD_DELETE', section: 'REDUCERS', element: 1 }]),
    edited(EF05, [split(1, [0.5], [90000])]));
  assert.deepEqual(r.rows.filter((x) => x.outcome === 'held').map((x) => [x.family, x.sourceValue, x.targetValue]),
    [['Reducers', 'no record', 'record on piece 2']]);
});
test('report: the compared total counts each piece\'s element-wide values and one geometry row, not the pieces\' other rows', async () => {
  // A plain element (no pointer in rows 12-14), so no record is compared on it in the unsplit pair.
  const plain = blocks(EF05).findIndex((b) => [12, 13, 14].every((r) => [0, 1, 2, 3, 4, 5].every((f) => !num(b[r], f)))) + 1;
  assert.ok(plain > 0);
  const s = edited(EF05, values(plain));
  const one = setup(s, EF05), context = await buildCompareContext(one.input);
  const unsplit = await buildCompareReport(one.input, { context, createdAt: 'T' });
  const own = new Set(context.correspondence.elementRows.filter((x) => x.evidence.sourceElement === plain).map((x) => x.correspondenceId));
  const comps = new Set((context.correspondence.componentRows || []).filter((c) => own.has(c.parentElementCorrespondenceId)).map((c) => c.correspondenceId));
  const mine = context.deltas.rows.filter((d) => d.identityKind !== 'NODE' && (own.has(d.correspondenceId) || comps.has(d.correspondenceId)));
  const pp = mine.filter((d) => ['PROCESS', 'PIPE_SIZE', 'WALL'].includes(d.category)).length;
  assert.ok(pp > 0 && mine.length > pp);
  const { report: r } = await report(s, edited(EF05, [split(plain, [0.5], [90000])]));
  assert.equal(r.comparedPropertyCount, unsplit.comparedPropertyCount - mine.length + 2 * pp + 2);
});
test('report: pieces of different OD, or a piece stored reversed, hold the whole element under "Not compared"', async () => {
  const od = await report(edited(EF05, values(1)), edited(EF05, [split(1, [0.5], [90000]), field(2, 0, 5, 300)]));
  const odRow = od.report.rows.filter((x) => x.family === 'Not compared' && x.property === 'Element');
  assert.deepEqual(odRow.map((x) => [x.sourceKey, x.targetKey, x.mapStatus]), [['10->30', '10->90000 + 90000->30', 'split']]);
  assert.match(odRow[0].sourceWitness, /^SPLIT_PIECES_SIZE_DIFFERS/);
  assert.deepEqual(pieceRows(od.report.rows), []);
  const rev = await report(edited(EF05, values(1)), edited(EF05, [split(1, [0.5], [90000]), { kind: 'REVERSE_ELEMENT', element: 2 }]));
  assert.equal(rev.map.elements[0].status, 'split');
  const revRow = rev.report.rows.filter((x) => x.family === 'Not compared' && x.property === 'Element');
  assert.match(revRow[0].sourceWitness, /^SPLIT_PIECE_REVERSED/);
  assert.deepEqual(pieceRows(rev.report.rows), []);
});
test('report: a piece vector that no longer adds up gives the one geometry row "Split pieces add up to the element"', async () => {
  const t = edited(EF05, [split(1, [0.5], [90000])]);
  // Piece 2 longer by 5 mm and the next element shorter by 5 mm: only node 30 moves, the rest of the model stays in place.
  const b = blocks(t), d = [2, 3, 4].find((f) => num(b[1][0], f) !== 0);
  const { report: r } = await report(EF05, edited(t, [field(2, 0, d, num(b[1][0], d) + 5), field(3, 0, d, num(b[2][0], d) - 5)]));
  const g = r.rows.filter((x) => x.property === 'Split pieces add up to the element');
  assert.deepEqual(g.map((x) => [x.sourceKey, x.targetKey, x.outcome, x.delta]), [['10->30', '10->90000 + 90000->30', 'changed', '5']]);
});
test('report: a dog-leg or an overshoot that still adds up gives "Split break points on the element" (review round 1, S1)', async () => {
  const t = edited(EF05, [split(1, [0.5], [90000])]);
  const b = blocks(t), d = [2, 3, 4].find((f) => num(b[0][0], f) === 0);
  // The break node 500 mm sideways: piece 1 +500, piece 2 -500 across the line.
  const kink = await report(EF05, edited(t, [field(1, 0, d, 500), field(2, 0, d, -500)]));
  const row = (r, p) => r.rows.filter((x) => x.property === p).map((x) => [x.targetKey, x.outcome, x.delta, x.targetValue]);
  assert.deepEqual(row(kink.report, 'Split pieces add up to the element'), []);
  assert.deepEqual(row(kink.report, 'Split break points on the element'), [['10->90000 + 90000->30', 'changed', '500', 'node 90000 500 mm off']]);
  // Piece 1 = 1.5 x the element, piece 2 = -0.5 x: on the line, past the TO end and back.
  const e = [2, 3, 4].map((f) => num(blocks(EF05)[0][0], f));
  const over = await report(EF05, edited(t, [2, 3, 4].flatMap((f, k) => [field(1, 0, f, 1.5 * e[k]), field(2, 0, f, -0.5 * e[k])])));
  const o = row(over.report, 'Split break points on the element');
  assert.deepEqual(o.map((x) => [x[0], x[1], x[3]]), [['10->90000 + 90000->30', 'changed', 'node 90000 ' + String(Number((0.5 * Math.hypot(...e)).toFixed(4))) + ' mm off, not in order']]);
  // A 2-piece split on the line in order gives none (every other test).
});
test('report and transfer: a piece shared by two split elements (a tee moved) holds both; the transfer goes on (review round 1, S2)', async () => {
  // EF-05: two elements from one node; the first is split at 90000, the second is moved to start at 90000.
  const b0 = blocks(EF05), els = b0.map((b, i) => ({ e: i + 1, from: num(b[0], 0), free: !num(b[12], 3) && !num(b[13], 5) && !num(b[12], 4) && !num(b[12], 5) && !num(b[14], 2) }));
  const A = els.find((x) => x.free && els.some((y) => y !== x && y.from === x.from)), B = els.find((y) => y !== A && y.from === A.from);
  const t1 = edited(EF05, [split(A.e, [0.5], [90000])]), bt = blocks(t1), Bn = B.e > A.e ? B.e + 1 : B.e;
  const t = edited(t1, [field(Bn, 0, 0, 90000), ...[2, 3, 4].map((f) => field(Bn, 0, f, num(bt[Bn - 1][0], f) - num(bt[A.e - 1][0], f)))]);
  const s = edited(EF05, [field(A.e, 1, 3, 177), field(B.e, 1, 3, 199)]);
  const { map, report: r } = await report(s, t);
  assert.equal(map.counts.elements.split, 2);
  assert.deepEqual(pieceRows(r.rows), []);
  const held = r.rows.filter((x) => x.family === 'Not compared' && x.property === 'Element');
  assert.deepEqual(held.map((x) => [x.mapStatus, x.splitHeld]), [['split', 'SPLIT_PIECE_SHARED'], ['split', 'SPLIT_PIECE_SHARED']]);
  const { result } = await transfer(s, t);
  assert.deepEqual(result.rows.filter((x) => x.family === 'Not compared' && x.property === 'Element').map((x) => x.reason),
    [NOT_TRANSFERRED.SPLIT_PIECE_SHARED, NOT_TRANSFERRED.SPLIT_PIECE_SHARED]);
  assert.match(REASON_TEXT.SPLIT_PIECE_SHARED, /also a piece of another split element/);
});
test('transfer: a split held whole is listed with its own code and words, not "no pair in the map" (review round 1, N1)', async () => {
  const { result } = await transfer(edited(EF05, values(1)), edited(EF05, [split(1, [0.5], [90000]), field(2, 0, 5, 300)]));
  assert.deepEqual(result.rows.filter((x) => x.family === 'Not compared' && x.property === 'Element').map((x) => [x.sourceKey, x.reason]),
    [['10->30', NOT_TRANSFERRED.SPLIT_PIECES_SIZE_DIFFERS]]);
  for (const code of ['SPLIT_PIECES_SIZE_DIFFERS', 'SPLIT_PIECE_REVERSED']) assert.match(REASON_TEXT[code], /split this element/);
});
test('transfer: a split with a restraint value and a rigid added in the same run: every stage writes, proof green (review round 1, N4)', async () => {
  const s = edited(EF05, [...values(1), { kind: 'SECTION_FIELD', section: 'RESTRANT', row: 0, field: 2, value: 1000000 }]);
  const t = edited(EF05, [{ kind: 'AUX_RECORD_DELETE', section: 'RIGID', element: 2 }, split(1, [0.5], [90000])]);
  const { result } = await transfer(s, t);
  const w = result.rows.filter((r) => r.state === 'WRITE');
  assert.equal(w.filter((r) => /^split · piece/.test(r.mapStatus || '')).length, 6);
  assert.ok(w.some((r) => r.family === 'Restraints'), 'the restraint value');
  assert.ok(w.some((r) => r.family === 'Rigids' && r.property === 'Rigid presence'), 'the rigid added');
  assert.deepEqual(failed(result.proof), []);
  assert.ok(result.proof.checks.some((c) => c.id === 'split' && c.ok));
});
test('report: merged elements (SOURCE split, TARGET not) are still listed under "Not compared"', async () => {
  const { map, report: r } = await report(edited(EF05, [split(1, [0.5], [90000])]), EF05);
  assert.equal(map.counts.elements.merged, 2);
  assert.deepEqual(r.rows.filter((x) => x.family === 'Not compared' && x.property === 'Element').map((x) => [x.sourceKey, x.mapStatus]),
    [['10->90000', 'merged'], ['90000->30', 'merged']]);
});

// ---- The transfer and its proof ----
test('transfer: T1, P1 and wall are written to both pieces, from SOURCE, and proved (pieces as before)', async () => {
  const { result, tb } = await transfer(edited(EF05, values(1)), edited(EF05, [split(1, [0.5], [90000])]));
  const written = result.rows.filter((r) => r.state === 'WRITE').map((r) => [r.property, r.targetKey]).sort();
  assert.deepEqual(written, [['P1', '10->90000'], ['P1', '90000->30'], ['T1', '10->90000'], ['T1', '90000->30'],
    ['Wall thickness', '10->90000'], ['Wall thickness', '90000->30']]);
  assert.deepEqual(failed(result.proof), []);
  assert.ok(result.proof.checks.some((c) => c.id === 'split' && c.ok && /Split elements: 1, the same pieces as before/.test(c.text)));
  const b = blocks(latin1(result.bytes)).slice(0, 2), b0 = blocks(latin1(tb)).slice(0, 2);
  for (const [i, p] of b.entries()) {
    assert.deepEqual([num(p[1], 3), num(p[3], 0), num(p[1], 0)], [177, 21.5, 9.5], 'piece ' + (i + 1));
    assert.deepEqual(p[0], b0[i][0]);
    assert.deepEqual(p.slice(12), b0[i].slice(12));
  }
});
test('transfer: a 3-piece split of RMS-BLOW-1 gets T1, P1 and wall on every piece, proved', async () => {
  const { result } = await transfer(edited(RMS, values(26)), edited(RMS, [split(26, [0.25, 0.75], [90000, 90010])]));
  assert.equal(result.rows.filter((r) => r.state === 'WRITE').length, 9);
  assert.deepEqual(failed(result.proof), []);
  for (const p of blocks(latin1(result.bytes)).slice(25, 28)) assert.deepEqual([num(p[1], 3), num(p[3], 0), num(p[1], 0)], [177, 21.5, 9.5]);
});
test('transfer: one piece unticked keeps its values; the other piece is written and proved', async () => {
  const s = edited(EF05, values(1)), t = edited(EF05, [split(1, [0.5], [90000])]);
  const dry = await transfer(s, t, { families: ALL, tick: [] });
  const tick = dry.result.rows.filter((r) => /piece 1 of 2/.test(r.mapStatus || '')).map((r) => r.key);
  assert.equal(tick.length, 3);
  const { result, tb } = await transfer(s, t, { families: ALL, tick });
  assert.deepEqual(result.rows.filter((r) => r.state === 'WRITE').map((r) => r.targetKey), ['10->90000', '10->90000', '10->90000']);
  assert.ok(result.rows.filter((r) => /piece 2 of 2/.test(r.mapStatus || '')).every((r) => r.reason === NOT_TRANSFERRED.UNTICKED));
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual(blocks(latin1(result.bytes))[1], blocks(latin1(tb))[1]);
});
test('transfer: OD is compared on each piece but not written; held end data is listed with its own reason and words', async () => {
  const { result } = await transfer(edited(EF05, [field(3, 0, 5, 230)]), edited(EF05, [split(3, [0.5], [90000])]));
  const od = result.rows.filter((r) => r.property === 'OD');
  assert.deepEqual(od.map((r) => [r.targetKey, r.state, r.reason]).sort((a, b) => a[0].localeCompare(b[0])),
    [['39->90000', 'NOT_TRANSFERRED', NOT_TRANSFERRED.SPLIT_PIECE_OD_NOT_WRITTEN], ['90000->40', 'NOT_TRANSFERRED', NOT_TRANSFERRED.SPLIT_PIECE_OD_NOT_WRITTEN]]);
  assert.ok(od.every((r) => !transferTickable(r)));
  const sif = result.rows.filter((r) => r.family === 'SIF & tees');
  assert.deepEqual(sif.map((r) => [r.state, r.reason]), [['NOT_TRANSFERRED', NOT_TRANSFERRED.SPLIT_ELEMENT_END_DATA_HELD]]);
  assert.ok(!transferTickable(sif[0]));
  for (const code of ['SPLIT_ELEMENT_END_DATA_HELD', 'SPLIT_PIECE_OD_NOT_WRITTEN']) assert.match(REASON_TEXT[code], /split this element into pieces/);
  assert.equal(result.rows.filter((r) => r.state === 'WRITE').length, 0);
});
async function writtenSplit() {
  const { input, sb, tb } = setup(edited(EF05, values(1)), edited(EF05, [split(1, [0.5], [90000])]));
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const planned = planTransfer(context, report, { families: ALL });
  const written = await writeTransfer(context, planned, tb, { source: 'a.cii', target: 'b.cii' });
  return { context, report, planned, written, sourceBytes: sb.slice(), targetBytes: tb.slice() };
}
test('proof: piece 2 put back to TARGET\'s T1 fails the re-compare on that piece alone', async () => {
  const run = await writtenSplit();
  assert.deepEqual(failed(await proveTransfer(run)), []);
  const back = bytes(edited(latin1(run.written.bytes), [field(2, 1, 3, 120)]));
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: back } });
  assert.ok(failed(proof).includes('recompare'));
  assert.deepEqual(proof.notSame.map((k) => k.split('|').slice(0, 4).join('|')), ['Process|T1|10->30|90000->30']);
});
test('proof: a piece split again in the new file fails "split" (SPLIT_PIECE_NOT_AS_PLANNED); a piece vector changed fails bytes', async () => {
  const run = await writtenSplit();
  const again = bytes(edited(latin1(run.written.bytes), [split(2, [0.5], [90020])]));
  const proof = await proveTransfer({ ...run, written: { ...run.written, bytes: again } });
  assert.ok(failed(proof).includes('split'), failed(proof).join());
  assert.match(proof.checks.find((c) => c.id === 'split').text, /SPLIT_PIECE_NOT_AS_PLANNED/);
  // Piece 2 longer by 5 mm, the next element shorter by 5 mm (only node 30 moves).
  const b = blocks(latin1(run.written.bytes)), d = [2, 3, 4].find((f) => num(b[1][0], f) !== 0);
  const moved = bytes(edited(latin1(run.written.bytes), [field(2, 0, d, num(b[1][0], d) + 5), field(3, 0, d, num(b[2][0], d) - 5)]));
  const proof2 = await proveTransfer({ ...run, written: { ...run.written, bytes: moved } });
  assert.ok(failed(proof2).includes('bytes'), failed(proof2).join());
  assert.ok(proof2.newlyDifferent.some((k) => k.startsWith('Geometry|Split pieces add up to the element')), proof2.newlyDifferent.join());
});
