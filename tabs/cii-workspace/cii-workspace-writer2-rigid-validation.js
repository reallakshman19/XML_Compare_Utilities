/* Writer 2, RIGID add and delete: the validator (engine change E3, CIIFR M4d). Separate from the writer and blind to its byte
 * list: it plans again from TARGET and the writer's element lists (so it checks the file against the writer's lists; the
 * caller checks those lists against what it asked for), works out every element's new rigid pointer itself (not from the
 * plan), then compares TARGET and the new file line by line and re-reads both. The new file must be TARGET with exactly: the RIGID rows of the rigids removed taken out (the others the same
 * lines, in the same order), one new row per rigid added after them (the planned text and TARGET's last RIGID row's line
 * ending); the CONTROL rigid count (row 2, field 2) moved from N to N + added - removed; and the rigid pointer field (ELEMENTS
 * row 13, field 2) of exactly the planned elements moved as planned. Every other line is the same text with the same line
 * ending. Read again: every element has its planned rigid pointer and every other pointer it had; an element added holds the
 * planned weight and type; every other rigid holds its own row's values (by element, not by pointer); the intake's record
 * counts are TARGET's, the rigid record count moved by added - removed. */
import { deepFreeze } from './cii-workspace-contracts.js';
import { sha256CiiByteString } from './cii-workspace-byte-sha256.js';
import { buildCiiWriter2RigidPlan, rigidSectionEnvelope } from './cii-workspace-writer2-rigid-plan.js';

export const CII_WRITER_2_RIGID_VALIDATION_SCHEMA = 'CIIWorkspaceWriter2RigidValidation.v1';

const FIELD_START = 15; // field 2 of the 6-field row (widths 15, 13, 13, 13, 13, 13)
const FIELD_END = 28;
const OTHER_POINTERS = Object.freeze(['bend', 'restraint', 'sifTee', 'nodeName', 'reducer']);

function markerName(value) {
  const match = String(value ?? '').match(/^\s*#\$\s*(.*?)\s*$/);
  return match ? match[1].trim().toUpperCase() : null;
}
const masked = (text) => text.slice(0, FIELD_START) + '#'.repeat(FIELD_END - FIELD_START) + text.slice(FIELD_END);
const fieldOf = (text) => text.slice(FIELD_START, FIELD_END);
const sameLine = (a, b) => a.text === b.text && a.lineEnding === b.lineEnding;
const entries = (document) => Object.entries(document?.summary || {})
  .filter(([k, v]) => k === 'version' || (/Count$/.test(k) && typeof v === 'number')).sort(([a], [b]) => a.localeCompare(b));
const sameNumber = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(1e-12, Math.abs(b) * 1e-12);

/**
 * input: { before (TARGET intake), after (intake of the new file), writerResult (applyCiiWriter2Rigid) }.
 * output: { schema, status 'PASS' | 'FAIL', failures: [text], added, removed, pointersMoved }.
 */
export function validateCiiWriter2Rigid({ before, after, writerResult }) {
  const failures = [];
  const fail = (text) => { failures.push(text); };
  const done = (extra) => deepFreeze({ schema: CII_WRITER_2_RIGID_VALIDATION_SCHEMA, status: failures.length ? 'FAIL' : 'PASS', failures, ...extra });
  const B = before?.physicalFile, A = after?.physicalFile;
  if (!B || !A) { fail('files required'); return done({ added: 0, removed: 0, pointersMoved: 0 }); }
  if (sha256CiiByteString(B.originalByteString) !== before.contentSha256) fail('TARGET sha256 is not the intake\'s');
  if (writerResult?.target0?.contentSha256 !== before.contentSha256) fail('the writer wrote another TARGET');
  if (sha256CiiByteString(A.originalByteString) !== after.contentSha256 || writerResult?.sha256 !== after.contentSha256) fail('new file sha256 is not the writer\'s');
  // The plan again, from TARGET and the writer's lists: what the new file must hold.
  const wp = writerResult?.plan || {};
  const plan = buildCiiWriter2RigidPlan({ targetDocument: before,
    adds: (wp.adds || []).map((a) => ({ parsedElementIndex: a.parsedElementIndex, weight: a.weight, type: a.type })),
    removes: (wp.removes || []).map((r) => ({ parsedElementIndex: r.parsedElementIndex })) });
  if (!plan.ready || plan.adds.length !== (wp.adds || []).length || plan.removes.length !== (wp.removes || []).length || plan.refused.length) {
    fail('the plan does not hold on TARGET');
  }
  const N = plan.rowCountBefore, n = plan.adds.length - plan.removes.length;
  const moves = new Map(plan.moves.map((m) => [m.parsedElementIndex, m]));
  // Each element's new rigid pointer, worked out here from TARGET's pointers and the writer's lists (review round 1, N3): a
  // removed rigid 0; another rigid its pointer less the rows removed below it; an added one N - removed + its rank in element
  // order; a plain element 0. The plan must say the same for every element.
  const byIndexB = new Map(Object.values(before?.auxiliaryEvidence?.elements || {}).map((e) => [Number(e.parsedElementIndex), e]));
  const pointerB = (index) => Number(byIndexB.get(index)?.pointers?.rigid || 0);
  const removedPointers = [...new Set((wp.removes || []).map((r) => pointerB(Number(r.parsedElementIndex))))].filter((p) => p > 0);
  const addRank = new Map([...new Set((wp.adds || []).map((a) => Number(a.parsedElementIndex)))].sort((a, b) => a - b).map((i, k) => [i, k + 1]));
  const workedOut = (index) => {
    const p = pointerB(index);
    if (addRank.has(index)) return N - removedPointers.length + addRank.get(index);
    if (p <= 0 || removedPointers.includes(p)) return 0;
    return p - removedPointers.filter((q) => q < p).length;
  };
  for (const [index, e] of byIndexB) {
    const planned = moves.has(index) ? moves.get(index).newPointer : pointerB(index);
    if (planned !== workedOut(index)) fail('element ' + e.from + '-' + e.to + ' rigid pointer planned ' + planned + ', worked out ' + workedOut(index));
  }
  const eB = rigidSectionEnvelope(B), eA = rigidSectionEnvelope(A);
  const elementsAt = (file) => file.lines.findIndex((l) => markerName(l.text) === 'ELEMENTS');
  if (!eB || !eA) fail('RIGID section missing or not clean');
  else {
    const iB = B.lines.indexOf(eB.marker), iA = A.lines.indexOf(eA.marker);
    if (iA !== iB || elementsAt(B) < 0 || elementsAt(B) > iB) fail('RIGID section moved, or ELEMENTS is not before it');
    if (eA.rows.length - eB.rows.length !== n || A.lines.length - B.lines.length !== n) fail('RIGID rows ' + eB.rows.length + ' -> ' + eA.rows.length + ', planned ' + (N + n));
    // Lines before RIGID: the same, except CONTROL row 2 and the moved pointers' rows (field 2 only, as planned).
    const controlB = B.lines.findIndex((l) => markerName(l.text) === 'CONTROL') + 2;
    const pointerRows = new Map();
    for (const m of plan.moves) {
      const i = B.lines.findIndex((l) => Number(l.byteStart) <= m.pointerField.byteStart && m.pointerField.byteEnd <= Number(l.bodyByteEnd));
      pointerRows.set(i, m);
    }
    for (let i = 0; i < iB; i += 1) {
      const b = B.lines[i], a = A.lines[i];
      if (!a) { fail('line ' + (i + 1) + ' missing'); break; }
      // (As many added as removed: the CONTROL count stays.)
      const controlMoves = i === controlB && n !== 0;
      if (sameLine(a, b)) { if (pointerRows.has(i) || controlMoves) fail('line ' + (i + 1) + ' should have changed'); continue; }
      const m = pointerRows.get(i);
      if (!controlMoves && !m) { fail('line ' + (i + 1) + ' changed'); continue; }
      const [from, to] = controlMoves ? [N, N + n] : [m.oldPointer, m.newPointer];
      if (masked(a.text) !== masked(b.text) || a.lineEnding !== b.lineEnding) fail('line ' + (i + 1) + ' changed outside field 2');
      if (fieldOf(b.text) !== String(from).padStart(13, ' ') || fieldOf(a.text) !== String(to).padStart(13, ' ')) {
        fail('line ' + (i + 1) + ' field 2 ' + fieldOf(b.text).trim() + ' -> ' + fieldOf(a.text).trim() + ', planned ' + from + ' -> ' + to);
      }
    }
    if (!A.lines[iA] || !sameLine(A.lines[iA], B.lines[iB])) fail('RIGID marker line changed');
    // RIGID: TARGET's rows less those removed, in order, then the new rows.
    const gone = new Set(plan.removes.map((r) => r.pointer - 1));
    const keptRows = eB.rows.filter((_, r) => !gone.has(r));
    for (let r = 0; r < keptRows.length; r += 1) if (!eA.rows[r] || !sameLine(eA.rows[r], keptRows[r])) { fail('RIGID row ' + (r + 1) + ' is not TARGET\'s'); break; }
    const ending = { '\r\n': 'CRLF', '\n': 'LF', '\r': 'CR' }[plan.template?.lineEnding] || null;
    plan.adds.forEach((add, k) => {
      const row = eA.rows[keptRows.length + k];
      if (!row || row.text !== add.rowText || row.lineEnding !== ending) fail('new RIGID row ' + (keptRows.length + k + 1) + ' is not the planned row');
    });
    // Lines after RIGID: the same, shifted.
    for (let i = iB + 1 + eB.rows.length; i < B.lines.length; i += 1) {
      if (!A.lines[i + n] || !sameLine(A.lines[i + n], B.lines[i])) { fail('line ' + (i + 1) + ' after RIGID changed'); break; }
    }
  }
  // The re-read, element by element: the planned rigid pointer, every other pointer as it was, each rigid's own values.
  const elB = before?.auxiliaryEvidence?.elements || {}, elA = after?.auxiliaryEvidence?.elements || {};
  const added = new Map(plan.adds.map((a) => [a.parsedElementIndex, a]));
  if (Object.keys(elA).length !== Object.keys(elB).length) fail('element count changed');
  for (const [key, e] of Object.entries(elB)) {
    const a = elA[key], index = Number(e.parsedElementIndex);
    if (!a || a.from !== e.from || a.to !== e.to) { fail('element ' + e.from + '-' + e.to + ' not read again'); continue; }
    const want = workedOut(index);
    if (Number(a.pointers?.rigid || 0) !== want) fail('element ' + e.from + '-' + e.to + ' rigid pointer ' + (a.pointers?.rigid || 0) + ', planned ' + want);
    for (const k of OTHER_POINTERS) if (Number(a.pointers?.[k] || 0) !== Number(e.pointers?.[k] || 0)) fail('element ' + e.from + '-' + e.to + ' ' + k + ' pointer moved');
    const values = a.rigidRecord?.rawFields || null;
    if (added.has(index)) {
      const p = added.get(index);
      // Exactly two values (review round 1, N1): the planned weight and type, nothing carried from another row.
      if (!values || values.length !== 2 || !sameNumber(Number(values[0]), p.weight) || !sameNumber(Number(values[1]), p.type)) fail('element ' + e.from + '-' + e.to + ' new rigid values');
    } else if (want > 0 && JSON.stringify(values) !== JSON.stringify(e.rigidRecord?.rawFields || null)) {
      fail('element ' + e.from + '-' + e.to + ' rigid values changed');
    }
  }
  const countsB = entries(before).map(([k, v]) => [k, k === 'rigidRecordCount' ? v + n : v]);
  if (JSON.stringify(entries(after)) !== JSON.stringify(countsB)) fail('intake record counts not as planned');
  return done({ added: plan.adds.length, removed: plan.removes.length, pointersMoved: plan.moves.length });
}
