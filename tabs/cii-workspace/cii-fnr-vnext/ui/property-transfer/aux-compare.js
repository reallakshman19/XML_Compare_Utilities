/* CIIFR Compare & Transfer, steps M2b-1 and M2b-2: compares one element-owned auxiliary family (note Rev 2.5 §6.2 rows 7,
 * 8 and 11, §6.3) for every element the map marks mapped or reversed, from the exact records aux-records.js reads.
 * Read only, pure.
 * Rules (note §6.2.1, §6.2.2):
 * - pointer numbers are never compared; the record reached through each side's pointer is compared by content;
 * - a record on one side only gives "only in SOURCE" / "only in TARGET";
 * - node fields (bend NODE1-3) are not element nodes, so the node map cannot translate them: they are compared as an
 *   offset from the owning element's TO node (0 = not set);
 * - on a reversed element, whether a record exists does not depend on the direction and is compared (only in SOURCE /
 *   TARGET); the fields of a record that depends on the direction (bend, reducer, flange) are held, because they do not
 *   line up; allowables do not depend on the direction and are compared (review round 1);
 * - the two sides must use the same record layout: a family whose layout differs between the two versions (reducers,
 *   allowables in v11 against v14) is BLOCKED, never compared field by field across layouts;
 * - a family that cannot be read on either side is BLOCKED (named, never "0 differences").
 * Values compare as stored with the engine's absolute tolerance (note §6.3); a text field (flange name) compares exactly. */
import { AUX_LAYOUT } from './aux-records.js';

export const VALUE_TOLERANCE = 1e-9;
const SAME = 'same', CHANGED = 'changed', ONLY_SOURCE = 'only in SOURCE', ONLY_TARGET = 'only in TARGET', HELD = 'held';
export const REVERSED_HELD_REASON = 'AUX_RECORD_ON_REVERSED_ELEMENT';
const REVERSED_WHY = Object.freeze({
  BEND: 'the record belongs to the TO end',
  REDUCER: 'the far end changes with the direction',
  FLANGE: 'the flange end changes with the direction',
});

const offsetText = (node, to) => {
  if (!node) return '0';
  const off = node - Number(to);
  return node + ' (TO' + (off < 0 ? '-' : '+') + Math.abs(off) + ')';
};
const witness = (record, section) => (record ? section + ' record ' + record.pointer + ', CII lines ' + record.lines[0] + '-' + record.lines[1] : '');
/** Position of each field in a record's flat values (a text row is one value). */
function fieldIndexes(shape, fields) {
  const start = []; let at = 0;
  for (const n of shape) { start.push(at); at += n === 'text' ? 1 : n; }
  return fields.map((f) => start[f.row] + f.column);
}

/** One row per field of a record present on both sides. */
function fieldItems(fields, indexes, s, t, base) {
  return fields.map((f, k) => {
    const a = s.values[indexes[k]], b = t.values[indexes[k]];
    if (f.kind === 'node') {
      const offA = a ? a - Number(s.to) : null, offB = b ? b - Number(t.to) : null;
      return { ...base, property: f.label + ' (offset from TO)', outcome: offA === offB ? SAME : CHANGED,
        sourceValue: offsetText(a, s.to), targetValue: offsetText(b, t.to), delta: '', fieldKind: 'node' };
    }
    if (f.kind === 'text') {
      return { ...base, property: f.label, outcome: a === b ? SAME : CHANGED, sourceValue: a, targetValue: b, delta: '', fieldKind: 'text' };
    }
    const changed = Math.abs(a - b) > VALUE_TOLERANCE;
    // M3b: a number's TARGET field (byte span) and the SOURCE number, so the transfer writes it without reading labels.
    return { ...base, property: f.label, outcome: changed ? CHANGED : SAME, sourceValue: String(a), targetValue: String(b),
      delta: changed ? String(Number((b - a).toPrecision(12))) : '', sourceNumber: a, targetSpan: t.valueSpans?.[indexes[k]] ?? null };
  });
}

/** Items of one mapped element: presence, then its fields (one held item for the fields when reversed and the family is
 * directional; presence is compared either way). */
function elementItems(kind, layout, fields, indexes, e, s, t, base) {
  const word = layout.noun.toLowerCase();
  const presence = (outcome) => ({ ...base, property: layout.noun + ' presence', outcome,
    sourceValue: s ? word : 'no ' + word, targetValue: t ? word : 'no ' + word, delta: '' });
  if (s && !t) return [presence(ONLY_SOURCE)];
  if (!s && t) return [presence(ONLY_TARGET)];
  if (e.status === 'reversed' && REVERSED_WHY[kind]) {
    // The reason first, then the record witness of the SOURCE side, so the row still says where the record is.
    return [presence(SAME), { ...presence(HELD), property: layout.noun + ' record (reversed element)',
      sourceWitness: REVERSED_HELD_REASON + ' (' + REVERSED_WHY[kind] + ')' + (base.sourceWitness ? '; ' + base.sourceWitness : '') }];
  }
  return [presence(SAME), ...fieldItems(fields, indexes, s, t, base)];
}

/** The element numbers of the reader and of the map must name the same FROM->TO (note §5.6; G1 showed why). */
function orderMismatch(map, sourceRead, targetRead) {
  for (const e of map.elements) {
    if (!['mapped', 'reversed'].includes(e.status)) continue;
    const s = sourceRead.elements[e.sourceElement - 1], t = targetRead.elements[e.targetElement - 1];
    if (!s || s.from + '->' + s.to !== e.source) return 'SOURCE element ' + e.sourceElement;
    if (!t || t.from + '->' + t.to !== e.target) return 'TARGET element ' + e.targetElement;
  }
  return null;
}
const sameShape = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

/**
 * Compare family `kind` (a key of AUX_LAYOUT) between the two reads.
 * input: kind, family (report family name), map (CIIFR.NodeMap.v1), sourceRead / targetRead (readAuxRecords results),
 *        statusOf(mapElement) -> the map status text shown on the row.
 * output: { items: report rows with outcome (same rows included, for the counts), blocked: null | { family, state, reason } }.
 */
export function compareAuxFamily(kind, family, map, sourceRead, targetRead, statusOf) {
  const layout = AUX_LAYOUT[kind];
  const blocked = (reason) => ({ items: [], blocked: { family, state: 'BLOCKED', reason } });
  if (sourceRead.state !== 'READ') return blocked('SOURCE ' + sourceRead.code);
  if (targetRead.state !== 'READ') return blocked('TARGET ' + targetRead.code);
  const mismatch = orderMismatch(map, sourceRead, targetRead);
  if (mismatch) return blocked('CIIFR_AUX_ELEMENT_ORDER_MISMATCH ' + mismatch);
  const items = [];
  const sv = layout.versions[String(sourceRead.version)], tv = layout.versions[String(targetRead.version)];
  const anyRecord = sourceRead.byElement.size || targetRead.byElement.size;
  if (!anyRecord) return { items, blocked: null };
  if (!sv || !tv || !sameShape(sv.rowShape, tv.rowShape)) {
    return blocked('CIIFR_AUX_LAYOUT_DIFFERS_BY_VERSION (SOURCE v' + sourceRead.version + ', TARGET v' + targetRead.version + ')');
  }
  const fields = sv.fields, indexes = fieldIndexes(sv.rowShape, fields);
  for (const e of map.elements) {
    if (!['mapped', 'reversed'].includes(e.status)) continue;
    const s = sourceRead.byElement.get(e.sourceElement), t = targetRead.byElement.get(e.targetElement);
    if (!s && !t) continue;
    const base = { family, sourceKey: e.source, targetKey: e.target, sourceElement: e.sourceElement, targetElement: e.targetElement,
      mapStatus: statusOf(e), sourceWitness: witness(s, layout.section), targetWitness: witness(t, layout.section) };
    items.push(...elementItems(kind, layout, fields, indexes, e, s, t, base));
  }
  return { items, blocked: null };
}
