/* Writer 2, RIGID add and delete: the physical write of buildCiiWriter2RigidPlan (engine change E3, CIIFR M4d). Four kinds
 * of change and nothing else: the CONTROL rigid count field (row 2, field 2, I13; not when as many rigids are added as removed); the rigid pointer field of each element
 * whose pointer moves (ELEMENTS row 13, field 2, I13); each RIGID row of a rigid removed (the whole row with its line
 * ending); and the new rows, inserted after the last RIGID row (before the next section marker). Every other byte is kept.
 * The writer checks TARGET's sha256, re-checks every preimage, and re-reads its own output; validation is a separate module. */
import { createCiiPhysicalFile } from './cii-workspace-physical-file.js';
import { isCiiSha256Hex, sha256CiiByteString } from './cii-workspace-byte-sha256.js';
import { buildCiiWriter2RigidPlan, rigidSectionEnvelope, CII_WRITER_2_RIGID_POLICY } from './cii-workspace-writer2-rigid-plan.js';

export const CII_WRITER_2_RIGID_WRITE_AUTHORITY = 'CII_WRITER_2_RIGID_ADD_DELETE_PHYSICAL_WRITE';
export const CII_WRITER_2_RIGID_RESULT_SCHEMA = 'CIIWorkspaceWriter2RigidResult.v1';
/** The kinds of change the writer makes (its mutations' `kind`). */
export const RIGID_E3_CHANGES = Object.freeze({
  CONTROL: 'CONTROL_RIGID_COUNT', POINTER: 'ELEMENT_RIGID_POINTER', ROW_REMOVED: 'RIGID_ROW_REMOVED', ROWS_APPENDED: 'RIGID_ROWS_APPENDED',
});

const FIELD_WIDTH = 13;
const CONTROL_FIELD_START = 15;

function markerName(value) {
  const match = String(value ?? '').match(/^\s*#\$\s*(.*?)\s*$/);
  return match ? match[1].trim().toUpperCase() : null;
}
function integerField(value, code) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new Error(`${code}:INVALID_INTEGER`);
  const token = String(number);
  if (token.length > FIELD_WIDTH) throw new Error(`${code}:OVERFLOW`);
  return token.padStart(FIELD_WIDTH, ' ');
}
function byteStringToBytes(value) {
  const out = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0xff) throw new Error(`CII_WRITER_2_RIGID_NON_BYTE_CODE_UNIT:${i}`);
    out[i] = code;
  }
  return out;
}
function target0Custody(targetDocument) {
  const physicalFile = targetDocument?.physicalFile; const original = String(physicalFile?.originalByteString ?? '');
  const declared = String(targetDocument?.contentSha256 ?? '').trim();
  if (!isCiiSha256Hex(declared)) throw new Error('CII_WRITER_2_RIGID_TARGET0_SHA256_FORMAT_REQUIRED');
  if (!original || Number(physicalFile?.byteLength) !== original.length || physicalFile?.writer1CByteEligible !== true) {
    throw new Error('CII_WRITER_2_RIGID_TARGET0_BYTE_CUSTODY_REQUIRED');
  }
  if (sha256CiiByteString(original) !== declared) throw new Error('CII_WRITER_2_RIGID_TARGET0_SHA256_MISMATCH');
  return Object.freeze({ contentSha256: declared, byteLength: original.length });
}
function controlChange(targetDocument, plan) {
  const lines = targetDocument.physicalFile.lines; const original = targetDocument.physicalFile.originalByteString;
  const markerIndex = lines.findIndex((line) => markerName(line.text) === 'CONTROL');
  const row = markerIndex >= 0 ? lines[markerIndex + 2] : null;
  if (!row || markerName(row.text) !== null) throw new Error('CII_WRITER_2_RIGID_CONTROL_ROW2_REQUIRED');
  const byteStart = Number(row.byteStart) + CONTROL_FIELD_START, byteEnd = byteStart + FIELD_WIDTH;
  if (byteEnd > Number(row.bodyByteEnd)) throw new Error('CII_WRITER_2_RIGID_CONTROL_ROW_TOO_SHORT');
  const beforeField = original.slice(byteStart, byteEnd);
  if (beforeField !== integerField(plan.controlCountBefore, 'CII_WRITER_2_RIGID_CONTROL_BEFORE')) throw new Error('CII_WRITER_2_RIGID_CONTROL_PREIMAGE_MISMATCH');
  return Object.freeze({ kind: RIGID_E3_CHANGES.CONTROL, byteStart, byteEnd, beforeField,
    afterField: integerField(plan.controlCountAfter, 'CII_WRITER_2_RIGID_CONTROL_AFTER'),
    elements: [...plan.adds, ...plan.removes].map((x) => x.parsedElementIndex) });
}
function pointerChanges(targetDocument, plan) {
  const original = targetDocument.physicalFile.originalByteString;
  return plan.moves.map((m) => {
    const { byteStart, byteEnd, rawField } = m.pointerField || {};
    if (!Number.isSafeInteger(byteStart) || byteEnd - byteStart !== FIELD_WIDTH) throw new Error(`CII_WRITER_2_RIGID_POINTER_SPAN_INVALID:${m.parsedElementIndex}`);
    const beforeField = original.slice(byteStart, byteEnd);
    if (beforeField !== rawField || Number(beforeField.trim()) !== m.oldPointer) throw new Error(`CII_WRITER_2_RIGID_POINTER_PREIMAGE_MISMATCH:${m.parsedElementIndex}`);
    return Object.freeze({ kind: RIGID_E3_CHANGES.POINTER, byteStart, byteEnd, beforeField,
      afterField: integerField(m.newPointer, `CII_WRITER_2_RIGID_POINTER_AFTER:${m.parsedElementIndex}`),
      parsedElementIndex: m.parsedElementIndex, from: m.from, to: m.to, oldPointer: m.oldPointer, newPointer: m.newPointer });
  });
}
function rowChanges(targetDocument, plan) {
  const original = targetDocument.physicalFile.originalByteString;
  const envelope = rigidSectionEnvelope(targetDocument.physicalFile);
  if (!envelope || envelope.rows.length !== plan.rowCountBefore) throw new Error('CII_WRITER_2_RIGID_ROWS_CHANGED');
  const removed = plan.removes.map((r) => {
    const row = envelope.rows[r.pointer - 1];
    if (!row) throw new Error(`CII_WRITER_2_RIGID_ROW_MISSING:${r.pointer}`);
    return Object.freeze({ kind: RIGID_E3_CHANGES.ROW_REMOVED, byteStart: Number(row.byteStart), byteEnd: Number(row.byteEnd),
      beforeField: original.slice(Number(row.byteStart), Number(row.byteEnd)), afterField: '', parsedElementIndex: r.parsedElementIndex,
      from: r.from, to: r.to, pointer: r.pointer });
  });
  if (!plan.adds.length) return removed;
  const at = Number(envelope.nextMarker.byteStart);
  const lastEnd = Number(envelope.rows.length ? envelope.rows[envelope.rows.length - 1].byteEnd : envelope.marker.byteEnd);
  if (at !== lastEnd) throw new Error('CII_WRITER_2_RIGID_INSERTION_POINT_INVALID');
  if (!plan.template || typeof plan.template.lineEnding !== 'string' || !plan.template.lineEnding) throw new Error('CII_WRITER_2_RIGID_TEMPLATE_REQUIRED');
  return [...removed, Object.freeze({ kind: RIGID_E3_CHANGES.ROWS_APPENDED, byteStart: at, byteEnd: at, beforeField: '',
    afterField: plan.adds.map((a) => a.rowText + plan.template.lineEnding).join(''), rowCount: plan.adds.length,
    pointers: plan.adds.map((a) => a.pointer), elements: plan.adds.map((a) => a.parsedElementIndex) })];
}

/**
 * Write the planned rigids. input: { targetDocument, adds, removes } (as buildCiiWriter2RigidPlan). Throws when the plan is
 * not ready. output: { schema, status 'APPLIED', policy, authority, byteString, bytes, byteLengthBefore, byteLengthAfter, plan,
 *   mutations: [{ kind, byteStart, byteEnd, beforeField, afterField, ... }] (TARGET offsets, sorted), sha256 }.
 */
export function applyCiiWriter2Rigid({ targetDocument, adds = [], removes = [] }) {
  const custody = target0Custody(targetDocument);
  const plan = buildCiiWriter2RigidPlan({ targetDocument, adds, removes });
  if (!plan.ready) throw new Error(`CII_WRITER_2_RIGID_BLOCKED:${plan.blockers.join('|') || 'NO_QUALIFIED_ELEMENT'}`);
  const original = targetDocument.physicalFile.originalByteString;
  // As many rigids added as removed: the CONTROL count stays, and is not a change.
  const control = plan.controlCountAfter === plan.controlCountBefore ? [] : [controlChange(targetDocument, plan)];
  const mutations = [...control, ...pointerChanges(targetDocument, plan), ...rowChanges(targetDocument, plan)]
    .sort((a, b) => a.byteStart - b.byteStart || a.byteEnd - b.byteEnd);
  for (let i = 1; i < mutations.length; i += 1) {
    if (mutations[i].byteStart < mutations[i - 1].byteEnd) throw new Error(`CII_WRITER_2_RIGID_OVERLAP:${mutations[i].kind}`);
  }
  let cursor = 0; let byteString = '';
  for (const m of mutations) {
    if (original.slice(m.byteStart, m.byteEnd) !== m.beforeField) throw new Error(`CII_WRITER_2_RIGID_STALE_PREIMAGE:${m.kind}`);
    byteString += original.slice(cursor, m.byteStart) + m.afterField;
    cursor = m.byteEnd;
  }
  byteString += original.slice(cursor);
  const bytes = byteStringToBytes(byteString);
  if (createCiiPhysicalFile(bytes).originalByteString !== byteString) throw new Error('CII_WRITER_2_RIGID_REINTAKE_BYTE_MISMATCH');
  return Object.freeze({
    schema: CII_WRITER_2_RIGID_RESULT_SCHEMA, status: 'APPLIED', writer: 'WRITER_2', family: 'RIGID_ADD_DELETE',
    policy: CII_WRITER_2_RIGID_POLICY, authority: CII_WRITER_2_RIGID_WRITE_AUTHORITY,
    target0: custody, byteString, bytes, byteLengthBefore: original.length, byteLengthAfter: byteString.length,
    sha256: sha256CiiByteString(byteString), plan, mutations: Object.freeze(mutations),
  });
}

export const _test = Object.freeze({ integerField, controlChange, pointerChanges, rowChanges, target0Custody });
