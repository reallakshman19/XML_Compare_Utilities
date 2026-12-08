/* Writer 2, restraint block APPEND: the physical write of buildCiiWriter2RestraintBlockAppendPlan (engine change E2, CIIFR
 * M4c). Three kinds of change and nothing else: the CONTROL restraint block count field (row 2, field 4, I13); the
 * restraint pointer field of each owner element (ELEMENTS row 13, field 4, I13: 0 -> its new block); and the new blocks,
 * inserted after the last RESTRANT row (before the next section marker). Every other byte is kept. The writer checks the
 * TARGET's sha256, re-checks every preimage, and re-reads its own output; validation is a separate module. */
import { createCiiPhysicalFile } from './cii-workspace-physical-file.js';
import { isCiiSha256Hex, sha256CiiByteString } from './cii-workspace-byte-sha256.js';
import {
  buildCiiWriter2RestraintBlockAppendPlan, restraintSectionEnvelope, CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY,
} from './cii-workspace-writer2-restraint-block-append-plan.js';

export const CII_WRITER_2_RESTRAINT_BLOCK_APPEND_WRITE_AUTHORITY = 'CII_WRITER_2_RESTRAINT_BLOCK_APPEND_PHYSICAL_WRITE';
export const CII_WRITER_2_RESTRAINT_BLOCK_APPEND_RESULT_SCHEMA = 'CIIWorkspaceWriter2RestraintBlockAppendResult.v1';

const FIELD_WIDTHS = Object.freeze([15, 13, 13, 13, 13, 13]);
const FIELD_WIDTH = 13;
const CONTROL_COUNT_FIELD_INDEX = 3;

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
    if (code > 0xff) throw new Error(`CII_WRITER_2_RESTRAINT_APPEND_NON_BYTE_CODE_UNIT:${i}`);
    out[i] = code;
  }
  return out;
}
function target0Custody(targetDocument) {
  const physicalFile = targetDocument?.physicalFile; const original = String(physicalFile?.originalByteString ?? '');
  const declared = String(targetDocument?.contentSha256 ?? '').trim();
  if (!isCiiSha256Hex(declared)) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_TARGET0_SHA256_FORMAT_REQUIRED');
  if (!original || Number(physicalFile?.byteLength) !== original.length || physicalFile?.writer1CByteEligible !== true) {
    throw new Error('CII_WRITER_2_RESTRAINT_APPEND_TARGET0_BYTE_CUSTODY_REQUIRED');
  }
  if (sha256CiiByteString(original) !== declared) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_TARGET0_SHA256_MISMATCH');
  return Object.freeze({ contentSha256: declared, byteLength: original.length });
}
function controlChange(targetDocument, plan) {
  const lines = targetDocument.physicalFile.lines; const original = targetDocument.physicalFile.originalByteString;
  const markerIndex = lines.findIndex((line) => markerName(line.text) === 'CONTROL');
  const row = markerIndex >= 0 ? lines[markerIndex + 2] : null;
  if (!row || markerName(row.text) !== null) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_CONTROL_ROW2_REQUIRED');
  const byteStart = Number(row.byteStart) + FIELD_WIDTHS.slice(0, CONTROL_COUNT_FIELD_INDEX).reduce((s, w) => s + w, 0);
  const byteEnd = byteStart + FIELD_WIDTH;
  if (byteEnd > Number(row.bodyByteEnd)) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_CONTROL_ROW_TOO_SHORT');
  const beforeField = original.slice(byteStart, byteEnd);
  if (beforeField !== integerField(plan.controlCountBefore, 'CII_WRITER_2_RESTRAINT_APPEND_CONTROL_BEFORE')) {
    throw new Error('CII_WRITER_2_RESTRAINT_APPEND_CONTROL_PREIMAGE_MISMATCH');
  }
  return Object.freeze({ kind: 'CONTROL_RESTRAINT_BLOCK_COUNT', byteStart, byteEnd, beforeField,
    afterField: integerField(plan.controlCountAfter, 'CII_WRITER_2_RESTRAINT_APPEND_CONTROL_AFTER'), nodes: plan.blocks.map((b) => b.targetNode) });
}
function pointerChanges(targetDocument, plan) {
  const original = targetDocument.physicalFile.originalByteString;
  return plan.blocks.map((block) => {
    const field = block.pointerField || {}; const byteStart = Number(field.byteStart); const byteEnd = Number(field.byteEnd);
    if (!Number.isSafeInteger(byteStart) || byteEnd - byteStart !== FIELD_WIDTH) throw new Error(`CII_WRITER_2_RESTRAINT_APPEND_POINTER_SPAN_INVALID:${block.targetNode}`);
    const beforeField = original.slice(byteStart, byteEnd);
    if (beforeField !== field.rawField || Number(beforeField.trim()) !== 0 || Number(field.pointer) !== 0) {
      throw new Error(`CII_WRITER_2_RESTRAINT_APPEND_POINTER_PREIMAGE_MISMATCH:${block.targetNode}`);
    }
    return Object.freeze({ kind: 'ELEMENT_RESTRAINT_POINTER', byteStart, byteEnd, beforeField,
      afterField: integerField(block.pointer, `CII_WRITER_2_RESTRAINT_APPEND_POINTER_AFTER:${block.targetNode}`),
      parsedElementIndex: block.owner.parsedElementIndex, pointer: block.pointer, nodes: [block.targetNode] });
  });
}
function blockInsertion(targetDocument, plan) {
  const envelope = restraintSectionEnvelope(targetDocument.physicalFile);
  if (!envelope || envelope.rows.length !== plan.blockCountBefore * 24) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_RESTRANT_ROWS_CHANGED');
  const at = Number(envelope.nextMarker.byteStart);
  if (at !== Number(envelope.rows.length ? envelope.rows[envelope.rows.length - 1].byteEnd : envelope.marker.byteEnd)) {
    throw new Error('CII_WRITER_2_RESTRAINT_APPEND_INSERTION_POINT_INVALID');
  }
  if (typeof plan.blockBytes !== 'string' || !plan.blockBytes) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_TEMPLATE_REQUIRED');
  return Object.freeze({ kind: 'RESTRAINT_BLOCKS_APPENDED', byteStart: at, byteEnd: at, beforeField: '',
    afterField: plan.blockBytes.repeat(plan.blocks.length), blockCount: plan.blocks.length,
    pointers: plan.blocks.map((b) => b.pointer), nodes: plan.blocks.map((b) => b.targetNode) });
}

/**
 * Write the planned blocks. input: { targetDocument, targetNodes }. Throws when the plan is not ready.
 * output: { schema, status 'APPLIED', policy, authority, byteString, bytes, byteLengthBefore, byteLengthAfter, plan,
 *   mutations: [{ kind, byteStart, byteEnd, beforeField, afterField, nodes, ... }] (TARGET offsets, sorted), sha256 }.
 */
export function applyCiiWriter2RestraintBlockAppend({ targetDocument, targetNodes }) {
  const custody = target0Custody(targetDocument);
  const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument, targetNodes });
  if (!plan.ready) throw new Error(`CII_WRITER_2_RESTRAINT_APPEND_BLOCKED:${plan.blockers.join('|') || 'NO_QUALIFIED_NODE'}`);
  const original = targetDocument.physicalFile.originalByteString;
  const mutations = [controlChange(targetDocument, plan), ...pointerChanges(targetDocument, plan), blockInsertion(targetDocument, plan)]
    .sort((a, b) => a.byteStart - b.byteStart || a.byteEnd - b.byteEnd);
  for (let i = 1; i < mutations.length; i += 1) {
    if (mutations[i].byteStart < mutations[i - 1].byteEnd) throw new Error(`CII_WRITER_2_RESTRAINT_APPEND_OVERLAP:${mutations[i].kind}`);
  }
  let cursor = 0; let byteString = '';
  for (const m of mutations) {
    if (original.slice(m.byteStart, m.byteEnd) !== m.beforeField) throw new Error(`CII_WRITER_2_RESTRAINT_APPEND_STALE_PREIMAGE:${m.kind}`);
    byteString += original.slice(cursor, m.byteStart) + m.afterField;
    cursor = m.byteEnd;
  }
  byteString += original.slice(cursor);
  const bytes = byteStringToBytes(byteString);
  if (createCiiPhysicalFile(bytes).originalByteString !== byteString) throw new Error('CII_WRITER_2_RESTRAINT_APPEND_REINTAKE_BYTE_MISMATCH');
  return Object.freeze({
    schema: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_RESULT_SCHEMA, status: 'APPLIED', writer: 'WRITER_2', family: 'RESTRAINT_BLOCK_APPEND',
    policy: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY, authority: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_WRITE_AUTHORITY,
    target0: custody, byteString, bytes, byteLengthBefore: original.length, byteLengthAfter: byteString.length,
    sha256: sha256CiiByteString(byteString), plan, mutations: Object.freeze(mutations),
  });
}

export const _test = Object.freeze({ integerField, controlChange, pointerChanges, blockInsertion, target0Custody });
