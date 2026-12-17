/* CIIFR Compare & Transfer, step M3b (concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.9, §7.2): writes SOURCE values into the
 * EXISTING number fields of the records TARGET already has (bends, reducers, flanges, allowables, displacements, forces,
 * hangers, and equipment by place under equipment-rule.js (Rev 4.12); nozzles are compared, not written: their fields are not
 * named yet, review round 1 S1). Pure; the engine has no writer for these records, so this module patches the fields itself,
 * one fixed-width field at a time, and the engine stays unchanged (survey D:/t/m3b-measure/SURVEY.md).
 *
 * Rules (survey §4-§5):
 * - only a number field the report row names by its TARGET byte span (record-spans.js) is written; node fields (bend nodes,
 *   hanger free anchors and connecting node), text fields (flange name, hanger TAG and GUID), pointers and CONTROL counts
 *   never are; no record is created or deleted (M4);
 * - the value is printed in the style of the field it replaces: E-format with the same number of digits (every v14 record:
 *   CAESAR's own text in 100 % of the measured fields), a whole number in an integer field (the hanger I13 fields; a value
 *   that is not whole is not written), or the engine's 6-significant print (formatCiiWriterSig6) for a fixed decimal field;
 *   a value that style cannot hold exactly, or that does not fit the field, is not written (listed with a reason);
 * - a value of the same length goes where the old one sat (some files pad both sides); otherwise it is right-aligned;
 * - a value never touches the number before it when the TARGET field had a space: a full-width negative E-format value
 *   ("-2.020200E+00") would, and the engine's reader then loses the record (measured: S1 reads 28 bends, its copy with a
 *   space 29). Such a value is printed with one digit fewer when that is still exact, otherwise it is not written;
 * - the other way round, a TARGET field CAESAR wrote touching the number before it is not given a space: the engine's reader
 *   would then read a record it skipped before, and the proof's re-read would fail (note §13.8; review round 1, S4);
 * - after the write, the row must still decode, by the reader's own decoder, to the fixed columns (no touching numbers that
 *   the reader would split another way); otherwise the write is refused. */
import { formatCiiWriterSig6 } from '../../../cii-workspace-target-writer.js';
import { decodeCiiNumericRow, parseFortranNumber } from '../../../../../parser/fixed-field.js';
import { rowValueSpans } from './record-spans.js';
import { RECORD_TRANSFER_FAMILIES } from './report-text.js';
import { EQUIPMENT_NODE_LIKE } from './equipment-rule.js';

/** The report families whose fields this module writes (listed in report-text.js, which the page loads too). */
export const RECORD_FAMILIES = RECORD_TRANSFER_FAMILIES;
/** The rule named in the audit for every change of this module. */
export const RECORD_RULE = 'CIIFR_M3B_EXISTING_RECORD_FIELD';
/** Why a record row is not written (note §7.5). */
export const RECORD_NOT_WRITTEN = Object.freeze({
  NODE_FIELD: 'RECORD_NODE_FIELD_NEVER_WRITTEN',       // bend node 1-3: a node number, not a value
  TEXT_FIELD: 'RECORD_TEXT_FIELD_NOT_WRITTEN',         // flange name, hanger TAG and GUID
  NO_FIELD_SPAN: 'RECORD_FIELD_NOT_FIXED_WIDTH',       // the TARGET row's fixed columns do not give the values read
  NOT_EXACT: 'RECORD_VALUE_NOT_EXACT_IN_FIELD',        // the field's style cannot print the SOURCE value exactly (or would touch)
  TARGET_TOUCHING: 'RECORD_TARGET_NUMBERS_TOUCH',      // TARGET's field touches the number before it (§13.8); a space would change the read
  NOT_A_FIELD: 'STRUCTURAL_M4',                        // a record-family row that is no field (e.g. the hanger record count at a node)
  NODE_LIKE: EQUIPMENT_NODE_LIKE,                      // an equipment record holding a node-like value: none of its fields (equipment-rule.js)
});

const latin1 = (bytes, a, b) => { let s = ''; for (let i = a; i < b; i += 1) s += String.fromCharCode(bytes[i]); return s; };

/** E-format with `digits` decimals and a two-digit exponent, as CAESAR prints it ("3.778222E+01"). */
function exponential(value, digits) {
  const [mantissa, raw] = Number(value).toExponential(digits).toUpperCase().split('E');
  const e = Number(raw);
  return mantissa + 'E' + (e < 0 ? '-' : '+') + String(Math.abs(e)).padStart(2, '0');
}

/**
 * The new text of a field: `value` printed in the style of `before` (the field's whole text, padding included), the same
 * width; null when the style cannot print the value exactly or the field is too narrow.
 */
export function formatLike(before, value) {
  if (!Number.isFinite(value)) return null;
  const width = before.length, old = before.trim();
  const e = /^[+-]?\d\.(\d+)E[+-]\d+$/i.exec(old);
  const gap = before[0] === ' ';            // the field did not touch the number before it: keep it so
  let token = null;
  if (/^[+-]?\d+$/.test(old)) {
    // An integer field (Fortran I13, the hanger fields): a whole number only, printed as one (review round 1, S2).
    if (!Number.isSafeInteger(value)) return null;
    token = String(value);
    if (token.length > width || (token.length === width && gap)) return null;
  } else if (e) {
    // Fewer digits than the field's own are tried only to keep the gap; fewer digits than exact are never used.
    for (let d = e[1].length; d >= 1 && token === null; d -= 1) {
      const t = exponential(value, d);
      if (parseFortranNumber(t) !== value) break;
      if (t.length < width || (t.length === width && !gap)) token = t;
    }
    if (token === null) return null;
  } else {
    token = formatCiiWriterSig6(value);
    // (engine fix F1) The engine's print now gives an exact E token for a value from 1e-6 to 1e9 that its 6 decimals (below
    // 1) or 6 significant digits (above) cannot hold (it printed E only outside that range before); a fixed field keeps its
    // own style, so such a value stays refused here, as before.
    const f1E = /E/i.test(token) && Math.abs(value) >= 1e-6 && Math.abs(value) < 1e9;
    if (f1E || parseFortranNumber(token) !== value || token.length > width || (token.length === width && gap)) return null;
  }
  const at = old ? before.indexOf(old) : -1;
  if (at >= 0 && token.length === old.length) return before.slice(0, at) + token + before.slice(at + old.length);
  return token.padStart(width, ' ');
}

/**
 * The change of one report row (no bytes written): { byteStart, byteEnd, before, after, value } or { reason }.
 * input: row (a report row of a RECORD_FAMILIES family), targetBytes (the TARGET the report was made of).
 */
export function planRecordField(row, targetBytes) {
  if (row.fieldKind === 'node' || / \(offset from TO\)$/.test(row.property || '')) return { reason: RECORD_NOT_WRITTEN.NODE_FIELD };
  if (row.fieldKind === 'text') return { reason: RECORD_NOT_WRITTEN.TEXT_FIELD };
  // Equipment (Rev 4.12): the report marks every row of a record that holds a node-like value (equipment-rule.js).
  if (row.family === 'Equipment' && row.nodeLikeRecord) return { reason: RECORD_NOT_WRITTEN.NODE_LIKE };
  // A row with no SOURCE number is no record field (the engine's "Hanger record count at node"): records added or removed are M4.
  if (row.sourceNumber === undefined) return { reason: RECORD_NOT_WRITTEN.NOT_A_FIELD };
  const span = row.targetSpan;
  if (!Array.isArray(span) || !Number.isSafeInteger(span[0]) || !(span[1] > span[0]) || span[1] > targetBytes.length) {
    return { reason: RECORD_NOT_WRITTEN.NO_FIELD_SPAN };
  }
  const value = Number(row.sourceNumber);
  const before = latin1(targetBytes, span[0], span[1]);
  const after = formatLike(before, value);
  if (after === null) return { reason: RECORD_NOT_WRITTEN.NOT_EXACT };
  // TARGET's field touches the number before it (CAESAR's v14 rows, §13.8): the engine's reader skips that record. A new
  // leading space would make it read the record, so the re-read would differ; the row is listed, not offered (review S4).
  const prev = span[0] > 0 ? targetBytes[span[0] - 1] : 0x0a;
  if (before[0] !== ' ' && ![0x20, 0x0a, 0x0d].includes(prev) && after[0] === ' ') return { reason: RECORD_NOT_WRITTEN.TARGET_TOUCHING };
  return { byteStart: span[0], byteEnd: span[1], before, after, value };
}

/** The line around byte `at`: { text, start }. */
function lineAt(bytes, at) {
  let a = at, b = at;
  while (a > 0 && bytes[a - 1] !== 0x0a) a -= 1;
  while (b < bytes.length && bytes[b] !== 0x0a && bytes[b] !== 0x0d) b += 1;
  return { text: latin1(bytes, a, b), start: a };
}

/**
 * Write the planned record changes into `bytes` (a copy of TARGET, or the engine's new TARGET; same length after).
 * Each field must still hold its planned `before` text (the TARGET the plan read); two changes may not share a field.
 * output: a new Uint8Array. Throws CIIFR_M3B_* codes when a field moved, two changes overlap, or a row would not read back.
 */
export function applyRecordFields(bytes, changes) {
  const out = bytes.slice();
  const fail = (code, change) => { const error = new Error(code + ':' + change.byteStart); error.code = code; throw error; };
  const sorted = [...changes].sort((a, b) => a.byteStart - b.byteStart);
  sorted.forEach((c, i) => { if (i && c.byteStart < sorted[i - 1].byteEnd) fail('CIIFR_M3B_FIELDS_OVERLAP', c); });
  for (const c of sorted) {
    if (c.after.length !== c.byteEnd - c.byteStart || latin1(out, c.byteStart, c.byteEnd) !== c.before) fail('CIIFR_M3B_TARGET_FIELD_CHANGED', c);
    for (let i = 0; i < c.after.length; i += 1) out[c.byteStart + i] = c.after.charCodeAt(i) & 0xff;
  }
  for (const c of sorted) {
    // The row must read back, by the reader's own decoder, with this field holding the value (fixed columns = decoder).
    const line = lineAt(out, c.byteStart);
    const values = decodeCiiNumericRow(line.text);
    const spans = values && values.every(Number.isFinite) ? rowValueSpans(line, values) : [];
    const k = spans.findIndex((s) => s && s[0] === c.byteStart && s[1] === c.byteEnd);
    if (k < 0 || values[k] !== c.value) fail('CIIFR_M3B_ROW_NOT_REREADABLE', c);
  }
  return out;
}
