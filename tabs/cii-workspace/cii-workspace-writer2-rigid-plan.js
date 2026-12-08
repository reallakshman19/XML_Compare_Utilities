/* Writer 2, RIGID add and delete (engine change E3, CIIFR M4d; Owner: "Build on synthetic", 8 Dec 2026). Plans making TARGET
 * elements rigid and making rigid ones plain, in the shape CAESAR II files hold: the RIGID section is one row per rigid
 * (weight, type code), a rigid element's pointer (ELEMENTS row 13, field 2, I13) is its row number, and CONTROL's rigid
 * count (row 2, field 2) is the row count. A rigid added gets a new row appended after the last RIGID row (CAESAR's own
 * files keep these rows out of element order, so no other pointer moves) and its pointer; a rigid removed loses its row, its
 * pointer goes to 0, every rigid pointer above it goes down by one, and CONTROL moves by the rows added less those removed.
 * A new row is TARGET's own last RIGID row with the weight and the type code printed into its two fields by the engine's
 * Writer 1A number format (formatCiiWriterSig6), so it keeps that row's layout and line ending; a value that format cannot
 * print exactly is refused, and so is a template row with any text after its two fields (it would be copied into the new
 * rigid) and a type code that is not a whole number 0-4 (the codes in the CAESAR II files measured).
 *
 * Narrow on purpose: CII v11 only; exact element pointer custody (the physical field equals the intake's pointer, element by
 * element); the rigid pointers must be exactly 1..N, one element each; an element added must have no rigid and no bend (no
 * CAESAR file measured has an element with both, 8 Dec 2026), an element removed must be rigid. The intake, the writers 1A-1C
 * and every other Writer 2 rule are not touched: this is a separate rule with its own writer and validator. */
import { decodeCiiNumericRow } from '../../parser/fixed-field.js';
import { deepFreeze } from './cii-workspace-contracts.js';
import { ciiPhysicalSectionRows } from './cii-workspace-physical-file.js';
import { formatCiiWriterSig6 } from './cii-workspace-target-writer.js';

export const CII_WRITER_2_RIGID_POLICY = 'CII_WRITER_2_RIGID_ADD_DELETE';
export const CII_WRITER_2_RIGID_SCHEMA = 'CIIWorkspaceWriter2RigidPlan.v1';
/** Why an element is not planned (per element), or why nothing can be planned (plan). */
export const RIGID_E3 = Object.freeze({
  V11_REQUIRED: 'RIGID_E3_V11_REQUIRED',
  SECTION_INVALID: 'RIGID_E3_RIGID_SECTION_INVALID',
  CONTROL_MISMATCH: 'RIGID_E3_CONTROL_COUNT_MISMATCH',
  CONTROL_LAYOUT: 'RIGID_E3_CONTROL_COUNT_NOT_RIGHT_JUSTIFIED',
  CUSTODY_REQUIRED: 'RIGID_E3_POINTER_CUSTODY_REQUIRED',
  POINTERS_NOT_ONE_PER_ROW: 'RIGID_E3_POINTERS_NOT_ONE_PER_ROW',
  TEMPLATE_REQUIRED: 'RIGID_E3_ROW_TEMPLATE_REQUIRED',
  POINTER_OVERFLOW: 'RIGID_E3_POINTER_OVERFLOW',
  ELEMENT_INVALID: 'RIGID_E3_ELEMENT_INVALID',
  ELEMENT_LISTED_TWICE: 'RIGID_E3_ELEMENT_LISTED_TWICE',
  ALREADY_RIGID: 'RIGID_E3_ELEMENT_ALREADY_RIGID',
  NOT_RIGID: 'RIGID_E3_ELEMENT_NOT_RIGID',
  HAS_BEND: 'RIGID_E3_ELEMENT_HAS_BEND',
  VALUE_NOT_EXACT: 'RIGID_E3_VALUE_NOT_PRINTED_EXACTLY',
  TEMPLATE_NOT_TWO_FIELDS: 'RIGID_E3_ROW_TEMPLATE_NOT_TWO_FIELDS',
  TYPE_NOT_KNOWN: 'RIGID_E3_TYPE_NOT_KNOWN',
});

const ELEMENT_ROWS = 15;
const POINTER_ROW = 12;
const FIELD_WIDTHS = Object.freeze([15, 13]);
const POINTER_START = 15; // field 2 of the 6-field row (widths 15, 13, ...)
const POINTER_END = 28;
const CONTROL_ROW = 1;
const I13_MAX = 9999999999999;

function markerName(value) {
  const match = String(value ?? '').match(/^\s*#\$\s*(.*?)\s*$/);
  return match ? match[1].trim().toUpperCase() : null;
}
/** The RIGID section of the physical file: its marker, the next marker and the rows between (none blank). */
export function rigidSectionEnvelope(physicalFile) {
  const lines = physicalFile?.lines || [];
  const markerIndex = lines.findIndex((line) => markerName(line.text) === 'RIGID');
  if (markerIndex < 0) return null;
  let next = markerIndex + 1;
  while (next < lines.length && markerName(lines[next].text) === null) next += 1;
  if (next >= lines.length) return null;
  const rows = lines.slice(markerIndex + 1, next);
  if (rows.some((row) => !String(row.text ?? '').trim() || row.lineEnding === 'NONE')) return null;
  return Object.freeze({ marker: lines[markerIndex], nextMarker: lines[next], rows: Object.freeze(rows) });
}
function sectionRow(physicalFile, name, rowIndex) {
  const lines = physicalFile?.lines || [];
  const markerIndex = lines.findIndex((line) => markerName(line.text) === name);
  const row = markerIndex >= 0 ? lines[markerIndex + 1 + rowIndex] : null;
  return row && markerName(row.text) === null ? row : null;
}
const i13 = (value) => String(value).padStart(13, ' ');
const sameNumber = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(1e-12, Math.abs(b) * 1e-12);
// Printed exactly: the same number to 12 significant digits (no absolute floor: a tiny value printed as 0 is not exact).
const printedExactly = (t, x) => Number.isFinite(t) && (x === 0 ? t === 0 : Math.abs(t - x) <= Math.abs(x) * 1e-12);
/** The field text the row gets for `value` (a finite number) in a field `width` wide, or null when it is not a number or the
 * engine's format cannot print it exactly. */
export function rigidFieldText(value, width) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const number = value;
  const token = formatCiiWriterSig6(number);
  if (token.length > width || !printedExactly(Number(token), number)) return null;
  return token.padStart(width, ' ');
}
/** The element blocks of the physical file with their rigid and bend pointer fields (exact columns). */
export function rigidPointerCustody(targetDocument) {
  const physicalFile = targetDocument?.physicalFile;
  const original = String(physicalFile?.originalByteString ?? '');
  const rows = ciiPhysicalSectionRows(physicalFile, 'ELEMENTS');
  const elements = Object.values(targetDocument?.auxiliaryEvidence?.elements || {})
    .sort((a, b) => Number(a.parsedElementIndex) - Number(b.parsedElementIndex));
  const out = [];
  if (!elements.length || rows.length !== elements.length * ELEMENT_ROWS) return null;
  for (const e of elements) {
    const index = Number(e.parsedElementIndex);
    const head = rows[index * ELEMENT_ROWS], line = rows[index * ELEMENT_ROWS + POINTER_ROW];
    const ends = decodeCiiNumericRow(head?.text);
    if (!line || !ends || String(Math.round(Number(ends[0]))) !== String(e.from) || String(Math.round(Number(ends[1]))) !== String(e.to)) return null;
    if (Number(line.bodyByteEnd) - Number(line.byteStart) < POINTER_END) return null;
    const byteStart = Number(line.byteStart) + POINTER_START, byteEnd = Number(line.byteStart) + POINTER_END;
    const rawField = original.slice(byteStart, byteEnd);
    if (!/^ *\d+$/.test(rawField)) return null;
    const pointer = Number(rawField.trim());
    if (pointer !== Number(e.pointers?.rigid || 0)) return null;
    out.push(deepFreeze({ parsedElementIndex: index, from: String(e.from), to: String(e.to), pointer,
      bend: Number(e.pointers?.bend || 0), pointerField: { byteStart, byteEnd, rawField, pointer } }));
  }
  return deepFreeze(out);
}

/**
 * Plan the rigids. input: { targetDocument (intake of TARGET), adds: [{ parsedElementIndex, weight, type }],
 *   removes: [{ parsedElementIndex }] }. An element refused says why (its codes); the others are planned.
 * output: { schema, policy, ready, blockers, adds: [{ parsedElementIndex, from, to, pointer, weight, type, rowText }],
 *   removes: [{ parsedElementIndex, from, to, pointer }], moves: [{ parsedElementIndex, from, to, oldPointer, newPointer,
 *   pointerField }] (every element pointer that changes), refused: [{ parsedElementIndex, blockers }], rowCountBefore,
 *   rowCountAfter, controlCountBefore, controlCountAfter, template: { row (1-based), lineEnding } }.
 */
export function buildCiiWriter2RigidPlan({ targetDocument, adds = [], removes = [] }) {
  const B = RIGID_E3;
  const blockers = [];
  const physicalFile = targetDocument?.physicalFile;
  const original = String(physicalFile?.originalByteString ?? '');
  const version = decodeCiiNumericRow(sectionRow(physicalFile, 'VERSION', 0)?.text);
  if (!Array.isArray(version) || Number(version[1]) !== 11) blockers.push(B.V11_REQUIRED);
  const envelope = physicalFile ? rigidSectionEnvelope(physicalFile) : null;
  if (!envelope) blockers.push(B.SECTION_INVALID);
  const rowCountBefore = envelope ? envelope.rows.length : null;
  const controlRow = sectionRow(physicalFile, 'CONTROL', CONTROL_ROW);
  const controlField = controlRow ? original.slice(Number(controlRow.byteStart) + POINTER_START, Number(controlRow.byteStart) + POINTER_END) : '';
  const controlCountBefore = /^ *\d+$/.test(controlField) ? Number(controlField.trim()) : null;
  if (controlCountBefore === null || controlCountBefore !== rowCountBefore) blockers.push(B.CONTROL_MISMATCH);
  else if (controlField !== i13(controlCountBefore) || Number(controlRow.bodyByteEnd) - Number(controlRow.byteStart) < POINTER_END) blockers.push(B.CONTROL_LAYOUT);
  const custody = physicalFile ? rigidPointerCustody(targetDocument) : null;
  if (!custody) blockers.push(B.CUSTODY_REQUIRED);
  const owned = (custody || []).map((c) => c.pointer).filter((p) => p > 0).sort((a, b) => a - b);
  if (custody && (owned.length !== rowCountBefore || owned.some((p, i) => p !== i + 1))) blockers.push(B.POINTERS_NOT_ONE_PER_ROW);
  // The template: TARGET's last RIGID row (its layout after the two fields, and its line ending).
  const last = envelope?.rows?.[envelope.rows.length - 1] || null;
  const template = last && Number(last.bodyByteEnd) - Number(last.byteStart) >= POINTER_END
    ? { row: envelope.rows.length, tail: original.slice(Number(last.byteStart) + POINTER_END, Number(last.bodyByteEnd)),
      lineEnding: original.slice(Number(last.bodyByteEnd), Number(last.byteEnd)) } : null;

  const byIndex = new Map((custody || []).map((c) => [c.parsedElementIndex, c]));
  const listed = [...(adds || []).map((a) => Number(a?.parsedElementIndex)), ...(removes || []).map((r) => Number(r?.parsedElementIndex))];
  const twice = new Set(listed.filter((x, i) => listed.indexOf(x) !== i));
  const refused = [];
  const chosenAdds = [], chosenRemoves = [];
  for (const a of adds || []) {
    const index = Number(a?.parsedElementIndex), c = byIndex.get(index), why = [];
    if (!Number.isSafeInteger(index) || !c) why.push(B.ELEMENT_INVALID);
    if (twice.has(index)) why.push(B.ELEMENT_LISTED_TWICE);
    if (c && c.pointer !== 0) why.push(B.ALREADY_RIGID);
    if (c && c.bend !== 0) why.push(B.HAS_BEND);
    const weightText = rigidFieldText(a?.weight, FIELD_WIDTHS[0]), typeText = rigidFieldText(a?.type, FIELD_WIDTHS[1]);
    if (weightText === null || typeText === null) why.push(B.VALUE_NOT_EXACT);
    else if (!Number.isInteger(a.type) || a.type < 0 || a.type > 4) why.push(B.TYPE_NOT_KNOWN);
    if (!template) why.push(B.TEMPLATE_REQUIRED);
    else if (template.tail.trim() !== '') why.push(B.TEMPLATE_NOT_TWO_FIELDS);
    if (why.length) { refused.push(deepFreeze({ parsedElementIndex: index, blockers: [...new Set(why)] })); continue; }
    chosenAdds.push({ c, weight: Number(a.weight), type: Number(a.type), rowText: weightText + typeText + template.tail });
  }
  for (const r of removes || []) {
    const index = Number(r?.parsedElementIndex), c = byIndex.get(index), why = [];
    if (!Number.isSafeInteger(index) || !c) why.push(B.ELEMENT_INVALID);
    if (twice.has(index)) why.push(B.ELEMENT_LISTED_TWICE);
    if (c && c.pointer === 0) why.push(B.NOT_RIGID);
    if (why.length) { refused.push(deepFreeze({ parsedElementIndex: index, blockers: [...new Set(why)] })); continue; }
    chosenRemoves.push({ c });
  }
  chosenAdds.sort((a, b) => a.c.parsedElementIndex - b.c.parsedElementIndex);
  chosenRemoves.sort((a, b) => a.c.pointer - b.c.pointer);
  const gone = chosenRemoves.map((r) => r.c.pointer);
  const kept = (rowCountBefore || 0) - gone.length;
  const newAdds = chosenAdds.map((a, i) => deepFreeze({ parsedElementIndex: a.c.parsedElementIndex, from: a.c.from, to: a.c.to,
    pointer: kept + i + 1, weight: a.weight, type: a.type, rowText: a.rowText }));
  if ((rowCountBefore || 0) + newAdds.length > I13_MAX) blockers.push(B.POINTER_OVERFLOW);
  // Every element pointer that changes: an added rigid's (0 -> its new row), a removed one's (-> 0), and each rigid above a
  // removed row (down by the rows removed below it).
  const addAt = new Map(newAdds.map((a) => [a.parsedElementIndex, a.pointer]));
  const goneSet = new Set(gone);
  const moves = [];
  for (const c of custody || []) {
    const newPointer = addAt.has(c.parsedElementIndex) ? addAt.get(c.parsedElementIndex)
      : goneSet.has(c.pointer) ? 0 : c.pointer > 0 ? c.pointer - gone.filter((p) => p < c.pointer).length : 0;
    if (newPointer !== c.pointer) {
      moves.push(deepFreeze({ parsedElementIndex: c.parsedElementIndex, from: c.from, to: c.to, oldPointer: c.pointer, newPointer,
        pointerField: c.pointerField }));
    }
  }
  const planned = !blockers.length;
  const n = planned ? newAdds.length - gone.length : 0;
  return deepFreeze({
    schema: CII_WRITER_2_RIGID_SCHEMA, policy: CII_WRITER_2_RIGID_POLICY,
    ready: planned && (newAdds.length + gone.length) > 0, blockers: [...new Set(blockers)],
    adds: planned ? newAdds : [],
    removes: planned ? chosenRemoves.map((r) => ({ parsedElementIndex: r.c.parsedElementIndex, from: r.c.from, to: r.c.to, pointer: r.c.pointer })) : [],
    moves: planned ? moves : [],
    refused: planned ? refused : listed.map((parsedElementIndex) => ({ parsedElementIndex, blockers: [...new Set(blockers)] })),
    rowCountBefore, rowCountAfter: (rowCountBefore || 0) + n, controlCountBefore, controlCountAfter: (controlCountBefore || 0) + n,
    template: template ? { row: template.row, lineEnding: template.lineEnding } : null,
  });
}

export const _test = Object.freeze({ markerName, sectionRow, sameNumber, printedExactly, i13 });
