/* Writer 2, restraint block APPEND: the validator (engine change E2, CIIFR M4c). Separate from the writer and blind to its
 * byte list: it compares the TARGET and the new file line by line and re-reads both. The new file must be the TARGET with
 * exactly: n x 24 rows added after the last RESTRANT row, each new block six copies of TARGET's first clean empty slot;
 * the CONTROL restraint block count (row 2, field 4) raised from N to N + n; and the restraint pointer field (ELEMENTS row
 * 13, field 4) of each planned owner element raised from 0 to its block N + 1 ... N + n. Every other line is the same
 * text with the same line ending; the intake's record counts and restraint records are unchanged (new blocks are empty). */
import { deepFreeze } from './cii-workspace-contracts.js';
import { sha256CiiByteString } from './cii-workspace-byte-sha256.js';
import { ciiPhysicalSectionRows } from './cii-workspace-physical-file.js';
import {
  buildCiiWriter2RestraintBlockAppendPlan, restraintSectionEnvelope, cleanEmptySlotRows,
} from './cii-workspace-writer2-restraint-block-append-plan.js';

export const CII_WRITER_2_RESTRAINT_BLOCK_APPEND_VALIDATION_SCHEMA = 'CIIWorkspaceWriter2RestraintBlockAppendValidation.v1';

const FIELD_START = 41; // field 4 of the 6-field row (widths 15, 13, 13, 13, 13, 13)
const FIELD_END = 54;
const BLOCK_ROWS = 24;
const SLOT_ROWS = 4;

function markerName(value) {
  const match = String(value ?? '').match(/^\s*#\$\s*(.*?)\s*$/);
  return match ? match[1].trim().toUpperCase() : null;
}
const masked = (text) => text.slice(0, FIELD_START) + '#'.repeat(FIELD_END - FIELD_START) + text.slice(FIELD_END);
const fieldOf = (text) => text.slice(FIELD_START, FIELD_END).trim();
const sameLine = (a, b) => a.text === b.text && a.lineEnding === b.lineEnding;
const counts = (document) => JSON.stringify(Object.entries(document?.summary || {})
  .filter(([k, v]) => k === 'version' || (/Count$/.test(k) && typeof v === 'number')).sort(([a], [b]) => a.localeCompare(b)));
const recordsByNode = (document) => JSON.stringify(Object.entries(document?.auxiliaryEvidence?.restraints?.byNode || {})
  .map(([node, list]) => [node, list.length]).sort(([a], [b]) => Number(a) - Number(b)));
function elementPointerRow(physicalFile, parsedElementIndex) {
  return ciiPhysicalSectionRows(physicalFile, 'ELEMENTS')[parsedElementIndex * 15 + 12] || null;
}

/**
 * input: { before (TARGET intake), after (intake of the new file), writerResult (applyCiiWriter2RestraintBlockAppend) }.
 * output: { schema, status 'PASS' | 'FAIL', failures: [text], blocks: n, rowsAdded }.
 */
export function validateCiiWriter2RestraintBlockAppend({ before, after, writerResult }) {
  const failures = [];
  const fail = (text) => { failures.push(text); };
  const B = before?.physicalFile, A = after?.physicalFile;
  if (!B || !A) return deepFreeze({ schema: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_VALIDATION_SCHEMA, status: 'FAIL', failures: ['files required'], blocks: 0, rowsAdded: 0 });
  if (sha256CiiByteString(B.originalByteString) !== before.contentSha256) fail('TARGET sha256 is not the intake\'s');
  if (writerResult?.target0?.contentSha256 !== before.contentSha256) fail('the writer wrote another TARGET');
  if (sha256CiiByteString(A.originalByteString) !== after.contentSha256 || writerResult?.sha256 !== after.contentSha256) fail('new file sha256 is not the writer\'s');
  // The plan again, from TARGET and the writer's node list: the blocks the new file must have.
  const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: before, targetNodes: (writerResult?.plan?.blocks || []).map((b) => b.targetNode) });
  const n = plan.ready ? plan.blocks.length : 0;
  if (!plan.ready || n !== (writerResult?.plan?.blocks || []).length) fail('the plan does not hold on TARGET');
  const N = plan.blockCountBefore;
  const owners = new Map(plan.blocks.map((b) => [b.owner.parsedElementIndex, b.pointer]));
  const eB = restraintSectionEnvelope(B), eA = restraintSectionEnvelope(A);
  if (!eB || !eA) fail('RESTRANT section missing or not clean');
  else {
    const iB = B.lines.indexOf(eB.marker), iA = A.lines.indexOf(eA.marker);
    const rowsAdded = eA.rows.length - eB.rows.length;
    if (rowsAdded !== n * BLOCK_ROWS) fail('RESTRANT rows added ' + rowsAdded + ', planned ' + n * BLOCK_ROWS);
    if (iA !== iB || A.lines.length - B.lines.length !== rowsAdded) fail('lines outside RESTRANT added or removed');
    // Lines before RESTRANT: the same, except CONTROL row 2 and the owners' pointer rows (field 4 only, as planned).
    const controlB = B.lines.findIndex((l) => markerName(l.text) === 'CONTROL') + 2;
    const pointerRows = new Map([...owners].map(([index, pointer]) => [B.lines.indexOf(elementPointerRow(B, index)), pointer]));
    for (let i = 0; i < Math.min(iB, iA); i += 1) {
      const b = B.lines[i], a = A.lines[i];
      if (sameLine(a, b)) { if (pointerRows.has(i) || i === controlB) fail('line ' + (i + 1) + ' should have changed'); continue; }
      const expected = i === controlB ? N + n : pointerRows.get(i);
      if (expected === undefined) { fail('line ' + (i + 1) + ' changed'); continue; }
      if (masked(a.text) !== masked(b.text) || a.lineEnding !== b.lineEnding) fail('line ' + (i + 1) + ' changed outside field 4');
      if (Number(fieldOf(b.text)) !== (i === controlB ? N : 0) || fieldOf(a.text) !== String(expected)
        || a.text.slice(FIELD_START, FIELD_END) !== String(expected).padStart(FIELD_END - FIELD_START, ' ')) {
        fail('line ' + (i + 1) + ' field 4 ' + fieldOf(b.text) + ' -> ' + fieldOf(a.text) + ', planned ' + expected);
      }
    }
    // The RESTRANT marker line itself (review round 1, N1).
    if (!A.lines[iA] || !sameLine(A.lines[iA], B.lines[iB])) fail('RESTRANT marker line changed');
    // RESTRANT: the old rows the same, then n blocks of TARGET's first clean empty slot.
    for (let r = 0; r < eB.rows.length; r += 1) if (!eA.rows[r] || !sameLine(eA.rows[r], eB.rows[r])) { fail('RESTRANT row ' + (r + 1) + ' changed'); break; }
    let template = null;
    for (let r = 0; r + SLOT_ROWS <= eB.rows.length && !template; r += SLOT_ROWS) {
      if (cleanEmptySlotRows(eB.rows.slice(r, r + SLOT_ROWS))) template = eB.rows.slice(r, r + SLOT_ROWS);
    }
    for (let r = eB.rows.length; r < eA.rows.length; r += 1) {
      const t = template?.[(r - eB.rows.length) % SLOT_ROWS];
      if (!t || !sameLine(eA.rows[r], t)) { fail('new RESTRANT row ' + (r + 1) + ' is not the empty-slot template'); break; }
    }
    // Lines after RESTRANT: the same, shifted.
    for (let i = iB + 1 + eB.rows.length; i < B.lines.length; i += 1) {
      if (!A.lines[i + rowsAdded] || !sameLine(A.lines[i + rowsAdded], B.lines[i])) { fail('line ' + (i + 1) + ' after RESTRANT changed'); break; }
    }
  }
  // The re-read: pointers as planned, nothing else moved, no restraint record added.
  const elB = before?.auxiliaryEvidence?.elements || {}, elA = after?.auxiliaryEvidence?.elements || {};
  if (Object.keys(elA).length !== Object.keys(elB).length) fail('element count changed');
  for (const [key, e] of Object.entries(elB)) {
    const want = owners.has(Number(e.parsedElementIndex)) ? owners.get(Number(e.parsedElementIndex)) : Number(e.pointers?.restraint || 0);
    if (Number(elA[key]?.pointers?.restraint || 0) !== want) fail('element ' + e.from + '-' + e.to + ' pointer ' + (elA[key]?.pointers?.restraint || 0) + ', planned ' + want);
  }
  if (counts(after) !== counts(before)) fail('intake record counts changed');
  if (recordsByNode(after) !== recordsByNode(before)) fail('restraint records changed');
  return deepFreeze({ schema: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_VALIDATION_SCHEMA, status: failures.length ? 'FAIL' : 'PASS',
    failures, blocks: n, rowsAdded: eA && eB ? eA.rows.length - eB.rows.length : 0 });
}
