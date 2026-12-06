/* CIIFR Compare & Transfer, steps M2b-1 to M2b-4: exact reader of the auxiliary records an element points to.
 * Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.7, §6.2 rows 7-11, §6.2.1 (BEND), §6.2.2 (reducers, flanges,
 * allowables), §6.2.3 (displacements, forces: node vector records) and §6.2.4 (equipment). Read only.
 *
 * Layout (measured on the public files in the repo; never guessed):
 * - ELEMENTS are fixed 15-row blocks; block rows 12-14 hold the pointers (6, 6 and 3 numbers in every measured file, as
 *   tabs/cii-workspace/cii-workspace-auxiliary.js reads them).
 * - A pointer is the 1-based index of a fixed-size record block in its section, 0 = none. Record order is not element
 *   order in CAESAR-written files, so records are always reached through the pointer.
 * - The record size depends on the CII version (reducers: 1 row in v11, 2 in v14; allowables: 26 rows in v11, 28 in v14),
 *   so each family lists the versions it was measured on. A family with records on a version not listed is BLOCKED.
 * - A flange record (v14) has a name line, which may be blank; blank lines therefore count inside FLANGES.
 * Fail-closed: any custody conflict (row count, CONTROL count, pointer unreadable, out of range or shared, a record no element
 * points to, an unreadable row, a version not measured) makes the whole family BLOCKED with a code; nothing is read in part.
 * The shared parser (parser/sections/*.js) is not used (note §6.2.1).
 * Input: CII text (one char per byte, latin1). Output: { kind, state: 'READ' | 'BLOCKED', code, conflicts, version,
 * elements: [{ number, from, to, pointer }], recordCount, byElement: Map(element number -> record) }. */
import { decodeCiiNumericRow } from '../../../../../parser/fixed-field.js';
import { rowValueSpans } from './record-spans.js';

const ELEMENT_BLOCK_ROWS = 15;
const POINTER_ROW_LENGTH = Object.freeze({ 12: 6, 13: 6, 14: 3 }); // measured in all 9 public files
const TEXT = 'text';                                                // a row shape: one text line (may be blank)
const field = (name, label, row, column, kind = 'value') => Object.freeze({ name, label, row, column, kind });
const repeat = (n, shape) => Array.from({ length: n }, () => shape);

/** Field list of a record shape: the named fields where known, the others "<noun> row r field f" (1-based). */
function fieldsFor(noun, shape, named = []) {
  const byPlace = new Map(named.map((f) => [f.row + ':' + f.column, f]));
  const out = [];
  shape.forEach((n, r) => {
    if (n === TEXT) { out.push(byPlace.get(r + ':0') || field('r' + (r + 1), noun + ' row ' + (r + 1) + ' text', r, 0, TEXT)); return; }
    for (let c = 0; c < n; c += 1) out.push(byPlace.get(r + ':' + c) || field('r' + (r + 1) + 'f' + (c + 1), noun + ' row ' + (r + 1) + ' field ' + (c + 1), r, c));
  });
  return Object.freeze(out);
}
function family(spec) {
  const versions = {};
  for (const [v, shape] of Object.entries(spec.versions)) {
    versions[v] = Object.freeze({ rowShape: Object.freeze(shape), fields: fieldsFor(spec.noun, shape, spec.named || []) });
  }
  return Object.freeze({ ...spec, versions: Object.freeze(versions) });
}

const BEND_FIELDS = [
  // Names as the 3DC CII writer stores them (inputxml_to_cii2019.py BendAux); the last three are written as 0 there.
  field('radius', 'Bend radius', 0, 0), field('type', 'Bend type code', 0, 1),
  field('angle1', 'Bend angle 1', 0, 2), field('node1', 'Bend node 1', 0, 3, 'node'),
  field('angle2', 'Bend angle 2', 0, 4), field('node2', 'Bend node 2', 0, 5, 'node'),
  field('angle3', 'Bend angle 3', 1, 0), field('node3', 'Bend node 3', 1, 1, 'node'),
  field('numMiter', 'Bend miter points', 1, 2), field('fittingThickness', 'Bend fitting thickness', 1, 3),
  field('kFactor', 'Bend K-factor', 1, 4), field('r2f6', 'Bend row 2 field 6', 1, 5),
  field('r3f1', 'Bend row 3 field 1', 2, 0), field('r3f2', 'Bend row 3 field 2', 2, 1),
];
// Displacement and force records (note §6.2.3, measured on SOURCE 3, TARGET 3-1 and T.CII, the same in v11 and v14):
// 2 node slots, each a node line (1 number) and 9 vector lines of 6 numbers = 20 lines.
export const VECTOR_SLOT_ROWS = 10, VECTOR_COUNT = 9, VECTOR_COMPONENTS = 6;
const VECTOR_SHAPE = Object.freeze([1, ...repeat(VECTOR_COUNT, VECTOR_COMPONENTS), 1, ...repeat(VECTOR_COUNT, VECTOR_COMPONENTS)]);
const SLOT_VALUES = 1 + VECTOR_COUNT * VECTOR_COMPONENTS;   // flat values per slot: node + 54
// Equipment records (note §6.2.4, measured on the CAESAR-written 1001-P and AML-78-SYS_007, v11, 6 records): 6 rows,
// 34 values; value 1 is the equipment's node (an end of the owning element), so the record is node-owned like a vector slot.
export const EQUIPMENT_SHAPE = Object.freeze([6, 6, 5, 6, 6, 5]);
// The 3DC writer writes [second diameter, 0, angle, 0, 0]; CAESAR (SOURCE 3) stores the far-end wall in field 2.
const REDUCER_FIELDS = [field('od2', 'Reducer far-end OD', 0, 0), field('wall2', 'Reducer far-end wall', 0, 1),
  field('angle', 'Reducer angle', 0, 2)];

/** Families compared from exact records. pointerRow/pointerField: ELEMENTS block row and 0-based field; controlRow/
 * controlField: the CONTROL row (0-based) and field holding the record count; versions: rows per record and numbers per row. */
export const AUX_LAYOUT = Object.freeze({
  BEND: family({ section: 'BEND', noun: 'Bend', family: 'Bends', pointerRow: 12, pointerField: 0, controlRow: 1, controlField: 0,
    versions: { 11: [6, 6, 2], 14: [6, 6, 2] }, named: BEND_FIELDS }),
  REDUCER: family({ section: 'REDUCERS', noun: 'Reducer', family: 'Reducers', pointerRow: 14, pointerField: 0, controlRow: 0, controlField: 4,
    versions: { 11: [5], 14: [5, 5] }, named: REDUCER_FIELDS }),
  FLANGE: family({ section: 'FLANGES', noun: 'Flange', family: 'Flanges', pointerRow: 14, pointerField: 1, controlRow: 0, controlField: 5,
    keepBlankRows: true, versions: { 14: [5, 6, 3, TEXT, ...repeat(8, 6)] }, named: [field('name', 'Flange name', 3, 0, TEXT)] }),
  ALLOWABLE: family({ section: 'ALLOWBLS', noun: 'Allowables', family: 'Allowables', pointerRow: 13, pointerField: 3, controlRow: 2, controlField: 3,
    versions: { 11: [...repeat(25, 6), 3], 14: [...repeat(25, 6), 2, 6, 6] } }),
  DISPLMNT: family({ section: 'DISPLMNT', noun: 'Displacement', family: 'Displacements', pointerRow: 12, pointerField: 4, controlRow: 1,
    controlField: 4, versions: { 11: VECTOR_SHAPE, 14: VECTOR_SHAPE }, nodeSlots: 2, slotValues: SLOT_VALUES, slotRows: VECTOR_SLOT_ROWS,
    emptyValue: 9999.99 }),
  FORCMNT: family({ section: 'FORCMNT', noun: 'Force', family: 'Forces', pointerRow: 12, pointerField: 5, controlRow: 1,
    controlField: 5, versions: { 11: VECTOR_SHAPE, 14: VECTOR_SHAPE }, nodeSlots: 2, slotValues: SLOT_VALUES, slotRows: VECTOR_SLOT_ROWS,
    emptyValue: 0 }),
  // One slot, whose node must be set (no record with node 0 was measured) and must be an end of the owning element (measured:
  // TO 5 times, FROM once; review round 1 N1: another node means the layout was misread, so the family is BLOCKED).
  EQUIPMNT: family({ section: 'EQUIPMNT', noun: 'Equipment', family: 'Equipment', pointerRow: 14, pointerField: 2, controlRow: 3,
    controlField: 0, versions: { 11: EQUIPMENT_SHAPE }, nodeSlots: 1, slotValues: 34, slotRows: EQUIPMENT_SHAPE.length, nodeRequired: true,
    nodeAtElementEnd: true }),
});

/** Families with no record in any public file: their layout is not measured, so their presence is reported, never compared.
 * Pointer and CONTROL places as tabs/cii-workspace/cii-workspace-find-replace-v14-aux-authority.js lists them. */
export const UNMEASURED_FAMILIES = Object.freeze([
  Object.freeze({ section: 'EXPJT', family: 'Expansion joints', pointerRow: 12, pointerField: 2, controlRow: 1, controlField: 2 }),
  Object.freeze({ section: 'UNIFORM', family: 'Uniform loads', pointerRow: 13, pointerField: 0, controlRow: 2, controlField: 0 }),
  Object.freeze({ section: 'WIND', family: 'Wind', pointerRow: 13, pointerField: 1, controlRow: 2, controlField: 1 }),
  Object.freeze({ section: 'OFFSETS', family: 'Offsets', pointerRow: 13, pointerField: 2, controlRow: 2, controlField: 2 }),
]);

/** Every line of the text with its 1-based line number and character (= byte, latin1) range. */
function indexLines(text) {
  const out = []; const re = /\r?\n/g; let start = 0; let m;
  while ((m = re.exec(text))) { out.push({ text: text.slice(start, m.index), line: out.length + 1, start, end: m.index }); start = m.index + m[0].length; }
  out.push({ text: text.slice(start), line: out.length + 1, start, end: text.length });
  return out;
}
/** The data rows of section `name` (non-empty rows, as the engine's sectionRows reads them; all rows with keepBlank). */
function sectionRows(lines, name, keepBlank = false) {
  const marker = new RegExp('^\\s*#\\$\\s*' + name.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&') + '\\s*$', 'i');
  const at = lines.findIndex((l) => marker.test(l.text));
  if (at < 0) return [];
  const rows = [];
  for (let i = at + 1; i < lines.length && !/^\s*#\$/.test(lines[i].text); i += 1) if (keepBlank || lines[i].text.trim()) rows.push(lines[i]);
  // A section that ends the file may be followed by the last (empty) line of the text; it is not a row.
  if (keepBlank) while (rows.length && !rows[rows.length - 1].text.trim() && rows[rows.length - 1].end === lines[lines.length - 1].end) rows.pop();
  // Every record has number rows, so a section of blank lines only holds no record (review round 1: a stray blank line in an
  // empty FLANGES section is not a flange record; inside a section with records it still breaks the row count).
  if (keepBlank && rows.every((r) => !r.text.trim())) return [];
  return rows;
}
const conflict = (list, code, details = {}) => list.push(Object.freeze({ code, ...details }));
/** CONTROL row `row`, field `f`, or NaN when it cannot be read. */
function controlValue(lines, row, f) {
  const value = decodeCiiNumericRow(sectionRows(lines, 'CONTROL')[row]?.text)?.[f];
  return typeof value === 'number' ? value : NaN;
}
/** The CII version (VERSION row 1, field 2: 11.0000 or 14.0000), or null. */
export function ciiVersion(text) {
  const lines = indexLines(String(text ?? ''));
  const v = decodeCiiNumericRow(sectionRows(lines, 'VERSION')[0]?.text)?.[1];
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
}

/** Element blocks: FROM, TO and the pointer of this family, numbered from 1 in file order (the map's element numbers). */
function elementBlocks(lines, layout, prefix, conflicts) {
  const rows = sectionRows(lines, 'ELEMENTS');
  if (rows.length % ELEMENT_BLOCK_ROWS) conflict(conflicts, 'AUX_ELEMENT_BLOCK_ROW_COUNT_NOT_MULTIPLE_OF_15', { rowCount: rows.length });
  const out = [];
  for (let o = 0; o + ELEMENT_BLOCK_ROWS <= rows.length; o += ELEMENT_BLOCK_ROWS) {
    const number = o / ELEMENT_BLOCK_ROWS + 1;
    const head = decodeCiiNumericRow(rows[o].text);
    const pointers = decodeCiiNumericRow(rows[o + layout.pointerRow].text);
    // A blank field decodes to null, which is not "no record" (0); a pointer row of another length is unreadable.
    const raw = pointers?.length === POINTER_ROW_LENGTH[layout.pointerRow] ? pointers[layout.pointerField] : null;
    const pointer = typeof raw === 'number' ? raw : NaN;
    if (!head || !Number.isFinite(head[0]) || !Number.isFinite(head[1])) { conflict(conflicts, 'AUX_ELEMENT_HEADER_UNREADABLE', { element: number }); continue; }
    if (!Number.isSafeInteger(pointer) || pointer < 0) conflict(conflicts, prefix + '_POINTER_UNREADABLE', { element: number });
    out.push(Object.freeze({ number, from: String(Math.round(head[0])), to: String(Math.round(head[1])),
      pointer: Number.isSafeInteger(pointer) && pointer > 0 ? pointer : 0 }));
  }
  return out;
}

/** The byte span of each value of a record (M3b): a number's fixed-width field, null for a text row or a row whose fixed
 * columns do not give the values read (record-spans.js). */
function recordValueSpans(rows, shape) {
  const spans = [];
  for (let r = 0; r < shape.length; r += 1) {
    if (shape[r] === TEXT) { spans.push(null); continue; }
    spans.push(...rowValueSpans(rows[r], decodeCiiNumericRow(rows[r].text)));
  }
  return spans;
}

/** The values of one record (numbers, and the trimmed text of a text row), or null when a row is not the measured shape. */
function decodeRecord(rows, shape) {
  const values = [];
  for (let r = 0; r < shape.length; r += 1) {
    if (shape[r] === TEXT) {
      // A text row holds any text, or nothing: a name such as "150" is a valid name (review round 1). A record out of place is
      // caught by the number rows around the text row (exact counts per row) and by the section row count.
      values.push(rows[r].text.trim());
      continue;
    }
    const row = decodeCiiNumericRow(rows[r].text);
    if (!row || row.length !== shape[r] || !row.every(Number.isFinite)) return null;
    values.push(...row);
  }
  return values;
}

function bindRecords(blocks, rows, layout, shape, prefix, conflicts, controlCount) {
  const size = shape.length; const byElement = new Map(); const owner = new Map();
  const recordCount = Math.floor(rows.length / size);
  if (rows.length % size) conflict(conflicts, prefix + '_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_' + size, { rowCount: rows.length });
  // Custody measured in every public file (note §6.2.1, §6.2.2): CONTROL count = record count, every record has one element.
  if (!Number.isSafeInteger(controlCount) || controlCount < 0) conflict(conflicts, prefix + '_CONTROL_COUNT_UNREADABLE');
  else if (controlCount !== rows.length / size) conflict(conflicts, prefix + '_CONTROL_COUNT_MISMATCH', { controlCount, rowCount: rows.length });
  for (const block of blocks) {
    const p = block.pointer;
    if (!p) continue;
    if (p > recordCount) { conflict(conflicts, prefix + '_POINTER_OUT_OF_RANGE', { element: block.number, pointer: p, recordCount }); continue; }
    if (owner.has(p)) { conflict(conflicts, prefix + '_POINTER_SHARED', { pointer: p, elements: [owner.get(p), block.number] }); continue; }
    owner.set(p, block.number);
    const span = rows.slice((p - 1) * size, p * size);
    const values = decodeRecord(span, shape);
    // A node line holds a node number: a whole number >= 0 (0 = slot not used), > 0 where the node is required (equipment).
    const nodesOk = !layout.nodeSlots || Array.from({ length: layout.nodeSlots }, (_, k) => values?.[k * layout.slotValues])
      .every((n) => Number.isSafeInteger(n) && (layout.nodeRequired ? n > 0 : n >= 0));
    if (!values || !nodesOk) { conflict(conflicts, prefix + '_RECORD_UNREADABLE', { element: block.number, pointer: p }); continue; }
    if (layout.nodeAtElementEnd && ![block.from, block.to].includes(String(values[0]))) {
      conflict(conflicts, prefix + '_NODE_NOT_ELEMENT_END', { element: block.number, pointer: p, node: String(values[0]), from: block.from, to: block.to }); continue;
    }
    // A slot with node 0 is not used, so its values must be the measured empty value (9999.99 displacement, 0 force):
    // anything else would be data read as nothing (review N1), so the family is BLOCKED.
    const sv = layout.slotValues;
    const hidden = Array.from({ length: layout.nodeSlots || 0 }, (_, k) => k).filter((k) => values[k * sv] === 0
      && values.slice(k * sv + 1, (k + 1) * sv).some((v) => v !== layout.emptyValue));
    if (hidden.length) { conflict(conflicts, prefix + '_UNUSED_SLOT_HAS_VALUES', { element: block.number, pointer: p, slots: hidden.map((k) => k + 1) }); continue; }
    byElement.set(block.number, Object.freeze({ element: block.number, from: block.from, to: block.to, pointer: p,
      values: Object.freeze(values), valueSpans: Object.freeze(recordValueSpans(span, shape)),
      rows: Object.freeze(span.map((r) => r.text)), rowLines: Object.freeze(span.map((r) => r.line)),
      lines: Object.freeze([span[0].line, span[size - 1].line]), byteRange: Object.freeze([span[0].start, span[size - 1].end]) }));
  }
  const unreferenced = [];
  for (let p = 1; p <= recordCount; p += 1) if (!owner.has(p)) unreferenced.push(p);
  if (unreferenced.length) conflict(conflicts, prefix + '_RECORD_UNREFERENCED', { records: unreferenced.slice(0, 10), count: unreferenced.length });
  return { byElement, recordCount };
}

/** Read every record of family `kind` (a key of AUX_LAYOUT) that an element points to. */
export function readAuxRecords(text, kind) {
  const layout = AUX_LAYOUT[kind];
  if (!layout) throw new Error('CIIFR_AUX_KIND_UNKNOWN:' + kind);
  const lines = indexLines(String(text ?? ''));
  const conflicts = [];
  const version = ciiVersion(text);
  const blocks = elementBlocks(lines, layout, kind, conflicts);
  const rows = sectionRows(lines, layout.section, Boolean(layout.keepBlankRows));
  const controlCount = controlValue(lines, layout.controlRow, layout.controlField);
  const measured = layout.versions[String(version)];
  let bound = { byElement: new Map(), recordCount: 0 };
  if (measured) bound = bindRecords(blocks, rows, layout, measured.rowShape, kind, conflicts, controlCount);
  else if (rows.length || blocks.some((b) => b.pointer) || controlCount !== 0) {
    // Records exist on a version this family was not measured on: never read them with another version's layout.
    conflict(conflicts, kind + '_VERSION_NOT_MEASURED', { version, measured: Object.keys(layout.versions) });
  }
  const blocked = conflicts.length > 0;
  return Object.freeze({ kind, state: blocked ? 'BLOCKED' : 'READ', code: blocked ? conflicts[0].code : null,
    conflicts: Object.freeze(conflicts), version, fields: measured?.fields || Object.freeze([]), elements: Object.freeze(blocks),
    recordCount: bound.recordCount, byElement: blocked ? new Map() : bound.byElement });
}

/** The families of UNMEASURED_FAMILIES that this file has any record of (section rows, an element pointer, a pointer that cannot
 * be read, or a CONTROL count other than 0), each with what was found. Read only; nothing of them is compared.
 * Only a clear 0 in a pointer row of the measured length means "none" (review round 1: a blank, short or unreadable pointer row
 * cannot show that the element has no such record, so it names the family). */
export function presentUnmeasuredFamilies(text) {
  const lines = indexLines(String(text ?? ''));
  const elements = sectionRows(lines, 'ELEMENTS');
  return UNMEASURED_FAMILIES.map((f) => {
    let pointers = 0, unreadable = 0;
    for (let o = 0; o + ELEMENT_BLOCK_ROWS <= elements.length; o += ELEMENT_BLOCK_ROWS) {
      const row = decodeCiiNumericRow(elements[o + f.pointerRow]?.text);
      const v = row?.length === POINTER_ROW_LENGTH[f.pointerRow] ? row[f.pointerField] : null;
      if (typeof v !== 'number' || !Number.isFinite(v)) unreadable += 1;
      else if (v !== 0) pointers += 1;
    }
    const rows = sectionRows(lines, f.section).length, control = controlValue(lines, f.controlRow, f.controlField);
    return { ...f, rows, pointers, unreadable, control };
  }).filter((f) => f.rows || f.pointers || f.unreadable || f.control !== 0);
}

/** The used node slots of a node-owned read (readAuxRecords with DISPLMNT, FORCMNT or EQUIPMNT), by node:
 * Map(node text -> [{ node, element, from, to, pointer, slot (1-based), values (the slot's values after its node), lines }]).
 * A slot with node 0 is not used. Nothing is merged: two records at one node stay two entries (note §6.2.3). */
export function nodeVectorRecords(read) {
  const out = new Map();
  const { nodeSlots, slotValues: sv, slotRows: sr } = AUX_LAYOUT[read.kind];
  for (const record of read.byElement.values()) {
    for (let k = 0; k < nodeSlots; k += 1) {
      const node = record.values[k * sv];
      if (!node) continue;
      const first = record.rowLines[k * sr], last = record.rowLines[k * sr + sr - 1];
      const entry = Object.freeze({ node: String(node), element: record.element, from: record.from, to: record.to, pointer: record.pointer,
        slot: k + 1, values: Object.freeze(record.values.slice(k * sv + 1, (k + 1) * sv)),
        valueSpans: Object.freeze(record.valueSpans.slice(k * sv + 1, (k + 1) * sv)), lines: Object.freeze([first, last]) });
      out.set(entry.node, [...(out.get(entry.node) || []), entry]);
    }
  }
  return out;
}
