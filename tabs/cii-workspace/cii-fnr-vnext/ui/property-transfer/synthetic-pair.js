/* CIIFR Compare & Transfer: synthetic pair generator (concept note Rev 2.0 §12.1).
 * TARGET = SOURCE with a list of known edits, plus an edits manifest. Used by the node tests and by
 * the public demo pair button. Edits the CII text only in fixed-width fields; never touches other bytes.
 * Edit kinds:
 *   { kind:'ELEMENT_FIELD', element (1-based), row (0-14), field (0-5), value }  any element field
 *   { kind:'SECTION_FIELD', section, row (0-based data row), field (0-5), value } any other fixed field
 *   { kind:'NODE_MOVE', node, by:[dx,dy,dz] }   moves one node alone (its element deltas and any COORDS row)
 *   { kind:'FRAME_SHIFT', by:[dx,dy,dz] }       moves every COORDS row (the whole model in the plant frame)
 *   { kind:'DELETE_END_ELEMENT', element }      removes an element whose one end has no other element
 *   { kind:'RENUMBER', from, add, aux? }        node numbers >= from get + add (ELEMENTS FROM/TO and COORDS; with
 *                                               aux:true also the bend, displacement, force, equipment, nozzle and
 *                                               hanger node fields)
 *   { kind:'REVERSE_ELEMENT', element }         stores the element TO->FROM (ends swapped, delta negated)
 *   { kind:'SPLIT_ELEMENT', element, at:[0.5], nodes:[n] }   breaks the element at the fractions `at` (0 < a < 1, rising)
 *                                               into pieces through the new nodes, like a CAESAR break (note §5.6, M4e):
 *                                               every piece keeps the element's rows 1-11, the deltas are shared in
 *                                               proportion, CONTROL NUMELT and the RRMAT values of MISCEL_1 grow by one per
 *                                               new piece. Pointers (rows 12-14): the allowables pointer stays on the first
 *                                               piece (CAESAR carries it forward from there); every other pointer moves to
 *                                               the last piece (the TO end), right for a bend or SIF at the TO node and a
 *                                               simplification for a rigid, reducer or flange (the report holds all of
 *                                               these on a split element). Refused for an element with a restraint block,
 *                                               node names, displacements, forces or equipment (their records name nodes,
 *                                               which can be the FROM node, which the last piece no longer has).
 * Auxiliary records an element points to (sections BEND, REDUCERS, FLANGES, ALLOWBLS, DISPLMNT, FORCMNT, EQUIPMNT, RIGID):
 *   { kind:'AUX_RECORD_FIELD', section, element, row, field, value }  a field of the record the element points to
 *   { kind:'AUX_POINTER_SET', section, element, pointer }             the element's pointer (0 = no record)
 *   { kind:'AUX_POINTER_SWAP', section, a, b }   swaps two elements' pointers and their records (content per element kept)
 *   { kind:'AUX_RECORD_ADD', section, element, rows:[[...],...] }     appends a record, points the element at it, +1 CONTROL
 *   { kind:'AUX_RECORD_DELETE', section, element }   deletes the element's record as a writer would: pointer 0, later
 *                                                    pointers -1, -1 CONTROL (AUX_POINTER_SET 0 leaves the record unreferenced)
 * Nozzle and hanger records (section MISCEL_1, note §6.2.4; v11):
 *   { kind:'MISCEL_SET', nozzles:[{ node, values:[19] }], hangers:[{ node, hgrdat:[11], tag, guid, free:[4], num, table,
 *     short, cn }] }   rewrites the nozzle and hanger rows of MISCEL_1 (RRMAT and run-option rows kept) and CONTROL
 *                      NUMNOZ / NOHGRS, as the layout lays them out
 * DELETE_END_ELEMENT and RENUMBER change ELEMENTS, CONTROL and COORDS (geometry for the map); RENUMBER with aux:true also
 * changes the bend, displacement and force node fields. The restraint and other auxiliary sections are not renumbered here.
 * The auxiliary layout below is written down here on its own (not imported from aux-records.js), so the tests check the
 * reader against an independent statement of the layout (note §6.2.1). */
const ROWS = 15, WIDTH = 13;
// Section -> rows per record, the element block row and field of its pointer, its CONTROL count (row, field), node fields.
// rows: rows per record, or { version: rows } where the record size depends on the CII version (note §6.2.2).
const AUX = Object.freeze({
  BEND: { rows: 3, pointerRow: 12, pointerField: 0, control: [1, 0], nodeFields: [[0, 3], [0, 5], [1, 1]] },
  REDUCERS: { rows: { 11: 1, 14: 2 }, pointerRow: 14, pointerField: 0, control: [0, 4], nodeFields: [] },
  FLANGES: { rows: { 14: 12 }, pointerRow: 14, pointerField: 1, control: [0, 5], nodeFields: [] },
  ALLOWBLS: { rows: { 11: 26, 14: 28 }, pointerRow: 13, pointerField: 3, control: [2, 3], nodeFields: [] },
  // Displacements and forces (note §6.2.3): 2 slots x [node line, 9 lines of 6]; the node lines are node fields.
  DISPLMNT: { rows: { 11: 20, 14: 20 }, pointerRow: 12, pointerField: 4, control: [1, 4], nodeFields: [[0, 0], [10, 0]] },
  FORCMNT: { rows: { 11: 20, 14: 20 }, pointerRow: 12, pointerField: 5, control: [1, 5], nodeFields: [[0, 0], [10, 0]] },
  // Equipment (note §6.2.4): 6 rows of 6, 6, 5, 6, 6, 5 numbers; value 1 is the node.
  EQUIPMNT: { rows: { 11: 6 }, pointerRow: 14, pointerField: 2, control: [3, 0], nodeFields: [[0, 0]] },
  // Rigids (M4d): one row per rigid (weight, type code); the pointer is ELEMENTS row 13 field 2, the count CONTROL row 2 field 2.
  RIGID: { rows: 1, pointerRow: 12, pointerField: 1, control: [1, 1], nodeFields: [] },
});
// MISCEL_1 (note §6.2.4), written down here on its own: per nozzle 4 rows (6, 6, 4, 4; the node first); with hangers the
// 2 default rows, IHGRNODE packed 6 a row, per hanger HGRDAT (6, 5) + TAG + GUID, IHGRFREE (4) per hanger, then IHGRNUM,
// IHGRTABLE, IHGRSHORT and IHGRCN packed; the RRMAT rows before and the 4 run-option rows after are kept.
const MISCEL_RUN_OPTION_ROWS = 4;
const HANGER_DEFAULT_ROWS = [[1, 25, 0, 9999.99, 1, 1], [1, 0, 1, 1, 1]];
/** The CII version of the lines (VERSION row 1, second number), e.g. 11 or 14. */
function versionOf(lines) {
  const at = lines.findIndex((l) => l.trim() === '#$ VERSION');
  return Math.round(Number(String(lines[at + 1] || '').trim().split(/\s+/)[1]));
}

export function formatCiiField(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) throw new Error('SYNTHETIC_FIELD_NONFINITE');
  let text;
  if (v !== 0 && (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3)) {
    const [m, e] = v.toExponential(6).split('e');
    text = m + 'E' + (e[0] === '-' ? '-' : '+') + String(Math.abs(Number(e))).padStart(2, '0');
  } else text = v.toFixed(6);
  if (text.length > WIDTH) text = v.toFixed(Math.max(0, 6 - (text.length - WIDTH)));
  if (text.length > WIDTH) throw new Error('SYNTHETIC_FIELD_TOO_WIDE:' + value);
  return text.padStart(WIDTH, ' ');
}

function splitText(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return { eol, lines: text.split(eol) };
}
function sectionAt(lines, name) {
  const at = lines.findIndex((l) => l.replace(/\s+$/, '') === '#$ ' + name || l.trim() === '#$ ' + name);
  if (at < 0) throw new Error('SYNTHETIC_SECTION_MISSING:' + name);
  let end = at + 1;
  while (end < lines.length && !/^\s*#\$/.test(lines[end])) end++;
  return { start: at + 1, end };
}
const readField = (line, f) => Number(line.slice(2 + WIDTH * f, 2 + WIDTH * (f + 1)).trim().replace(/[dD]/g, 'E'));
function writeField(lines, row, f, value) {
  const line = lines[row].padEnd(2 + WIDTH * (f + 1), ' ');
  lines[row] = line.slice(0, 2 + WIDTH * f) + formatCiiField(value) + line.slice(2 + WIDTH * (f + 1));
}
// Integer fields (pointer rows, CONTROL) keep their integer form, right-aligned in the same 13-character slot.
function writeInteger(lines, row, f, value) {
  const line = lines[row].padEnd(2 + WIDTH * (f + 1), ' ');
  lines[row] = line.slice(0, 2 + WIDTH * f) + String(Math.round(value)).padStart(WIDTH, ' ') + line.slice(2 + WIDTH * (f + 1));
}
function auxOf(section, lines) {
  const aux = AUX[section];
  if (!aux) throw new Error('SYNTHETIC_AUX_SECTION_UNKNOWN:' + section);
  const rows = typeof aux.rows === 'number' ? aux.rows : aux.rows[versionOf(lines)];
  if (!rows) throw new Error('SYNTHETIC_AUX_VERSION_NOT_MEASURED:' + section + ':v' + versionOf(lines));
  return { ...aux, rows };
}
const pointerAt = (lines, el, aux) => readField(lines[el.row + aux.pointerRow], aux.pointerField);
function recordStart(lines, section, el) {
  const aux = auxOf(section, lines), p = pointerAt(lines, el, aux);
  if (!(p > 0)) throw new Error('SYNTHETIC_ELEMENT_HAS_NO_RECORD:' + section + ':' + (el.e + 1));
  return sectionAt(lines, section).start + (p - 1) * aux.rows;
}
function elementAt(lines, number) {
  const el = elements(lines)[number - 1];
  if (!el) throw new Error('SYNTHETIC_ELEMENT_MISSING:' + number);
  return el;
}
function auxEdit(lines, edit) {
  const aux = auxOf(edit.section, lines);
  if (edit.kind === 'AUX_RECORD_FIELD') {
    const el = elementAt(lines, edit.element), row = recordStart(lines, edit.section, el) + edit.row, before = readField(lines[row], edit.field);
    writeField(lines, row, edit.field, edit.value);
    return { ...edit, from: String(el.from), to: String(el.to), pointer: pointerAt(lines, el, aux), before, after: readField(lines[row], edit.field) };
  }
  if (edit.kind === 'AUX_POINTER_SET') {
    const el = elementAt(lines, edit.element), before = pointerAt(lines, el, aux);
    writeInteger(lines, el.row + aux.pointerRow, aux.pointerField, edit.pointer);
    return { ...edit, from: String(el.from), to: String(el.to), before };
  }
  if (edit.kind === 'AUX_POINTER_SWAP') {
    const a = elementAt(lines, edit.a), b = elementAt(lines, edit.b), ra = recordStart(lines, edit.section, a), rb = recordStart(lines, edit.section, b);
    const pa = pointerAt(lines, a, aux), pb = pointerAt(lines, b, aux), rowsA = lines.slice(ra, ra + aux.rows), rowsB = lines.slice(rb, rb + aux.rows);
    lines.splice(ra, aux.rows, ...rowsB); lines.splice(rb, aux.rows, ...rowsA);
    writeInteger(lines, a.row + aux.pointerRow, aux.pointerField, pb); writeInteger(lines, b.row + aux.pointerRow, aux.pointerField, pa);
    return { ...edit, pointers: [pa, pb] };
  }
  if (edit.kind === 'AUX_RECORD_DELETE') {
    const el = elementAt(lines, edit.element), start = recordStart(lines, edit.section, el), pointer = pointerAt(lines, el, aux);
    lines.splice(start, aux.rows);
    for (const other of elements(lines)) {
      const p = pointerAt(lines, other, aux);
      if (other.e === el.e) writeInteger(lines, other.row + aux.pointerRow, aux.pointerField, 0);
      else if (p > pointer) writeInteger(lines, other.row + aux.pointerRow, aux.pointerField, p - 1);
    }
    addControl(lines, aux, -1);
    return { ...edit, from: String(el.from), to: String(el.to), pointer };
  }
  if (edit.kind !== 'AUX_RECORD_ADD') throw new Error('SYNTHETIC_EDIT_KIND_UNKNOWN:' + edit.kind);
  const el = elementAt(lines, edit.element), range = sectionAt(lines, edit.section);
  if (edit.rows?.length !== aux.rows) throw new Error('SYNTHETIC_AUX_RECORD_SHAPE:' + edit.section);
  const pointer = (range.end - range.start) / aux.rows + 1;
  lines.splice(range.end, 0, ...edit.rows.map((values) => '  ' + values.map(formatCiiField).join('')));
  writeInteger(lines, el.row + aux.pointerRow, aux.pointerField, pointer);
  addControl(lines, aux, 1);
  return { ...edit, from: String(el.from), to: String(el.to), pointer };
}
function addControl(lines, aux, by) {
  const control = sectionAt(lines, 'CONTROL').start + aux.control[0];
  const count = readField(lines[control], aux.control[1]);
  if (aux.control[1] === 0) lines[control] = String(count + by).padStart(15, ' ') + lines[control].slice(15);
  else writeInteger(lines, control, aux.control[1], count + by);
}
function renumberAux(lines, edit) {
  let changed = 0;
  for (const section of Object.keys(AUX)) {
    let range, aux;
    try { range = sectionAt(lines, section); aux = auxOf(section, lines); } catch { continue; }
    for (let r = range.start; r + aux.rows <= range.end; r += aux.rows) for (const [row, f] of aux.nodeFields) {
      const n = readField(lines[r + row], f);
      if (n && n >= edit.from) { writeField(lines, r + row, f, n + edit.add); changed++; }
    }
  }
  return changed;
}

const realRow = (values) => '  ' + values.map(formatCiiField).join('');
const integerRow = (values) => '  ' + values.map((v) => String(Math.round(v)).padStart(WIDTH, ' ')).join('');
const packedRows = (values) => Array.from({ length: Math.ceil(values.length / 6) }, (_, r) => integerRow(values.slice(r * 6, r * 6 + 6)));
function miscelRange(lines) {
  const range = sectionAt(lines, 'MISCEL_1'), control = sectionAt(lines, 'CONTROL').start;
  let end = range.end;
  while (end > range.start && !lines[end - 1].trim()) end--;
  const counts = [0, 1, 2].map((f) => readField(lines[control], f));
  return { start: range.start, end, control, numelt: counts[0], numnoz: counts[1], nohgrs: counts[2], rrmat: Math.ceil(counts[0] / 6) };
}
function miscelSet(lines, edit) {
  const m = miscelRange(lines), nozzles = edit.nozzles || [], hangers = edit.hangers || [];
  if (versionOf(lines) !== 11) throw new Error('SYNTHETIC_MISCEL_VERSION_NOT_MEASURED:v' + versionOf(lines));
  if (m.end - m.start < m.rrmat + MISCEL_RUN_OPTION_ROWS) throw new Error('SYNTHETIC_MISCEL_ROWS_SHORT');
  const middle = [];
  for (const n of nozzles) {
    if (n.values?.length !== 19) throw new Error('SYNTHETIC_NOZZLE_SHAPE');
    const v = [Number(n.node), ...n.values];
    middle.push(realRow(v.slice(0, 6)), realRow(v.slice(6, 12)), realRow(v.slice(12, 16)), realRow(v.slice(16, 20)));
  }
  if (hangers.length) {
    middle.push(...HANGER_DEFAULT_ROWS.map(realRow), ...packedRows(hangers.map((h) => Number(h.node))));
    for (const h of hangers) {
      if (h.hgrdat?.length !== 11 || h.free?.length !== 4) throw new Error('SYNTHETIC_HANGER_SHAPE');
      middle.push(realRow(h.hgrdat.slice(0, 6)), realRow(h.hgrdat.slice(6)), '  ' + String(h.tag ?? ''), '  ' + String(h.guid ?? ''));
    }
    for (const h of hangers) middle.push(integerRow(h.free));
    for (const name of ['num', 'table', 'short', 'cn']) middle.push(...packedRows(hangers.map((h) => Number(h[name] ?? 0))));
  }
  const at = m.start + m.rrmat, removed = m.end - MISCEL_RUN_OPTION_ROWS - at;
  lines.splice(at, removed, ...middle);
  writeInteger(lines, m.control, 1, nozzles.length);
  writeInteger(lines, m.control, 2, hangers.length);
  return { ...edit, rowsRemoved: removed, rowsWritten: middle.length };
}
// RENUMBER aux:true: the nozzle node (value 1 of each nozzle) and the IHGRNODE list.
function renumberMiscel(lines, edit) {
  let m;
  try { m = miscelRange(lines); } catch { return 0; }
  let changed = 0;
  for (let k = 0; k < m.numnoz; k++) {
    const row = m.start + m.rrmat + 4 * k, n = readField(lines[row], 0);
    if (n >= edit.from) { writeField(lines, row, 0, n + edit.add); changed++; }
  }
  const first = m.start + m.rrmat + 4 * m.numnoz + HANGER_DEFAULT_ROWS.length;
  for (let k = 0; k < m.nohgrs; k++) {
    const row = first + Math.floor(k / 6), n = readField(lines[row], k % 6);
    if (n >= edit.from) { writeInteger(lines, row, k % 6, n + edit.add); changed++; }
  }
  return changed;
}

// M4e: SPLIT_ELEMENT (see the header). Pointer rows 12-14 of the element block; RESTRANT (row 12 field 3) and NODENAME
// (row 13 field 5) can hold the FROM node, so an element with either is refused.
const SPLIT_REFUSED_POINTERS = Object.freeze([[12, 3, 'RESTRANT'], [13, 5, 'NODENAME'], [12, 4, 'DISPLMNT'], [12, 5, 'FORCMNT'],
  [14, 2, 'EQUIPMNT']]);
const SPLIT_FIRST_PIECE_POINTERS = Object.freeze(['13:3']);   // ALLOWBLS, carried forward from where it is defined
function splitElement(lines, edit) {
  const el = elementAt(lines, edit.element), at = edit.at || [0.5], nodes = (edit.nodes || []).map(Number);
  if (at.length !== nodes.length || !at.length || at.some((a, i) => !(a > (i ? at[i - 1] : 0) && a < 1))) throw new Error('SYNTHETIC_SPLIT_FRACTIONS');
  const used = new Set(elements(lines).flatMap((x) => [x.from, x.to]));
  if (nodes.some((n) => !Number.isSafeInteger(n) || n <= 0 || used.has(n)) || new Set(nodes).size !== nodes.length) throw new Error('SYNTHETIC_SPLIT_NODE_IN_USE');
  for (const [r, f, name] of SPLIT_REFUSED_POINTERS) if (readField(lines[el.row + r], f)) throw new Error('SYNTHETIC_SPLIT_FROM_END_DATA:' + name);
  const block = lines.slice(el.row, el.row + ROWS), delta = [2, 3, 4].map((f) => readField(block[0], f));
  const ends = [el.from, ...nodes, el.to], cuts = [0, ...at, 1];
  const pieces = ends.slice(0, -1).map((from, k) => {
    const rows = [...block];
    writeField(rows, 0, 0, from); writeField(rows, 0, 1, ends[k + 1]);
    delta.forEach((d, i) => writeField(rows, 0, 2 + i, d * (cuts[k + 1] - cuts[k])));
    for (const r of [12, 13, 14]) {
      const count = Math.floor((rows[r].length - 2) / WIDTH);
      for (let f = 0; f < count; f++) {
        const keep = SPLIT_FIRST_PIECE_POINTERS.includes(r + ':' + f) ? k === 0 : k === nodes.length;
        if (!keep && readField(rows[r], f)) writeInteger(rows, r, f, 0);
      }
    }
    return rows;
  });
  lines.splice(el.row, ROWS, ...pieces.flat());
  const control = sectionAt(lines, 'CONTROL').start, numelt = readField(lines[control], 0);
  lines[control] = String(numelt + nodes.length).padStart(15, ' ') + lines[control].slice(15);
  // RRMAT: one value per element, 6 a row; the new pieces repeat the element's own value, its stored text kept.
  const m = sectionAt(lines, 'MISCEL_1').start, rr = Math.ceil(numelt / 6);
  const tokens = lines.slice(m, m + rr).flatMap((l) => Array.from({ length: Math.floor((l.length - 2) / WIDTH) }, (_, f) => l.slice(2 + WIDTH * f, 2 + WIDTH * (f + 1))));
  if (tokens.length !== numelt) throw new Error('SYNTHETIC_SPLIT_RRMAT_COUNT');
  tokens.splice(el.e + 1, 0, ...nodes.map(() => tokens[el.e]));
  const rows = Array.from({ length: Math.ceil(tokens.length / 6) }, (_, r) => '  ' + tokens.slice(r * 6, r * 6 + 6).join(''));
  lines.splice(m, rr, ...rows);
  return { ...edit, from: String(el.from), to: String(el.to), nodes: nodes.map(String),
    pieces: pieces.map((_, k) => ({ element: edit.element + k, from: String(ends[k]), to: String(ends[k + 1]) })) };
}

function elements(lines) {
  const { start, end } = sectionAt(lines, 'ELEMENTS');
  const count = (end - start) / ROWS;
  return Array.from({ length: count }, (_, e) => ({ e, row: start + ROWS * e,
    from: readField(lines[start + ROWS * e], 0), to: readField(lines[start + ROWS * e], 1) }));
}
function coordsRows(lines) {
  let range;
  try { range = sectionAt(lines, 'COORDS'); } catch { return []; }
  const out = [];
  for (let r = range.start + 1; r < range.end; r++) {
    if (!lines[r].trim()) continue;
    const values = (lines[r].match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[EeDd][+-]?\d+)?/g) || []).map((v) => Number(v.replace(/[dD]/g, 'E')));
    out.push({ r, node: values[0], xyz: values.slice(1, 4) });
  }
  return out;
}
function writeCoords(lines, row) {
  const xyz = row.xyz.map((v) => {
    let t = v.toFixed(4);
    if (t.length > WIDTH) t = formatCiiField(v).trim();
    return t.padStart(WIDTH, ' ');
  });
  lines[row.r] = String(row.node).padStart(15, ' ') + xyz.join('');
}

export function makeSyntheticPair(text, edits = []) {
  const { eol, lines } = splitText(String(text));
  const manifest = [];
  for (const edit of edits) {
    if (edit.kind === 'ELEMENT_FIELD') {
      const el = elements(lines)[edit.element - 1];
      if (!el) throw new Error('SYNTHETIC_ELEMENT_MISSING:' + edit.element);
      const row = el.row + edit.row, before = readField(lines[row], edit.field);
      writeField(lines, row, edit.field, edit.value);
      manifest.push({ ...edit, from: String(el.from), to: String(el.to), before, after: readField(lines[row], edit.field) });
    } else if (edit.kind === 'SECTION_FIELD') {
      const { start } = sectionAt(lines, edit.section);
      const row = start + edit.row, before = readField(lines[row], edit.field);
      writeField(lines, row, edit.field, edit.value);
      manifest.push({ ...edit, before, after: readField(lines[row], edit.field) });
    } else if (edit.kind === 'NODE_MOVE') {
      const node = Number(edit.node);
      let touched = 0;
      for (const el of elements(lines)) {
        for (const [end, sign] of [[el.to, 1], [el.from, -1]]) {
          if (end !== node) continue;
          for (let k = 0; k < 3; k++) {
            if (!edit.by[k]) continue;
            writeField(lines, el.row, 2 + k, readField(lines[el.row], 2 + k) + sign * edit.by[k]);
          }
          touched++;
        }
      }
      if (!touched) throw new Error('SYNTHETIC_NODE_MISSING:' + edit.node);
      for (const c of coordsRows(lines)) if (c.node === node) { c.xyz = c.xyz.map((v, k) => v + edit.by[k]); writeCoords(lines, c); }
      manifest.push({ ...edit, node: String(edit.node), elementsTouched: touched });
    } else if (edit.kind === 'FRAME_SHIFT') {
      const rows = coordsRows(lines);
      if (!rows.length) throw new Error('SYNTHETIC_NO_COORDS');
      for (const c of rows) { c.xyz = c.xyz.map((v, k) => v + edit.by[k]); writeCoords(lines, c); }
      manifest.push({ ...edit, coordsRows: rows.length });
    } else if (edit.kind === 'DELETE_END_ELEMENT') {
      const all = elements(lines), el = all[edit.element - 1];
      if (!el) throw new Error('SYNTHETIC_ELEMENT_MISSING:' + edit.element);
      const degree = (n) => all.filter((x) => x.from === n || x.to === n).length;
      const loose = [el.from, el.to].filter((n) => degree(n) === 1);
      if (!loose.length) throw new Error('SYNTHETIC_NOT_AN_END_ELEMENT:' + edit.element);
      if (coordsRows(lines).some((c) => loose.includes(c.node))) throw new Error('SYNTHETIC_END_NODE_HAS_COORDS');
      lines.splice(el.row, ROWS);
      const control = sectionAt(lines, 'CONTROL').start;
      lines[control] = String(readField(lines[control], 0) - 1).padStart(15, ' ') + lines[control].slice(15);
      manifest.push({ ...edit, from: String(el.from), to: String(el.to), nodesGone: loose.map(String) });
    } else if (edit.kind === 'RENUMBER') {
      let changed = 0;
      for (const el of elements(lines)) for (const f of [0, 1]) {
        const n = readField(lines[el.row], f);
        if (n >= edit.from) { writeField(lines, el.row, f, n + edit.add); changed++; }
      }
      for (const c of coordsRows(lines)) if (c.node >= edit.from) { c.node += edit.add; writeCoords(lines, c); }
      manifest.push({ ...edit, fieldsChanged: changed, ...(edit.aux ? { auxFieldsChanged: renumberAux(lines, edit) + renumberMiscel(lines, edit) } : {}) });
    } else if (edit.kind === 'REVERSE_ELEMENT') {
      const el = elementAt(lines, edit.element);
      const v = [0, 1, 2, 3, 4].map((f) => readField(lines[el.row], f));
      [v[1], v[0], -v[2], -v[3], -v[4]].forEach((value, f) => writeField(lines, el.row, f, value));
      manifest.push({ ...edit, from: String(el.from), to: String(el.to) });
    } else if (edit.kind === 'SPLIT_ELEMENT') {
      manifest.push(splitElement(lines, edit));
    } else if (edit.kind === 'MISCEL_SET') {
      manifest.push(miscelSet(lines, edit));
    } else if (edit.kind.startsWith('AUX_')) {
      manifest.push(auxEdit(lines, edit));
    } else throw new Error('SYNTHETIC_EDIT_KIND_UNKNOWN:' + edit.kind);
  }
  return { text: lines.join(eol), manifest };
}
