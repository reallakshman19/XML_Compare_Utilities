/* Writer 2, restraint block APPEND (engine change E2, CIIFR M4c; Owner approval 7 Dec 2026). Plans new, EMPTY 24-row
 * restraint blocks for TARGET nodes that have no restraint block, the way CAESAR II itself adds one: the block is appended
 * after the last RESTRANT block, its pointer goes into the element whose TO node the restraint is at (else, at a run start,
 * the element whose FROM node it is), and the CONTROL restraint block count rises by one per block. Each new block is six
 * copies of TARGET's own first clean empty slot (its exact bytes). It allocates only: the restraint values are written
 * afterwards into the new block by Writer 1B (CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT), from a re-read of the new file.
 *
 * Narrow on purpose: CII v11 only; exact element pointer custody; a node qualifies only when no element touching it has a
 * restraint block, it has no restraint record, its owner element is unique and has pointer 0, and after every block of this
 * append it touches exactly one block (its own). The delete path's CREATE blocker (WRITER_2_RESTRAINT_BLOCK_CREATE_...)
 * is not touched: this is a separate rule with its own writer and validator. */
import { decodeCiiNumericRow } from '../../parser/fixed-field.js';
import { deepFreeze } from './cii-workspace-contracts.js';
import { buildCiiWriter2RestraintPointerCustody } from './cii-workspace-writer2-restraint-delete-custody.js';

export const CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY = 'CII_WRITER_2_RESTRAINT_BLOCK_APPEND';
export const CII_WRITER_2_RESTRAINT_BLOCK_APPEND_SCHEMA = 'CIIWorkspaceWriter2RestraintBlockAppendPlan.v1';
/** Why a node gets no new block (per node), or why nothing can be appended (plan). */
export const RESTRAINT_BLOCK_APPEND = Object.freeze({
  V11_REQUIRED: 'RESTRAINT_BLOCK_APPEND_V11_REQUIRED',
  CUSTODY_REQUIRED: 'RESTRAINT_BLOCK_APPEND_POINTER_CUSTODY_REQUIRED',
  SECTION_INVALID: 'RESTRAINT_BLOCK_APPEND_RESTRANT_SECTION_INVALID',
  CONTROL_MISMATCH: 'RESTRAINT_BLOCK_APPEND_CONTROL_COUNT_MISMATCH',
  CONTROL_LAYOUT: 'RESTRAINT_BLOCK_APPEND_CONTROL_COUNT_NOT_RIGHT_JUSTIFIED',
  TEMPLATE_REQUIRED: 'RESTRAINT_BLOCK_APPEND_EMPTY_SLOT_TEMPLATE_REQUIRED',
  POINTER_OVERFLOW: 'RESTRAINT_BLOCK_APPEND_POINTER_OVERFLOW',
  NODE_INVALID: 'RESTRAINT_BLOCK_APPEND_NODE_INVALID',
  NODE_HAS_BLOCK: 'RESTRAINT_BLOCK_APPEND_NODE_HAS_BLOCK',
  NODE_HAS_RECORD: 'RESTRAINT_BLOCK_APPEND_NODE_HAS_RECORD',
  OWNER_NOT_UNIQUE: 'RESTRAINT_BLOCK_APPEND_OWNER_NOT_UNIQUE',
  OWNER_HAS_BLOCK: 'RESTRAINT_BLOCK_APPEND_OWNER_HAS_BLOCK',
  NEXT_TO_ANOTHER_NEW_BLOCK: 'RESTRAINT_BLOCK_APPEND_NEXT_TO_ANOTHER_NEW_BLOCK',
});

const BLOCK_ROWS = 24;
const SLOT_ROWS = 4;
const SLOTS = 6;
const I13_MAX = 9999999999999;

function markerName(value) {
  const match = String(value ?? '').match(/^\s*#\$\s*(.*?)\s*$/);
  return match ? match[1].trim().toUpperCase() : null;
}
/** The RESTRANT section of the physical file: its marker, the next marker and the rows between (none blank). */
export function restraintSectionEnvelope(physicalFile) {
  const lines = physicalFile?.lines || [];
  const markerIndex = lines.findIndex((line) => markerName(line.text) === 'RESTRANT');
  if (markerIndex < 0) return null;
  let next = markerIndex + 1;
  while (next < lines.length && markerName(lines[next].text) === null) next += 1;
  if (next >= lines.length) return null;
  const rows = lines.slice(markerIndex + 1, next);
  if (rows.some((row) => !String(row.text ?? '').trim() || row.lineEnding === 'NONE')) return null;
  return Object.freeze({ marker: lines[markerIndex], nextMarker: lines[next], rows: Object.freeze(rows) });
}
function sectionValues(physicalFile, name, rowIndex) {
  const lines = physicalFile?.lines || [];
  const markerIndex = lines.findIndex((line) => markerName(line.text) === name);
  if (markerIndex < 0) return null;
  const row = lines[markerIndex + 1 + rowIndex];
  return row && markerName(row.text) === null ? decodeCiiNumericRow(row.text) : null;
}
/** The raw text of field 4 (columns 42-54) of a section row, or null. */
function sectionField4(physicalFile, name, rowIndex) {
  const lines = physicalFile?.lines || [];
  const markerIndex = lines.findIndex((line) => markerName(line.text) === name);
  const row = markerIndex >= 0 ? lines[markerIndex + 1 + rowIndex] : null;
  return row && markerName(row.text) === null ? String(row.text).slice(41, 54) : null;
}
function prefixedText(row) {
  const match = String(row ?? '').match(/^\s*(\d+)\s?(.*)$/);
  return match ? String(match[2] || '').slice(0, Number(match[1])) : null;
}
/** True when the 4 rows are a clean empty slot: node 0, type 0, empty TAG and GUID. */
export function cleanEmptySlotRows(rows) {
  const line1 = decodeCiiNumericRow(rows[0]?.text ?? rows[0]);
  const line2 = decodeCiiNumericRow(rows[1]?.text ?? rows[1]);
  if (!Array.isArray(line1) || line1.length < 6 || !Array.isArray(line2) || line2.length < 3) return false;
  if (![...line1.slice(0, 6), ...line2.slice(0, 3)].map(Number).every(Number.isFinite)) return false;
  if (Math.abs(Number(line1[0])) > 1e-12 || Math.abs(Number(line1[1])) > 1e-12) return false;
  return prefixedText(rows[2]?.text ?? rows[2]) === '' && prefixedText(rows[3]?.text ?? rows[3]) === '';
}
/** TARGET's first clean empty slot, as exact bytes (its 4 rows with their line endings). */
function emptySlotTemplate(physicalFile, envelope) {
  const original = String(physicalFile?.originalByteString ?? '');
  for (let base = 0; base + SLOT_ROWS <= envelope.rows.length; base += SLOT_ROWS) {
    const rows = envelope.rows.slice(base, base + SLOT_ROWS);
    if (!cleanEmptySlotRows(rows)) continue;
    return deepFreeze({ pointer: Math.floor(base / BLOCK_ROWS) + 1, slot: (base % BLOCK_ROWS) / SLOT_ROWS + 1,
      bytes: original.slice(Number(rows[0].byteStart), Number(rows[SLOT_ROWS - 1].byteEnd)) });
  }
  return null;
}

/**
 * Plan the new blocks. input: { targetDocument (intake of TARGET), targetNodes: [TARGET node ids] }.
 * Nodes are taken in numeric order; a node is refused (with its code) when it does not qualify, including when its block
 * would sit next to a block planned for an earlier node of this append (the two would share an element end: write,
 * compare again, then add it). The new pointers run N+1, N+2, ... in the order of the owner elements.
 * output: { schema, policy, ready, blockers, blocks: [{ targetNode, end, owner: {parsedElementIndex, from, to}, pointer,
 *   pointerField }], refused: [{ targetNode, blockers }], blockCountBefore, blockCountAfter, controlCountBefore,
 *   controlCountAfter, template: { pointer, slot, bytes }, blockBytes }.
 */
export function buildCiiWriter2RestraintBlockAppendPlan({ targetDocument, targetNodes }) {
  const B = RESTRAINT_BLOCK_APPEND;
  const blockers = [];
  const physicalFile = targetDocument?.physicalFile;
  const version = sectionValues(physicalFile, 'VERSION', 0);
  if (!Array.isArray(version) || Number(version[1]) !== 11) blockers.push(B.V11_REQUIRED);
  const custody = buildCiiWriter2RestraintPointerCustody(targetDocument);
  if (custody.status !== 'QUALIFIED') blockers.push(B.CUSTODY_REQUIRED);
  const envelope = physicalFile ? restraintSectionEnvelope(physicalFile) : null;
  if (!envelope || envelope.rows.length % BLOCK_ROWS !== 0) blockers.push(B.SECTION_INVALID);
  const blockCountBefore = envelope ? envelope.rows.length / BLOCK_ROWS : null;
  const controlCountBefore = Number(sectionValues(physicalFile, 'CONTROL', 1)?.[3]);
  if (!Number.isSafeInteger(controlCountBefore) || controlCountBefore !== blockCountBefore) blockers.push(B.CONTROL_MISMATCH);
  // (review round 1, S2) The writer overwrites the count only in its own I13 layout (right-justified): refuse it here, not there.
  else if (sectionField4(physicalFile, 'CONTROL', 1) !== String(controlCountBefore).padStart(13, ' ')) blockers.push(B.CONTROL_LAYOUT);
  const pointers = Object.values(custody.byParsedElementIndex || {}).map((b) => b.pointer).filter((p) => p > 0);
  if (pointers.some((p) => p > blockCountBefore)) blockers.push(B.CONTROL_MISMATCH);
  const template = envelope ? emptySlotTemplate(physicalFile, envelope) : null;
  if (!template) blockers.push(B.TEMPLATE_REQUIRED);

  const bindings = Object.values(custody.byParsedElementIndex || {}).sort((a, b) => a.parsedElementIndex - b.parsedElementIndex);
  const records = targetDocument?.auxiliaryEvidence?.restraints?.byNode || {};
  const touching = (node) => bindings.filter((b) => b.from === node || b.to === node);
  const nodes = [...new Set((targetNodes || []).map((n) => String(n ?? '').trim()))]
    .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const chosen = []; const refused = [];
  for (const node of nodes) {
    const why = [];
    const touch = touching(node);
    if (!/^\d+$/.test(node) || !touch.length) why.push(B.NODE_INVALID);
    if (touch.some((b) => b.pointer > 0)) why.push(B.NODE_HAS_BLOCK);
    if ((records[node] || []).length) why.push(B.NODE_HAS_RECORD);
    const toOwners = touch.filter((b) => b.to === node), fromOwners = touch.filter((b) => b.from === node);
    const owner = toOwners.length === 1 ? { binding: toOwners[0], end: 'TO' }
      : toOwners.length === 0 && fromOwners.length === 1 ? { binding: fromOwners[0], end: 'FROM' } : null;
    if (!owner) why.push(B.OWNER_NOT_UNIQUE);
    else if (owner.binding.pointer !== 0) why.push(B.OWNER_HAS_BLOCK);
    // After this append the node must touch exactly one block, its own; and no node chosen before may touch this one's.
    if (owner && chosen.some((c) => c.owner.parsedElementIndex === owner.binding.parsedElementIndex
      || [c.owner.from, c.owner.to].includes(node) || [owner.binding.from, owner.binding.to].includes(c.targetNode))) {
      why.push(B.NEXT_TO_ANOTHER_NEW_BLOCK);
    }
    if (why.length) { refused.push(deepFreeze({ targetNode: node, blockers: [...new Set(why)] })); continue; }
    const { parsedElementIndex, from, to, pointerField } = owner.binding;
    chosen.push({ targetNode: node, end: owner.end, owner: { parsedElementIndex, from, to }, pointerField });
  }
  chosen.sort((a, b) => a.owner.parsedElementIndex - b.owner.parsedElementIndex);
  const blocks = chosen.map((c, i) => deepFreeze({ ...c, pointer: (blockCountBefore || 0) + i + 1 }));
  if (blocks.length && (blockCountBefore || 0) + blocks.length > I13_MAX) blockers.push(B.POINTER_OVERFLOW);
  const ready = blockers.length === 0 && blocks.length > 0;
  return deepFreeze({
    schema: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_SCHEMA, policy: CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY,
    ready, blockers: [...new Set(blockers)], blocks: blockers.length ? [] : blocks,
    refused: blockers.length ? nodes.map((targetNode) => ({ targetNode, blockers: [...new Set(blockers)] })) : refused,
    blockCountBefore, blockCountAfter: (blockCountBefore || 0) + (blockers.length ? 0 : blocks.length),
    controlCountBefore: Number.isSafeInteger(controlCountBefore) ? controlCountBefore : null,
    controlCountAfter: (blockCountBefore || 0) + (blockers.length ? 0 : blocks.length),
    template, blockBytes: template ? template.bytes.repeat(SLOTS) : null,
  });
}

export const _test = Object.freeze({ markerName, sectionValues, prefixedText, emptySlotTemplate });
