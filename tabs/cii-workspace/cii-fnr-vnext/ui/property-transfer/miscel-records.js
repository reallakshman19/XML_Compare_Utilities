/* CIIFR Compare & Transfer, step M2b-4: exact reader of the nozzle and hanger records in section MISCEL_1.
 * Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.7, §6.2 row 10, §6.2.4. Read only.
 *
 * Layout (measured on the CAESAR-written files BM_CII_SOURCE (1 hanger), 1001-P (3 hangers) and AML-78-SYS_007 (2 nozzles,
 * 2 hangers), all v11; the 3DC writer cii2019_hanger_miscel_control.py writes and reads the hanger block the same way, and
 * the engine's hanger custody (cii-workspace-hanger.js, layout CAESAR_SYNCHRONIZER_IHGRNODE_FIRST) starts IHGRNODE at the
 * same row). MISCEL_1 rows, in order (blank rows kept, so a blank TAG or GUID row keeps its place):
 *   RRMAT                       ceil(NUMELT / 6) rows of 6 (the last row holds the rest)
 *   per nozzle (NUMNOZ)          4 rows: 6, 6, 4, 4 numbers; value 1 is the nozzle's node
 *   if NOHGRS > 0:
 *     hanger defaults            2 rows: 6, 5
 *     IHGRNODE                   ceil(NOHGRS / 6) packed rows: the node of each hanger, in hanger order
 *     per hanger                 4 rows: HGRDAT 6 + 5 numbers, TAG (text), GUID (text)
 *     IHGRFREE                   1 row of 4 per hanger
 *     IHGRNUM, IHGRTABLE, IHGRSHORT, IHGRCN   ceil(NOHGRS / 6) packed rows each
 *   run options                 4 rows: 6, 6, 6, 1 (not per record: not compared)
 * A file with no nozzle and no hanger (NUMNOZ = NOHGRS = 0) holds no record: MISCEL_1 is not read further.
 * Fail-closed: a version other than v11 with records, an unreadable CONTROL count, a row count other than the layout's,
 * a row not of its shape, or a node that is not a whole number > 0 makes both families BLOCKED with a code.
 * Input: CII text (latin1). Output: { state: 'READ' | 'BLOCKED', code, conflicts, version, nozzleCount, hangerCount,
 *   nozzles: Map(node -> [record]), hangers: Map(node -> [record]), hangerNodes: [node, ...] }. */
import { decodeCiiNumericRow } from '../../../../../parser/fixed-field.js';
import { rowValueSpans } from './record-spans.js';

export const MISCEL_VERSIONS = Object.freeze([11]);
export const NOZZLE_SHAPE = Object.freeze([6, 6, 4, 4]);
const HANGER_DEFAULTS_SHAPE = Object.freeze([6, 5]);
const HGRDAT_SHAPE = Object.freeze([6, 5]);
const IHGRFREE_VALUES = 4;
const PACKED_ARRAYS = Object.freeze(['IHGRNUM', 'IHGRTABLE', 'IHGRSHORT', 'IHGRCN']);
const RUN_OPTIONS_SHAPE = Object.freeze([6, 6, 6, 1]);
const PER_ROW = 6;
// HGRDAT names as the 3DC writer builds them (cii2019_hanger_miscel_control.py _build_hgrdat).
export const HANGER_VALUE_NAMES = Object.freeze([
  'Hanger stiffness', 'Hanger load variation', 'Hanger rigid support', 'Hanger available space', 'Hanger cold load',
  'Hanger hot load', 'Hanger operating load', 'Hanger max travel', 'Hanger multiple load cases', 'Hanger hardware weight',
  'Hanger constant-effort load', 'Hanger TAG', 'Hanger GUID', 'Hanger IHGRFREE 1', 'Hanger IHGRFREE 2', 'Hanger IHGRFREE 3',
  'Hanger IHGRFREE 4', 'Hanger IHGRNUM', 'Hanger IHGRTABLE', 'Hanger IHGRSHORT', 'Hanger IHGRCN']);
/** Label of nozzle value i (0-based, after the node): "Nozzle row r field f" (1-based, as in the record). */
export function nozzleLabel(i) {
  let flat = i + 1;
  for (let r = 0; r < NOZZLE_SHAPE.length; r += 1) {
    if (flat < NOZZLE_SHAPE[r]) return 'Nozzle row ' + (r + 1) + ' field ' + (flat + 1);
    flat -= NOZZLE_SHAPE[r];
  }
  return 'Nozzle value ' + (i + 2);
}

function indexLines(text) {
  const out = []; const re = /\r?\n/g; let start = 0; let m;
  while ((m = re.exec(text))) { out.push({ text: text.slice(start, m.index), line: out.length + 1, start }); start = m.index + m[0].length; }
  out.push({ text: text.slice(start), line: out.length + 1, start });
  return out;
}
function sectionRows(lines, name, keepBlank) {
  // The section marker as the engine and aux-records.js read it (any spacing, any case; review round 1 N2).
  const marker = new RegExp('^\\s*#\\$\\s*' + name + '\\s*$', 'i');
  const at = lines.findIndex((l) => marker.test(l.text));
  if (at < 0) return [];
  const rows = [];
  for (let i = at + 1; i < lines.length && !lines[i].text.trim().startsWith('#$'); i += 1) if (keepBlank || lines[i].text.trim()) rows.push(lines[i]);
  while (rows.length && !rows[rows.length - 1].text.trim()) rows.pop();   // trailing blank lines are not rows
  return rows;
}
const ceilDiv = (n, d) => Math.floor(n / d) + (n % d ? 1 : 0);
const packedShape = (count) => Array.from({ length: ceilDiv(count, PER_ROW) }, (_, r) => Math.min(PER_ROW, count - r * PER_ROW));
const isNode = (v) => Number.isSafeInteger(v) && v > 0;

export function readMiscelRecords(text) {
  const lines = indexLines(String(text ?? ''));
  const conflicts = [];
  const fail = (code, details = {}) => conflicts.push(Object.freeze({ code, ...details }));
  const versionValue = decodeCiiNumericRow(sectionRows(lines, 'VERSION', false)[0]?.text)?.[1];
  const version = typeof versionValue === 'number' && Number.isFinite(versionValue) ? Math.round(versionValue * 1000) / 1000 : null;
  const control = decodeCiiNumericRow(sectionRows(lines, 'CONTROL', false)[0]?.text);
  const [numelt, numnoz, nohgrs] = [control?.[0], control?.[1], control?.[2]];
  const result = (extra = {}) => {
    const blocked = conflicts.length > 0;
    return Object.freeze({ state: blocked ? 'BLOCKED' : 'READ', code: blocked ? conflicts[0].code : null, conflicts: Object.freeze(conflicts),
      version, nozzleCount: Number.isSafeInteger(numnoz) ? numnoz : null, hangerCount: Number.isSafeInteger(nohgrs) ? nohgrs : null,
      nozzles: blocked ? new Map() : extra.nozzles || new Map(), hangers: blocked ? new Map() : extra.hangers || new Map(),
      hangerNodes: blocked ? Object.freeze([]) : Object.freeze(extra.hangerNodes || []) });
  };
  if (![numelt, numnoz, nohgrs].every((v) => Number.isSafeInteger(v) && v >= 0)) { fail('MISCEL_CONTROL_COUNT_UNREADABLE'); return result(); }
  if (numnoz === 0 && nohgrs === 0) return result();
  if (!MISCEL_VERSIONS.includes(version)) { fail('MISCEL_VERSION_NOT_MEASURED', { version, measured: MISCEL_VERSIONS }); return result(); }

  // The row count the layout needs, from the counts alone, checked before anything is built: a corrupted CONTROL count (13
  // characters wide, so up to ~10^12) is refused with a code, never a plan of that size (review round 1 S1).
  const rows = sectionRows(lines, 'MISCEL_1', true);
  const expected = ceilDiv(numelt, PER_ROW) + NOZZLE_SHAPE.length * numnoz
    + (nohgrs > 0 ? HANGER_DEFAULTS_SHAPE.length + (PACKED_ARRAYS.length + 1) * ceilDiv(nohgrs, PER_ROW)
      + (HGRDAT_SHAPE.length + 2 + 1) * nohgrs : 0) + RUN_OPTIONS_SHAPE.length;
  if (rows.length !== expected) { fail('MISCEL_ROW_COUNT_MISMATCH', { expected, rowCount: rows.length, nozzles: numnoz, hangers: nohgrs }); return result(); }

  // The whole section, as the layout lays it out: [block, shape] pairs; a text row is 'T'.
  const plan = [['RRMAT', packedShape(numelt)]];
  for (let k = 0; k < numnoz; k += 1) plan.push(['NOZZLE ' + (k + 1), NOZZLE_SHAPE]);
  if (nohgrs > 0) {
    plan.push(['HANGER DEFAULTS', HANGER_DEFAULTS_SHAPE], ['IHGRNODE', packedShape(nohgrs)]);
    for (let k = 0; k < nohgrs; k += 1) plan.push(['HANGER ' + (k + 1), [...HGRDAT_SHAPE, 'T', 'T']]);
    for (let k = 0; k < nohgrs; k += 1) plan.push(['IHGRFREE ' + (k + 1), [IHGRFREE_VALUES]]);
    for (const name of PACKED_ARRAYS) plan.push([name, packedShape(nohgrs)]);
  }
  plan.push(['RUN OPTIONS', RUN_OPTIONS_SHAPE]);
  if (plan.reduce((n, [, shape]) => n + shape.length, 0) !== expected) { fail('MISCEL_PLAN_ROW_COUNT_INTERNAL'); return result(); }

  const blocks = new Map(); let at = 0;
  for (const [name, shape] of plan) {
    const span = rows.slice(at, at + shape.length); at += shape.length;
    const values = [], spans = [];
    for (let r = 0; r < shape.length; r += 1) {
      if (shape[r] === 'T') { values.push(span[r].text.trim()); spans.push(null); continue; }
      const row = decodeCiiNumericRow(span[r].text);
      if (!row || row.length !== shape[r] || !row.every(Number.isFinite)) { fail('MISCEL_ROW_UNREADABLE', { block: name, line: span[r].line }); return result(); }
      values.push(...row); spans.push(...rowValueSpans(span[r], row));   // M3b: each value's byte span (record-spans.js)
    }
    blocks.set(name, { values, spans, lines: [span[0].line, span[span.length - 1].line] });
  }

  const nozzles = new Map();
  for (let k = 0; k < numnoz; k += 1) {
    const b = blocks.get('NOZZLE ' + (k + 1));
    if (!isNode(b.values[0])) { fail('MISCEL_NOZZLE_NODE_UNREADABLE', { nozzle: k + 1 }); return result(); }
    const node = String(b.values[0]);
    const entry = Object.freeze({ node, index: k + 1, values: Object.freeze(b.values.slice(1)), valueSpans: Object.freeze(b.spans.slice(1)),
      lines: Object.freeze(b.lines),
      witness: 'MISCEL_1 nozzle ' + (k + 1) + ', CII lines ' + b.lines[0] + '-' + b.lines[1] });
    nozzles.set(node, [...(nozzles.get(node) || []), entry]);
  }
  const hangers = new Map(); const hangerNodes = [];
  if (nohgrs > 0) {
    const nodes = blocks.get('IHGRNODE').values;
    if (!nodes.every(isNode)) { fail('MISCEL_HANGER_NODE_UNREADABLE'); return result(); }
    for (let k = 0; k < nohgrs; k += 1) {
      const node = String(nodes[k]); hangerNodes.push(node);
      const h = blocks.get('HANGER ' + (k + 1)), free = blocks.get('IHGRFREE ' + (k + 1));
      const packed = PACKED_ARRAYS.map((name) => blocks.get(name).values[k]);
      const packedSpans = PACKED_ARRAYS.map((name) => blocks.get(name).spans[k]);
      const entry = Object.freeze({ node, index: k + 1, values: Object.freeze([...h.values, ...free.values, ...packed]),
        valueSpans: Object.freeze([...h.spans, ...free.spans, ...packedSpans]),
        lines: Object.freeze(h.lines),
        witness: 'MISCEL_1 hanger ' + (k + 1) + ' (IHGRNODE ' + node + '), CII lines ' + h.lines[0] + '-' + h.lines[1] + ', IHGRFREE line ' + free.lines[0] });
      hangers.set(node, [...(hangers.get(node) || []), entry]);
    }
  }
  return result({ nozzles, hangers, hangerNodes });
}
