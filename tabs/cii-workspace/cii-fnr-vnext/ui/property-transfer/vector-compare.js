/* CIIFR Compare & Transfer, step M2b-3: compares the displacement or force records of every mapped node (concept note
 * Rev 2.6 §6.2 row 9, §6.2.3, §6.3), from the exact records aux-records.js reads. Read only, pure.
 * Rules (note §6.2.3):
 * - the records are node-owned: the node stored in a record slot is translated through the node map (as CNode), so the
 *   element that points to the record and its direction do not matter;
 * - a node with records in more than one slot on one side is held: records are never paired by order;
 * - values compare as stored, vector by vector (9 vectors of 6 values), with the engine's absolute tolerance;
 *   9999.99 ("not set") is compared like any other value, so "not set" against 0 is "changed" (shown without a delta);
 * - a record at a node the map does not pair is "not mapped" (named, not compared);
 * - a family that cannot be read on either side is BLOCKED (named, never "0 differences"). */
import { AUX_LAYOUT, nodeVectorRecords, VECTOR_COMPONENTS } from './aux-records.js';
import { VALUE_TOLERANCE } from './aux-compare.js';

export const NOT_SET = 9999.99;
export const VECTOR_PAIRING_HELD = 'VECTOR_RECORD_PAIRING_REFUSED';
const SAME = 'same', CHANGED = 'changed', ONLY_SOURCE = 'only in SOURCE', ONLY_TARGET = 'only in TARGET', HELD = 'held',
  NOT_MAPPED = 'not mapped';
// Displacement values as the 3DC writer stores them (cii2019_displmnt_sync.py: DX, DY, DZ, RX, RY, RZ). No writer confirms
// the order of the force values, so they are labelled by position (note §6.2.3).
const DISPLACEMENT_COMPONENTS = Object.freeze(['DX', 'DY', 'DZ', 'RX', 'RY', 'RZ']);
const LABEL = Object.freeze({
  DISPLMNT: (vector, c) => 'Displacement D' + vector + ' ' + DISPLACEMENT_COMPONENTS[c],
  FORCMNT: (vector, c) => 'Force F' + vector + ' value ' + (c + 1),
});

export const valueText = (v) => (v === NOT_SET ? '9999.99 (not set)' : String(v));
const witness = (section, e) => (e ? section + ' record ' + e.pointer + ' slot ' + e.slot + ' (element ' + e.from + '->' + e.to
  + '), CII lines ' + e.lines[0] + '-' + e.lines[1] : '');
const sameShape = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

/** One item per value of a record present on both sides (unchanged ones included, for the counts). */
function valueItems(kind, s, t, base) {
  return s.values.map((a, i) => {
    const b = t.values[i];
    const changed = Math.abs(a - b) > VALUE_TOLERANCE;
    return { ...base, property: LABEL[kind](Math.floor(i / VECTOR_COMPONENTS) + 1, i % VECTOR_COMPONENTS),
      outcome: changed ? CHANGED : SAME, sourceValue: valueText(a), targetValue: valueText(b),
      // No numeric difference against "not set" (review N3): 9999.99 is a flag, not a displacement.
      delta: changed && a !== NOT_SET && b !== NOT_SET ? String(Number((b - a).toPrecision(12))) : '' };
  });
}

/**
 * Compare family `kind` (DISPLMNT or FORCMNT) between the two reads.
 * input: kind, family (report family name), pairs (Map SOURCE node -> TARGET node, map.js nodeCorrespondence),
 *        sourceRead / targetRead (readAuxRecords results), statusOf(sourceNode) -> the map status text shown on the row.
 * output: { items: report rows with outcome (same rows included, for the counts), blocked: null | { family, state, reason } }.
 */
export function compareNodeVectors(kind, family, pairs, sourceRead, targetRead, statusOf) {
  const layout = AUX_LAYOUT[kind];
  const blocked = (reason) => ({ items: [], blocked: { family, state: 'BLOCKED', reason } });
  if (sourceRead.state !== 'READ') return blocked('SOURCE ' + sourceRead.code);
  if (targetRead.state !== 'READ') return blocked('TARGET ' + targetRead.code);
  const S = nodeVectorRecords(sourceRead), T = nodeVectorRecords(targetRead);
  const items = [];
  if (!S.size && !T.size) return { items, blocked: null };
  const sv = layout.versions[String(sourceRead.version)], tv = layout.versions[String(targetRead.version)];
  if (S.size && T.size && (!sv || !tv || !sameShape(sv.rowShape, tv.rowShape))) {
    return blocked('CIIFR_AUX_LAYOUT_DIFFERS_BY_VERSION (SOURCE v' + sourceRead.version + ', TARGET v' + targetRead.version + ')');
  }
  const word = layout.noun.toLowerCase();
  const reverse = new Map([...pairs].map(([s, t]) => [t, s]));
  const recordsText = (list) => (list.length ? list.length + ' ' + word + ' record' + (list.length > 1 ? 's' : '') : 'no ' + word);

  const node = (sNode, tNode, sList, tList) => {
    const base = { family, sourceKey: sNode ? 'node ' + sNode : '', targetKey: tNode ? 'node ' + tNode : '',
      sourceNode: sNode || null, targetNode: tNode || null, mapStatus: sNode ? statusOf(sNode) : '',
      sourceWitness: sList.map((e) => witness(layout.section, e)).join('; '), targetWitness: tList.map((e) => witness(layout.section, e)).join('; ') };
    if (!sNode || !tNode) {
      // The map pairs no node with this one: its record is named, not compared (note §6.3 "not mapped").
      items.push({ ...base, property: layout.noun + ' record (node not mapped)', outcome: NOT_MAPPED,
        sourceValue: sNode ? recordsText(sList) : '', targetValue: tNode ? recordsText(tList) : '', delta: '' });
      return;
    }
    if (sList.length > 1 || tList.length > 1) {
      items.push({ ...base, property: layout.noun + ' record pairing', outcome: HELD, sourceValue: recordsText(sList),
        targetValue: recordsText(tList), delta: '', sourceWitness: VECTOR_PAIRING_HELD + ' (' + sList.length + ' SOURCE, '
          + tList.length + ' TARGET records at the node; never paired by order)' + (base.sourceWitness ? '; ' + base.sourceWitness : '') });
      return;
    }
    const [s] = sList, [t] = tList;
    const presence = (outcome) => ({ ...base, property: layout.noun + ' presence', outcome, sourceValue: s ? word : 'no ' + word,
      targetValue: t ? word : 'no ' + word, delta: '' });
    if (s && !t) { items.push(presence(ONLY_SOURCE)); return; }
    if (!s && t) { items.push(presence(ONLY_TARGET)); return; }
    items.push(presence(SAME), ...valueItems(kind, s, t, base));
  };

  for (const [sNode, sList] of S) {
    const tNode = pairs.get(sNode);
    node(sNode, tNode || null, sList, tNode ? T.get(tNode) || [] : []);
  }
  for (const [tNode, tList] of T) {
    const sNode = reverse.get(tNode);
    if (!sNode) node(null, tNode, [], tList);
    else if (!S.has(sNode)) node(sNode, tNode, [], tList);
  }
  return { items, blocked: null };
}
