/* CIIFR Compare & Transfer, step M3b: the byte span of every value of a fixed-width CII record row.
 * Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.9, §7.2 (M3b). Read only, pure.
 *
 * CII number rows are Fortran fixed-width: the first field 15 characters, the others 13 (the engine's CII_SIX_FIELD_WIDTHS).
 * Measured on every public file (M3b survey): record rows are exactly that wide, and v14 numbers may touch
 * ("0.000000E+00-2.020200E+00"), so only the fixed columns give the true fields. A value's span is given only when the fixed
 * columns of its row decode to exactly the values the reader read; otherwise the row has no spans (null), and nothing in it
 * can be written. */
import { CII_SIX_FIELD_WIDTHS, decodeFixedFields, parseFortranNumber } from '../../../../../parser/fixed-field.js';

export const FIELD_WIDTHS = CII_SIX_FIELD_WIDTHS;

/** [start, end) of field `column` (0-based) inside a row. */
export function columnSpan(column) {
  const start = FIELD_WIDTHS.slice(0, column).reduce((a, b) => a + b, 0);
  return [start, start + FIELD_WIDTHS[column]];
}

/**
 * Absolute byte spans of the `values` of one row.
 * input: line { text, start } (start: the row's first byte in the file), values: the numbers the reader read from it.
 * output: [[start, end], ...] (one per value), or an array of nulls when the fixed columns do not give exactly those values.
 */
export function rowValueSpans(line, values) {
  const n = values.length;
  const none = () => Array.from({ length: n }, () => null);
  if (!Number.isSafeInteger(line?.start) || n < 1 || n > FIELD_WIDTHS.length) return none();
  const need = columnSpan(n - 1)[1];
  if (line.text.length < need || line.text.slice(need).trim()) return none();
  const cells = decodeFixedFields(line.text, FIELD_WIDTHS.slice(0, n));
  if (!cells.every((cell, i) => parseFortranNumber(cell) === values[i])) return none();
  return values.map((_, i) => { const [a, b] = columnSpan(i); return [line.start + a, line.start + b]; });
}
