/* CIIFR Compare & Transfer: synthetic pair generator (concept note Rev 2.0 §12.1).
 * TARGET = SOURCE with a list of known edits, plus an edits manifest. Used by the node tests and by
 * the public demo pair button. Edits the CII text only in fixed-width fields; never touches other bytes.
 * Edit kinds:
 *   { kind:'ELEMENT_FIELD', element (1-based), row (0-14), field (0-5), value }  any element field
 *   { kind:'SECTION_FIELD', section, row (0-based data row), field (0-5), value } any other fixed field
 *   { kind:'NODE_MOVE', node, by:[dx,dy,dz] }   moves one node alone (its element deltas and any COORDS row)
 *   { kind:'FRAME_SHIFT', by:[dx,dy,dz] }       moves every COORDS row (the whole model in the plant frame)
 *   { kind:'DELETE_END_ELEMENT', element }      removes an element whose one end has no other element
 *   { kind:'RENUMBER', from, add }              node numbers >= from get + add (ELEMENTS FROM/TO and COORDS)
 * M1 scope: DELETE_END_ELEMENT and RENUMBER change ELEMENTS, CONTROL and COORDS only (geometry for the map);
 * the auxiliary sections are not renumbered here (M2 extends the helper for the report). */
const ROWS = 15, WIDTH = 13;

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
      manifest.push({ ...edit, fieldsChanged: changed });
    } else throw new Error('SYNTHETIC_EDIT_KIND_UNKNOWN:' + edit.kind);
  }
  return { text: lines.join(eol), manifest };
}
