/* CIIFR Compare & Transfer, step M2: the report's text helpers (CSV, JSON, raw CII rows). No engine imports, so the
 * screen can load this on the page while the report itself runs in the Worker (review round 1, N3). */
// Note 6.4: the 11 columns of M2, then (M2b-1, N6) 'partial' at the end, so the first 11 stay in place.
export const CSV_COLUMNS = Object.freeze(['family', 'property', 'sourceKey', 'targetKey', 'mapStatus', 'outcome',
  'sourceValue', 'targetValue', 'delta', 'sourceWitness', 'targetWitness', 'partial']);

// True ISO-8859-1 text of CII bytes (one char per byte), as map-view.js reads them.
export function latin1Text(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return text;
}

/** M3a (note 7.1, 7.2): the families the transfer can write, and the rows the screen offers a tick for. The engine still
 * decides each ticked row when writing; a row it refuses is listed with its code (transfer.js).
 * M3b (note 7.2, Rev 2.9): the record families, written field by field by record-writer.js (no engine writer). Nozzles are
 * compared, not written: no CAESAR record in XCU names their fields, so which of them are node numbers or codes is not known
 * (review round 1, S1). Equipment (Rev 4.12): written by place, under the measured rule of equipment-rule.js. */
export const ENGINE_TRANSFER_FAMILIES = Object.freeze(['Process', 'Pipe size and wall', 'Restraints', 'Rigids', 'Node names', 'SIF & tees']);
export const RECORD_TRANSFER_FAMILIES = Object.freeze(['Bends', 'Reducers', 'Flanges', 'Allowables', 'Displacements', 'Forces',
  'Hangers', 'Equipment']);
export const TRANSFER_FAMILIES = Object.freeze([...ENGINE_TRANSFER_FAMILIES, ...RECORD_TRANSFER_FAMILIES]);

/** M4a (note 7.2, Rev 3.0): a restraint TARGET lacks (presence only in SOURCE) is added; one only TARGET has (presence only in
 * TARGET) is removed, only when the user chooses to remove. The node's value rows (code, stiffness, gap, friction, direction)
 * belong to that one change: a restraint is added or removed whole. A row's group is its pair of node keys. */
export const RESTRAINT_PRESENCE = 'Restraint presence';
/** M4d: a rigid only SOURCE has is added, one only TARGET has is removed (only when the user chooses to remove). */
export const RIGID_PRESENCE = 'Rigid presence';
export const restraintGroup = (row) => row.sourceKey + '|' + row.targetKey;
/** Map group -> 'CREATE' (only in SOURCE) or 'DELETE' (only in TARGET), from the report's restraint presence rows. */
export function restraintStructure(report) {
  const out = new Map();
  for (const r of report.rows) {
    if (r.family !== 'Restraints' || r.property !== RESTRAINT_PRESENCE) continue;
    if (r.outcome === 'only in SOURCE') out.set(restraintGroup(r), 'CREATE');
    else if (r.outcome === 'only in TARGET') out.set(restraintGroup(r), 'DELETE');
  }
  return out;
}

export function transferTickable(row) {
  if (!TRANSFER_FAMILIES.includes(row.family)) return false;
  // M4e (note §5.6): on a piece of a split element OD is compared, not written.
  if (/^split/.test(row.mapStatus || '') && row.property === 'OD') return false;
  // M4a: the restraint presence rows are the add and remove ticks; M4d: the rigid presence rows too. Every other presence row
  // is still not written.
  if (/presence$/i.test(row.property)) {
    return ((row.family === 'Restraints' && row.property === RESTRAINT_PRESENCE) || (row.family === 'Rigids' && row.property === RIGID_PRESENCE))
      && (row.outcome === 'only in SOURCE' || row.outcome === 'only in TARGET');
  }
  // A record row is offered only when it names its TARGET number field (record-spans.js) and the SOURCE number, and the record
  // writer would write it (no recordReason from the report, review round 1 N2); node and text fields never are (M3b).
  if (RECORD_TRANSFER_FAMILIES.includes(row.family)) {
    return row.outcome === 'changed' && Array.isArray(row.targetSpan) && Number.isFinite(row.sourceNumber) && !row.fieldKind
      && !row.recordReason;
  }
  return row.outcome === 'changed' || row.outcome === 'only in SOURCE';
}

/** M3a: a stable key for every listed report row (family, property, both keys, delta id; a counter where two rows still
 * agree). The transfer screen ticks and unticks rows by this key; transfer.js plans and proves by the same key. */
export function transferRowKeys(report) {
  const seen = new Map();
  return report.rows.map((r) => {
    const key = [r.family, r.property, r.sourceKey, r.targetKey, r.deltaId || ''].join('|');
    const n = seen.get(key) || 0; seen.set(key, n + 1);
    return n ? key + '#' + n : key;
  });
}

/** The raw lines of element record `number` (1-based) in the ELEMENTS section: the details panel's witness. */
export function elementRecordLines(text, number, rowsPerElement = 15) {
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*#\$\s+ELEMENTS\b/i.test(l));
  if (start < 0 || !(number >= 1)) return [];
  const rows = [];
  for (let i = start + 1; i < lines.length && !/^\s*#\$/.test(lines[i]); i += 1) if (lines[i].trim() && !lines[i].trim().startsWith('*')) rows.push(lines[i]);
  return rows.slice((number - 1) * rowsPerElement, number * rowsPerElement);
}

// A cell that starts like a formula (= + - @) and is not a number gets a leading ' so Excel shows it as text.
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
export function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@]/.test(s) && !NUMBER.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
// A row the engine marks partly qualified (e.g. a raw code whose meaning is not mapped) says 'partial' (N6).
const csvValue = (row, column) => (column === 'partial' ? (row.partial ? 'partial' : '') : row[column]);
/** Note 6.4 CSV: a UTF-8 byte-order mark (Excel then reads node names right), one header line, then the listed rows
 * (CRLF, as Excel expects). */
export function reportCsvText(report, rows = report.rows) {
  return '﻿' + [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => csvCell(csvValue(r, c))).join(','))].join('\r\n') + '\r\n';
}
/** Note 6.4 JSON: CIIFR.CompareReport.v1. */
export function reportJsonText(report) {
  return JSON.stringify(report, null, 1) + '\n';
}
