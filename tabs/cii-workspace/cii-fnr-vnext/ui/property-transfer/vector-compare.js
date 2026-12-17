/* CIIFR Compare & Transfer, steps M2b-3 and M2b-4: compares the node-owned records of every mapped node (concept note
 * Rev 2.7 §6.2 rows 9-10, §6.2.3, §6.2.4, §6.3): displacements, forces and equipment from the exact records aux-records.js
 * reads; nozzles and hanger fields from the MISCEL_1 records miscel-records.js reads. Read only, pure.
 * Rules (note §6.2.3):
 * - the records are node-owned: the node stored in a record slot is translated through the node map (as CNode), so the
 *   element that points to the record and its direction do not matter;
 * - a node with records in more than one slot on one side is held: records are never paired by order;
 * - values compare as stored, vector by vector (9 vectors of 6 values), with the engine's absolute tolerance;
 *   9999.99 ("not set") is compared like any other value, so "not set" against 0 is "changed" (shown without a delta);
 * - a record at a node the map does not pair is "not mapped" (named, not compared);
 * - a family that cannot be read on either side is BLOCKED (named, never "0 differences"). */
import { AUX_LAYOUT, nodeVectorRecords, VECTOR_COMPONENTS, EQUIPMENT_SHAPE } from './aux-records.js';
import { nozzleLabel, HANGER_VALUE_NAMES } from './miscel-records.js';
import { VALUE_TOLERANCE } from './aux-compare.js';

export const NOT_SET = 9999.99;
export const VECTOR_PAIRING_HELD = 'VECTOR_RECORD_PAIRING_REFUSED';
const SAME = 'same', CHANGED = 'changed', ONLY_SOURCE = 'only in SOURCE', ONLY_TARGET = 'only in TARGET', HELD = 'held',
  NOT_MAPPED = 'not mapped';
// Displacement values as the 3DC writer stores them (cii2019_displmnt_sync.py: DX, DY, DZ, RX, RY, RZ). No writer confirms
// the order of the force values, so they are labelled by position (note §6.2.3).
const DISPLACEMENT_COMPONENTS = Object.freeze(['DX', 'DY', 'DZ', 'RX', 'RY', 'RZ']);
// Equipment values are labelled by place in the record ("Equipment row 1 field 2"; value i follows the node); no CAESAR record
// names them, so they are written by place (Rev 4.12, equipment-rule.js).
function equipmentLabel(i) {
  let flat = i + 1;
  for (let r = 0; r < EQUIPMENT_SHAPE.length; r += 1) {
    if (flat < EQUIPMENT_SHAPE[r]) return 'Equipment row ' + (r + 1) + ' field ' + (flat + 1);
    flat -= EQUIPMENT_SHAPE[r];
  }
  return 'Equipment value ' + (i + 2);
}
/** Label of value i (0-based, after the node) of a record of each kind. */
export const LABEL = Object.freeze({
  DISPLMNT: (i) => 'Displacement D' + (Math.floor(i / VECTOR_COMPONENTS) + 1) + ' ' + DISPLACEMENT_COMPONENTS[i % VECTOR_COMPONENTS],
  FORCMNT: (i) => 'Force F' + (Math.floor(i / VECTOR_COMPONENTS) + 1) + ' value ' + ((i % VECTOR_COMPONENTS) + 1),
  EQUIPMNT: equipmentLabel,
  NOZZLE: nozzleLabel,
  HANGER: (i) => HANGER_VALUE_NAMES[i] || 'Hanger value ' + (i + 1),
});
/** Values (0-based, after the record's own node) that are node numbers: compared through the node map, never written
 * (M3b review round 1, S1 and N5). Hanger IHGRFREE 1-2 (free anchor nodes) and IHGRCN (connecting node), as the 3DC writer
 * stores them (cii2019_hanger_miscel_control.py: FREEANCHOR1/2, CNODE); nozzle value 2, the vessel node (3DC
 * inputxml_to_cii2019.py: VESSEL_NODE / TANK_NODE). */
export const NODE_VALUES = Object.freeze({ HANGER: Object.freeze([13, 14, 20]), NOZZLE: Object.freeze([0]) });

export const valueText = (v) => (v === NOT_SET ? '9999.99 (not set)' : String(v));
const witness = (section, e) => (!e ? '' : e.witness || section + ' record ' + e.pointer + ' slot ' + e.slot + ' (element ' + e.from + '->'
  + e.to + '), CII lines ' + e.lines[0] + '-' + e.lines[1]);
const sameShape = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

/** One item per value of a record present on both sides (unchanged ones included, for the counts). Text values (hanger
 * TAG and GUID) compare as trimmed text; node values through the node map (0 = no node; a node the map does not pair is
 * compared as stored); numbers with the engine's tolerance. */
function valueItems(label, s, t, base, nodeValues = [], pairs = new Map()) {
  return s.values.map((a, i) => {
    const b = t.values[i];
    if (nodeValues.includes(i) && typeof a === 'number' && typeof b === 'number') {
      const mapped = a !== 0 && pairs.has(String(a));
      const same = a === 0 ? b === 0 : mapped ? pairs.get(String(a)) === String(b) : a === b;
      return { ...base, property: label(i), outcome: same ? SAME : CHANGED, sourceValue: String(a), targetValue: String(b), delta: '', fieldKind: 'node' };
    }
    const text = typeof a === 'string' || typeof b === 'string';
    const changed = text ? a !== b : Math.abs(a - b) > VALUE_TOLERANCE;
    if (text) return { ...base, property: label(i), outcome: changed ? CHANGED : SAME, sourceValue: String(a), targetValue: String(b), delta: '', fieldKind: 'text' };
    return { ...base, property: label(i),
      outcome: changed ? CHANGED : SAME, sourceValue: valueText(a), targetValue: valueText(b),
      sourceNumber: a, targetSpan: t.valueSpans?.[i] ?? null,   // M3b: the TARGET field and the SOURCE number
      // No numeric difference against "not set" (review N3): 9999.99 is a flag, not a displacement.
      delta: changed && a !== NOT_SET && b !== NOT_SET ? String(Number((b - a).toPrecision(12))) : '' };
  });
}

/**
 * Compare family `kind` (DISPLMNT, FORCMNT or EQUIPMNT) between the two reads.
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
  return compareNodeRecords({ family, noun: layout.noun, section: layout.section, label: LABEL[kind] }, pairs, S, T, statusOf);
}

/**
 * The node-owned compare itself, for records already read on both sides.
 * input: spec { family, noun, section, label(i), presence (default true: one presence row per node pair; false where the
 *        engine already gives presence, as for hangers), nodeValues (value indexes that are node numbers) }, pairs (SOURCE node -> TARGET node), S / T (Map node text ->
 *        [{ values, witness? , ... }]), statusOf(sourceNode).
 * output: { items, blocked: null }.
 */
export function compareNodeRecords(spec, pairs, S, T, statusOf) {
  const { family, noun, section, label, presence: withPresence = true, nodeValues = [] } = spec;
  const items = [];
  const layout = { noun, section };
  const word = noun.toLowerCase();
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
    if (s && !t) { if (withPresence) items.push(presence(ONLY_SOURCE)); return; }
    if (!s && t) { if (withPresence) items.push(presence(ONLY_TARGET)); return; }
    if (!s && !t) return;
    items.push(...(withPresence ? [presence(SAME)] : []), ...valueItems(label, s, t, base, nodeValues, pairs));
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
