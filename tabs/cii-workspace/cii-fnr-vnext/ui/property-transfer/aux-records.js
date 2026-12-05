/* CIIFR Compare & Transfer, step M2b-1: exact reader of the auxiliary records an element points to.
 * Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.4, §6.2 row 7 and §6.2.1 (the measured BEND layout). Read only.
 *
 * Layout (measured on EF-05, BM2, RMS-BLOW-1 and three CAESAR-written files; never guessed):
 * - ELEMENTS are fixed 15-row blocks; block rows 12-14 hold the pointers (as tabs/cii-workspace/cii-workspace-auxiliary.js
 *   reads them). The BEND pointer is block row 12, field 0.
 * - A pointer is the 1-based index of a fixed-size record block in its section (BEND: 3 rows), 0 = none. Record order is
 *   not element order in CAESAR-written files, so records are always reached through the pointer.
 * Fail-closed: any custody conflict (row count, CONTROL count, pointer unreadable, out of range or shared, a record no element
 * points to, an unreadable row) makes the whole family
 * BLOCKED with a code; nothing is read in part. The shared parser (parser/sections/bends.js) is not used: it reads one
 * bend per row and takes the radius for an element index (note §6.2.1).
 * Input: CII text (one char per byte, latin1). Output: { kind, state: 'READ' | 'BLOCKED', code, conflicts,
 * elements: [{ number, from, to, pointer }], recordCount, byElement: Map(element number -> record) }. */
import { decodeCiiNumericRow } from '../../../../../parser/fixed-field.js';

const ELEMENT_BLOCK_ROWS = 15;
const field = (name, label, row, column, kind = 'value') => Object.freeze({ name, label, row, column, kind });
export const AUX_LAYOUT = Object.freeze({
  BEND: Object.freeze({
    section: 'BEND', noun: 'Bend', rowShape: Object.freeze([6, 6, 2]), pointerRow: 12, pointerField: 0, pointerRowLength: 6,
    controlRow: 1, controlField: 0, // CONTROL row 2, field 1 = number of BEND records (measured in all 7 files)
    // Names as the 3DC CII writer stores them (inputxml_to_cii2019.py BendAux); the last three are written as 0 there.
    fields: Object.freeze([
      field('radius', 'Bend radius', 0, 0), field('type', 'Bend type code', 0, 1),
      field('angle1', 'Bend angle 1', 0, 2), field('node1', 'Bend node 1', 0, 3, 'node'),
      field('angle2', 'Bend angle 2', 0, 4), field('node2', 'Bend node 2', 0, 5, 'node'),
      field('angle3', 'Bend angle 3', 1, 0), field('node3', 'Bend node 3', 1, 1, 'node'),
      field('numMiter', 'Bend miter points', 1, 2), field('fittingThickness', 'Bend fitting thickness', 1, 3),
      field('kFactor', 'Bend K-factor', 1, 4), field('r2f6', 'Bend row 2 field 6', 1, 5),
      field('r3f1', 'Bend row 3 field 1', 2, 0), field('r3f2', 'Bend row 3 field 2', 2, 1),
    ]),
  }),
});

/** Every line of the text with its 1-based line number and character (= byte, latin1) range. */
function indexLines(text) {
  const out = []; const re = /\r?\n/g; let start = 0; let m;
  while ((m = re.exec(text))) { out.push({ text: text.slice(start, m.index), line: out.length + 1, start, end: m.index }); start = m.index + m[0].length; }
  out.push({ text: text.slice(start), line: out.length + 1, start, end: text.length });
  return out;
}
/** The non-empty data rows of section `name` (as the engine's sectionRows reads them). */
function sectionRows(lines, name) {
  const marker = new RegExp('^\\s*#\\$\\s*' + name.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&') + '\\s*$', 'i');
  const at = lines.findIndex((l) => marker.test(l.text));
  if (at < 0) return [];
  const rows = [];
  for (let i = at + 1; i < lines.length && !/^\s*#\$/.test(lines[i].text); i += 1) if (lines[i].text.trim()) rows.push(lines[i]);
  return rows;
}
const conflict = (list, code, details = {}) => list.push(Object.freeze({ code, ...details }));

/** Element blocks: FROM, TO and the pointer of this family, numbered from 1 in file order (the map's element numbers). */
function elementBlocks(lines, layout, prefix, conflicts) {
  const rows = sectionRows(lines, 'ELEMENTS');
  if (rows.length % ELEMENT_BLOCK_ROWS) conflict(conflicts, 'AUX_ELEMENT_BLOCK_ROW_COUNT_NOT_MULTIPLE_OF_15', { rowCount: rows.length });
  const out = [];
  for (let o = 0; o + ELEMENT_BLOCK_ROWS <= rows.length; o += ELEMENT_BLOCK_ROWS) {
    const number = o / ELEMENT_BLOCK_ROWS + 1;
    const head = decodeCiiNumericRow(rows[o].text);
    const pointers = decodeCiiNumericRow(rows[o + layout.pointerRow].text);
    // The pointer row is 6 numbers in every measured file; a blank field decodes to null, which is not "no record" (0).
    const raw = pointers?.length === layout.pointerRowLength ? pointers[layout.pointerField] : null;
    const pointer = typeof raw === 'number' ? raw : NaN;
    if (!head || !Number.isFinite(head[0]) || !Number.isFinite(head[1])) { conflict(conflicts, 'AUX_ELEMENT_HEADER_UNREADABLE', { element: number }); continue; }
    if (!Number.isSafeInteger(pointer) || pointer < 0) conflict(conflicts, prefix + '_POINTER_UNREADABLE', { element: number });
    out.push(Object.freeze({ number, from: String(Math.round(head[0])), to: String(Math.round(head[1])),
      pointer: Number.isSafeInteger(pointer) && pointer > 0 ? pointer : 0 }));
  }
  return out;
}

/** The decoded numbers of one record, or null when a row is not the measured shape. */
function decodeRecord(rows, shape) {
  const values = [];
  for (let r = 0; r < shape.length; r += 1) {
    const row = decodeCiiNumericRow(rows[r].text);
    if (!row || row.length !== shape[r] || !row.every(Number.isFinite)) return null;
    values.push(...row);
  }
  return values;
}

function bindRecords(blocks, rows, layout, prefix, conflicts, controlCount) {
  const size = layout.rowShape.length; const byElement = new Map(); const owner = new Map();
  const recordCount = Math.floor(rows.length / size);
  if (rows.length % size) conflict(conflicts, prefix + '_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_' + size, { rowCount: rows.length });
  // Custody measured in all 7 files (note §6.2.1): CONTROL count = record count, and every record has exactly one element.
  if (!Number.isSafeInteger(controlCount) || controlCount < 0) conflict(conflicts, prefix + '_CONTROL_COUNT_UNREADABLE');
  else if (controlCount !== rows.length / size) conflict(conflicts, prefix + '_CONTROL_COUNT_MISMATCH', { controlCount, rowCount: rows.length });
  for (const block of blocks) {
    const p = block.pointer;
    if (!p) continue;
    if (p > recordCount) { conflict(conflicts, prefix + '_POINTER_OUT_OF_RANGE', { element: block.number, pointer: p, recordCount }); continue; }
    if (owner.has(p)) { conflict(conflicts, prefix + '_POINTER_SHARED', { pointer: p, elements: [owner.get(p), block.number] }); continue; }
    owner.set(p, block.number);
    const span = rows.slice((p - 1) * size, p * size);
    const values = decodeRecord(span, layout.rowShape);
    if (!values) { conflict(conflicts, prefix + '_RECORD_UNREADABLE', { element: block.number, pointer: p }); continue; }
    byElement.set(block.number, Object.freeze({ element: block.number, from: block.from, to: block.to, pointer: p,
      values: Object.freeze(values), rows: Object.freeze(span.map((r) => r.text)),
      lines: Object.freeze([span[0].line, span[size - 1].line]), byteRange: Object.freeze([span[0].start, span[size - 1].end]) }));
  }
  const unreferenced = [];
  for (let p = 1; p <= recordCount; p += 1) if (!owner.has(p)) unreferenced.push(p);
  if (unreferenced.length) conflict(conflicts, prefix + '_RECORD_UNREFERENCED', { records: unreferenced.slice(0, 10), count: unreferenced.length });
  return { byElement, recordCount };
}
/** CONTROL row `controlRow`, field `controlField`: the record count of the family, or NaN when it cannot be read. */
function controlCount(lines, layout) {
  const row = decodeCiiNumericRow(sectionRows(lines, 'CONTROL')[layout.controlRow]?.text);
  const value = row?.[layout.controlField];
  return typeof value === 'number' ? value : NaN;
}

/** Read every record of family `kind` (a key of AUX_LAYOUT) that an element points to. */
export function readAuxRecords(text, kind) {
  const layout = AUX_LAYOUT[kind];
  if (!layout) throw new Error('CIIFR_AUX_KIND_UNKNOWN:' + kind);
  const lines = indexLines(String(text ?? ''));
  const conflicts = [];
  const blocks = elementBlocks(lines, layout, kind, conflicts);
  const { byElement, recordCount } = bindRecords(blocks, sectionRows(lines, layout.section), layout, kind, conflicts,
    controlCount(lines, layout));
  const blocked = conflicts.length > 0;
  return Object.freeze({ kind, state: blocked ? 'BLOCKED' : 'READ', code: blocked ? conflicts[0].code : null,
    conflicts: Object.freeze(conflicts), elements: Object.freeze(blocks), recordCount,
    byElement: blocked ? new Map() : byElement });
}
