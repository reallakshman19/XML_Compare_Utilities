/* CIIFR Compare & Transfer, step M2b-1: compares one element-owned auxiliary family (note Rev 2.4 §6.2 row 7, §6.3) for
 * every element the map marks mapped or reversed, from the exact records aux-records.js reads. Read only, pure.
 * Rules (note §6.2.1):
 * - pointer numbers are never compared; the record reached through each side's pointer is compared by content;
 * - a record on one side only gives "only in SOURCE" / "only in TARGET";
 * - node fields (bend NODE1-3) are not element nodes, so the node map cannot translate them: they are compared as an
 *   offset from the owning element's TO node (0 = not set);
 * - a reversed element with a record is held: the bend belongs to the TO end, so its fields do not line up;
 * - a family that cannot be read on either side is BLOCKED (named, never "0 differences").
 * Values compare as stored with the engine's absolute tolerance (note §6.3). */
import { AUX_LAYOUT } from './aux-records.js';

export const VALUE_TOLERANCE = 1e-9;
const SAME = 'same', CHANGED = 'changed', ONLY_SOURCE = 'only in SOURCE', ONLY_TARGET = 'only in TARGET', HELD = 'held';
export const REVERSED_HELD_REASON = 'AUX_RECORD_ON_REVERSED_ELEMENT (the record belongs to the TO end)';

const offsetText = (node, to) => {
  if (!node) return '0';
  const off = node - Number(to);
  return node + ' (TO' + (off < 0 ? '-' : '+') + Math.abs(off) + ')';
};
const witness = (record, section) => (record ? section + ' record ' + record.pointer + ', CII lines ' + record.lines[0] + '-' + record.lines[1] : '');

/** One row per field of a record present on both sides. */
function fieldItems(layout, s, t, base) {
  return layout.fields.map((f) => {
    const i = f.row * 6 + f.column;
    const a = s.values[i], b = t.values[i];
    if (f.kind === 'node') {
      const offA = a ? a - Number(s.to) : null, offB = b ? b - Number(t.to) : null;
      return { ...base, property: f.label + ' (offset from TO)', outcome: offA === offB ? SAME : CHANGED,
        sourceValue: offsetText(a, s.to), targetValue: offsetText(b, t.to), delta: '' };
    }
    const changed = Math.abs(a - b) > VALUE_TOLERANCE;
    return { ...base, property: f.label, outcome: changed ? CHANGED : SAME, sourceValue: String(a), targetValue: String(b),
      delta: changed ? String(Number((b - a).toPrecision(12))) : '' };
  });
}

/** Items of one mapped element: presence, then its fields (or one held item when reversed). */
function elementItems(layout, family, e, s, t, base) {
  const word = layout.noun.toLowerCase();
  const presence = (outcome) => ({ ...base, property: layout.noun + ' presence', outcome,
    sourceValue: s ? word : 'no ' + word, targetValue: t ? word : 'no ' + word, delta: '' });
  if (e.status === 'reversed') {
    // The reason first, then the record witness of each side, so the row still says where the record is.
    return [{ ...presence(HELD), property: layout.noun + ' record (reversed element)',
      sourceWitness: REVERSED_HELD_REASON + (base.sourceWitness ? '; ' + base.sourceWitness : '') }];
  }
  if (s && !t) return [presence(ONLY_SOURCE)];
  if (!s && t) return [presence(ONLY_TARGET)];
  return [presence(SAME), ...fieldItems(layout, s, t, base)];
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

/**
 * Compare family `kind` (a key of AUX_LAYOUT) between the two reads.
 * input: kind, family (report family name), map (CIIFR.NodeMap.v1), sourceRead / targetRead (readAuxRecords results),
 *        statusOf(mapElement) -> the map status text shown on the row.
 * output: { items: report rows with outcome (same rows included, for the counts), blocked: null | { family, state, reason } }.
 */
export function compareAuxFamily(kind, family, map, sourceRead, targetRead, statusOf) {
  const layout = AUX_LAYOUT[kind];
  const blockedBy = sourceRead.state !== 'READ' ? 'SOURCE ' + sourceRead.code : targetRead.state !== 'READ' ? 'TARGET ' + targetRead.code : null;
  const mismatch = blockedBy ? null : orderMismatch(map, sourceRead, targetRead);
  if (blockedBy || mismatch) {
    return { items: [], blocked: { family, state: 'BLOCKED', reason: blockedBy || 'CIIFR_AUX_ELEMENT_ORDER_MISMATCH ' + mismatch } };
  }
  const items = [];
  for (const e of map.elements) {
    if (!['mapped', 'reversed'].includes(e.status)) continue;
    const s = sourceRead.byElement.get(e.sourceElement), t = targetRead.byElement.get(e.targetElement);
    if (!s && !t) continue;
    const base = { family, sourceKey: e.source, targetKey: e.target, sourceElement: e.sourceElement, targetElement: e.targetElement,
      mapStatus: statusOf(e), sourceWitness: witness(s, layout.section), targetWitness: witness(t, layout.section) };
    items.push(...elementItems(layout, family, e, s, t, base));
  }
  return { items, blocked: null };
}
