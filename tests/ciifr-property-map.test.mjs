// CIIFR Compare & Transfer M1: node map tests (concept note Rev 2.0 §12.2 "M1 Map").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  readCiiForMap, mapCiiPair, checkMapSettings, nodeCorrespondence, nodeMapJsonText, loadNodeMap, STATUS, ruleC,
} from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair, formatCiiField } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { pairCiiRestraintRecords } from '../tabs/cii-workspace/cii-workspace-restraint-pairing.js';
import { indexCiiV14 } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/cii-index.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const FIXTURES = {
  'EF-05': 'fixtures/uxml-v2-transfer/EF05-on/step10.cii',
  BM2: 'fixtures/uxml-v2-transfer/BM2-on/step10.cii',
  'RMS-BLOW-1': 'fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii',
  'S1 (v14)': 'Benchmark/S1.CII',
};
const EF05 = text(FIXTURES['EF-05']);
const sha = (t) => createHash('sha256').update(t, 'latin1').digest('hex');
const doc = (t, side = 'SOURCE', name = side) => readCiiForMap({ text: t, sha256: sha(t), side, name });
const pair = (sourceText, targetText, settings = {}, options = {}) =>
  mapCiiPair(doc(sourceText), doc(targetText, 'TARGET'), settings, { createdAt: 'T', ...options });
const row = (map, source) => map.nodes.find((r) => r.source === String(source));
const wrong = (map, rename = (id) => id) => map.nodes.filter((r) => r.source && r.target && r.target !== rename(r.source));

// A small hand-made CII: elements [from, to, [dx, dy, dz]], one COORDS row per placed piece.
function cii({ elements, coords = [], version = 11, units = ['   25.4000      4.44822', '  SI (mm)'] }) {
  const fields = (values) => '  ' + values.map(formatCiiField).join('');
  const rows = elements.flatMap(([from, to, d]) => Array.from({ length: 15 }, (_, i) =>
    i === 0 ? fields([from, to, ...d, 100]) : i === 1 ? fields([5, 0, 0, 0, 0, 0]) : fields([0, 0, 0, 0, 0, 0])));
  return ['#$ VERSION', '        5.00000      ' + version.toFixed(4) + '    1252',
    '#$ CONTROL', String(elements.length).padStart(15) + '            0            0            0            0            0',
    '#$ ELEMENTS', ...rows, '#$ UNITS', ...units,
    ...(coords.length ? ['#$ COORDS', String(coords.length).padStart(15),
      ...coords.map(([n, xyz]) => String(n).padStart(15) + xyz.map((v) => v.toFixed(4).padStart(13)).join(''))] : []),
  ].join('\n') + '\n';
}

test('self-pair of each fixture: every node same place, 0 to pick, 0 wrong, every element mapped', () => {
  for (const [name, path] of Object.entries(FIXTURES)) {
    const t = text(path), map = pair(t, t);
    assert.equal(map.counts.samePlace, map.source.nodes, name);
    assert.equal(map.counts.yourPick, 0, name);
    assert.equal(wrong(map).length, 0, name);
    assert.equal(map.counts.elements.mapped, map.source.elements, name);
    assert.equal(map.anchorRequest, false, name);
  }
});

test('EF-05 self-pair: the 6 pairs of nodes 3 mm apart map by rule (b); BM2 coincident nodes by rule (c)', () => {
  const ef = pair(EF05, EF05);
  assert.equal(ef.nodes.filter((r) => r.rule === 'b').length, 12);
  assert.equal(row(ef, 3150).target, '3150');
  assert.equal(row(ef, 10070).target, '10070');
  const bm2 = text(FIXTURES.BM2), map = pair(bm2, bm2);
  assert.deepEqual(['10', '40', '860', '880'].map((id) => [row(map, id).target, row(map, id).rule]),
    [['10', 'c'], ['40', 'c'], ['860', 'c'], ['880', 'c']]);
});

test('moved 5 mm -> same place with residual 5; moved 40 mm -> moved', () => {
  const { text: t } = makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 150, by: [5, 0, 0] },
    { kind: 'NODE_MOVE', node: 2920, by: [40, 0, 0] }]);
  const map = pair(EF05, t);
  assert.equal(row(map, 150).status, STATUS.SAME);
  assert.ok(Math.abs(row(map, 150).residual[0] - 5) < 1e-6);
  assert.equal(row(map, 2920).status, STATUS.MOVED);
  assert.ok(Math.abs(row(map, 2920).distance - 40) < 1e-6);
  assert.equal(map.counts.samePlace, 616);
  assert.equal(wrong(map).length, 0);
});

test('runner-up only 0.5 mm farther -> both nodes are your pick, with their candidates', () => {
  const { text: t } = makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 3150, by: [0, 0, -2.5] }]);
  const map = pair(EF05, t);
  for (const id of ['3150', '10070']) {
    assert.equal(row(map, id).status, STATUS.PICK, id);
    assert.deepEqual(row(map, id).candidates.map((c) => c.target).sort(), ['10070', '3150']);
  }
  assert.equal(map.counts.yourPick, 2);
});

test('SRSS distance: (5,5,5) = 8.66 mm -> moved; (4,4,0) = 5.66 mm -> same place; exactly 7.00 mm -> same place', () => {
  let map = pair(EF05, makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 150, by: [5, 5, 5] }]).text);
  assert.equal(row(map, 150).status, STATUS.MOVED);
  assert.ok(Math.abs(row(map, 150).distance - Math.sqrt(75)) < 1e-6);
  map = pair(EF05, makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 3150, by: [4, 4, 0] }]).text);
  assert.equal(row(map, 3150).status, STATUS.SAME);
  assert.equal(row(map, 3150).target, '3150');
  assert.ok(row(map, 3150).round >= 2, 'mapped in a later pass-1 round');
  map = pair(EF05, makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 150, by: [7, 0, 0] }]).text);
  assert.equal(row(map, 150).status, STATUS.SAME);
});

test('deleted component -> its node only in SOURCE; the pairs after it keep their partners although renumbered', () => {
  const g = doc(EF05).graph, seeded = new Set(g.coordinateFrames.flatMap((f) => f.witnesses));
  const end = g.edges.find((e) => Number(e.to) < 5000 && g.nodeIndex.get(e.to).degree === 1 && !seeded.has(e.to));
  const { text: t, manifest } = makeSyntheticPair(EF05, [{ kind: 'DELETE_END_ELEMENT', element: end.index + 1 },
    { kind: 'RENUMBER', from: 5000, add: 100000 }]);
  assert.deepEqual(manifest[0].nodesGone, [end.to]);
  const map = pair(EF05, t);
  assert.equal(row(map, end.to).status, STATUS.ONLY_SOURCE);
  const renamed = (id) => (Number(id) >= 5000 ? String(Number(id) + 100000) : id);
  assert.equal(wrong(map, renamed).length, 0);
  assert.equal(map.counts.samePlace, 616);
  assert.equal(row(map, 5930).target, '105930');
  assert.equal(map.elements.find((e) => e.sourceElement === end.index + 1).status, 'not mapped');
});

test('frame shifted 1000 mm -> anchors requested; 3 anchors (rigid fit) or 1 anchor (shift only) -> all same place', () => {
  const { text: t } = makeSyntheticPair(EF05, [{ kind: 'FRAME_SHIFT', by: [1000, 0, 0] }]);
  const shifted = pair(EF05, t);
  assert.equal(shifted.anchorRequest, true);
  assert.ok(shifted.counts.samePlace < 0.5 * shifted.source.nodes, 'fewer than half map in pass 1');
  const three = pair(EF05, t, {}, { poses: [{ anchors: [{ source: 10, target: 10 }, { source: 2920, target: 2920 }, { source: 5000, target: 5000 }] }] });
  assert.equal(three.counts.anchor, 3);
  assert.equal(three.counts.samePlace, 614);
  assert.equal(wrong(three).length, 0);
  assert.equal(three.settings.frame, 'ANCHORS');
  assert.ok(three.settings.poses[0].anchorResiduals.every((r) => r.distance < 1e-6));
  const one = pair(EF05, t, {}, { poses: [{ anchors: [{ source: 10, target: 10 }] }] });
  assert.deepEqual(one.settings.poses[0].rotation, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  assert.ok(Math.abs(one.settings.poses[0].translation[0] - 1000) < 1e-6);
  assert.equal(one.counts.samePlace, 616);
  assert.throws(() => pair(EF05, t, {}, { poses: [{ anchors: [{ source: 10, target: 10 }, { source: 30, target: 30 }] }] }),
    /CIIFR_TWO_ANCHORS_TWIST_UNDETERMINED/);
});

const line = (extra = []) => cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]], [30, 40, [1000, 0, 0]], ...extra],
  coords: [[10, [0, 0, 0]]] });

test('element map: mapped, reversed, split, merged (with element only and station), not mapped', () => {
  const reversedT = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 20, [-1000, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  let map = pair(line(), reversedT);
  const el = (m, key) => m.elements.find((e) => e.source === key);
  assert.equal(el(map, '10->20').status, 'mapped');
  assert.equal(el(map, '20->30').status, 'reversed');
  assert.equal(el(map, '20->30').target, '30->20');
  const splitT = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 25, [400, 0, 0]], [25, 30, [600, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  map = pair(line(), splitT);
  assert.equal(el(map, '20->30').status, 'split');
  assert.deepEqual(el(map, '20->30').targetPath, ['20->25', '25->30']);
  assert.equal(map.nodes.find((r) => r.target === '25').status, STATUS.ONLY_TARGET);
  const mergedS = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 25, [400, 0, 0]], [25, 30, [600, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  map = pair(mergedS, line());
  assert.equal(el(map, '20->25').status, 'merged');
  assert.equal(el(map, '25->30').status, 'merged');
  assert.equal(el(map, '25->30').target, '20->30');
  assert.equal(row(map, 25).status, STATUS.ELEMENT_ONLY);
  assert.equal(row(map, 25).onTargetElement, '20->30');
  assert.ok(Math.abs(row(map, 25).stationMm - 400) < 1e-6);
  map = pair(line(), cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] }));
  assert.equal(el(map, '30->40').status, 'not mapped');
  assert.equal(row(map, 40).status, STATUS.ONLY_SOURCE);
});

test('duplicate FROM->TO elements: same count paired in order; a different count is ambiguous', () => {
  const twice = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]], [20, 30, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  const once = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  let map = pair(twice, twice);
  assert.deepEqual(map.elements.filter((e) => e.source === '20->30').map((e) => [e.status, e.sourceElement, e.targetElement]),
    [['mapped', 2, 2], ['mapped', 3, 3]]);
  map = pair(twice, once);
  assert.deepEqual(map.elements.filter((e) => e.source === '20->30').map((e) => e.status), ['ambiguous', 'ambiguous']);
});

test('rule (c) only breaks exact ties, and only when the element neighbours tell the two nodes apart', () => {
  // 30 and 35 sit at the same place with the same neighbours (20 and 40): geometry and topology cannot tell them apart.
  const same = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]], [20, 35, [1000, 0, 0]], [30, 40, [1000, 0, 0]],
    [35, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  let map = pair(same, same);
  assert.deepEqual([row(map, 30).status, row(map, 35).status], [STATUS.PICK, STATUS.PICK]);
  // 30 and 35 at the same place, 35 a dead end: the neighbours decide.
  const apart = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]], [30, 40, [1000, 0, 0]], [20, 35, [1000, 0, 0]]],
    coords: [[10, [0, 0, 0]]] });
  map = pair(apart, apart);
  assert.deepEqual([row(map, 30).target, row(map, 30).rule, row(map, 35).target, row(map, 35).rule], ['30', 'c', '35', 'c']);
});

test('rule (a) needs the only candidate to be claimed by no other SOURCE node still in play', () => {
  // SOURCE 10's only candidate is TARGET 30, but SOURCE 20 is nearer to 30 (and also near 40, 0.5 mm farther).
  const s = cii({ elements: [[10, 11, [0, 0, 1000]], [20, 21, [0, 0, 1000]]], coords: [[10, [0, 0, 0]], [20, [7, 0, 0]]] });
  const t = cii({ elements: [[30, 11, [-6, 0, 1000]], [40, 21, [-1.5, 0, 1000]]], coords: [[30, [6, 0, 0]], [40, [8.5, 0, 0]]] });
  const map = pair(s, t);
  assert.equal(row(map, 10).status, STATUS.PICK);
  assert.deepEqual(row(map, 10).candidates.map((c) => c.target), ['30']);
  assert.equal(row(map, 20).status, STATUS.PICK);
  assert.deepEqual([row(map, 11).target, row(map, 21).target], ['11', '21']);
});

test('pass 2 never offers a TARGET node reserved by a pass-1 your-pick row', () => {
  const s = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 40, [40, 0, 0]]], coords: [[10, [0, 0, 0]], [30, [5000, 0, 0]]] });
  const t = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 40, [98, 0, 0]], [50, 60, [0, 0, -1000]]],
    coords: [[10, [0, 0, 0]], [30, [5002, 0, 0]], [50, [4998.5, 0, 0]]] });
  const map = pair(s, t);
  assert.equal(row(map, 30).status, STATUS.PICK);
  assert.deepEqual(row(map, 30).candidates.map((c) => c.target), ['50', '30']);
  assert.equal(row(map, 40).target, '40');
  assert.equal(row(map, 40).status, STATUS.MOVED);
});

test('map JSON round trip; a sha that does not match is refused; other settings re-run and list changed picks', () => {
  const { text: t } = makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 3150, by: [0, 0, -2.5] }]);
  const S = doc(EF05), T = doc(t, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T', picks: { 3150: '3150', 10070: '10070' }, unticks: ['150'] });
  assert.equal(row(map, 3150).decidedBy, 'USER');
  assert.equal(row(map, 3150).target, '3150');
  const jsonText = nodeMapJsonText(map);
  const again = loadNodeMap(jsonText, S, T, { createdAt: 'T' });
  assert.equal(nodeMapJsonText(again.map), jsonText);
  assert.deepEqual(again.changed, []);
  assert.equal(again.settingsChanged, false);
  assert.throws(() => loadNodeMap(jsonText, S, doc(EF05, 'TARGET')), /CIIFR_MAP_SHA_MISMATCH/);
  const looser = loadNodeMap(jsonText, S, T, { createdAt: 'T', settings: { clearGapMm: 0.4 } });
  assert.equal(looser.settingsChanged, true);
  assert.deepEqual(looser.changed.map((c) => c.source).sort(), ['10070', '3150']);
  assert.equal(row(looser.map, 3150).decidedBy, 'AUTO');
  assert.equal(row(looser.map, 150).decidedBy, 'UNTICKED');
});

test('an unticked auto pair stays unticked through the JSON and is not used', () => {
  const S = doc(EF05), T = doc(EF05, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T', unticks: ['150'] });
  assert.equal(map.counts.unticked, 1);
  assert.equal(map.counts.samePlace, 616);
  assert.equal(nodeCorrespondence(map).has('150'), false);
  const loaded = loadNodeMap(nodeMapJsonText(map), S, T, { createdAt: 'T' }).map;
  assert.equal(row(loaded, 150).decidedBy, 'UNTICKED');
  assert.equal(nodeCorrespondence(loaded).has('150'), false);
  assert.equal(nodeCorrespondence(loaded).size, 616);
});

test('tolerance limits: samePlaceMm 0.1-50, movedMm above samePlaceMm and at most 1000, clearGapMm 0-10', () => {
  assert.deepEqual(checkMapSettings({}), { samePlaceMm: 7, movedMm: 100, clearGapMm: 1 });
  for (const bad of [{ samePlaceMm: 0.05 }, { samePlaceMm: 51 }, { movedMm: 1001 }, { samePlaceMm: 20, movedMm: 20 },
    { clearGapMm: -1 }, { clearGapMm: 11 }, { samePlaceMm: 'x' }])
    assert.throws(() => checkMapSettings(bad), /CIIFR_MAP_SETTING_OUT_OF_RANGE/, JSON.stringify(bad));
  assert.doesNotThrow(() => checkMapSettings({ samePlaceMm: 0.1, movedMm: 1000, clearGapMm: 10 }));
});

test('refusals of §5.1: not CII, version 15, section out of order, NUMELT mismatch, non-mm units, UNITS differ', () => {
  const base = line();
  assert.throws(() => doc('hello\n'), /CIIFR_NOT_CII/);
  assert.throws(() => doc(cii({ elements: [[10, 20, [1, 0, 0]]], version: 15 })), /CIIFR_CII_VERSION_UNSUPPORTED:15/);
  assert.throws(() => doc(base.replace('#$ UNITS', '#$ RESTRANT').replace('#$ CONTROL', '#$ UNITS_X')
    .replace('#$ RESTRANT', '#$ CONTROL')), /CIIFR_CII_SECTION_OUT_OF_ORDER/);
  assert.throws(() => doc(base.replace(/\n {14}3 /, '\n              4 ')), /CII_CONTROL_ELEMENTS_COUNT_MISMATCH/);
  assert.throws(() => doc(base.replace('SI (mm)', 'English')), /UNSUPPORTED_OR_MISSING_CII_NATIVE_MM_UNITS/);
  const other = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]],
    units: ['   25.4000      4.45000', '  SI (mm)'] });
  assert.throws(() => pair(base, other), /CIIFR_UNITS_DIFFER/);
  const v14 = cii({ elements: [[10, 20, [1000, 0, 0]], [20, 30, [1000, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]],
    version: 14, units: ['   2.540000E+01 4.448220E+00', '  SI (mm)'] });
  assert.equal(pair(base, v14).counts.samePlace, 4, 'v11 against v14 of the same model: the same UNITS printed differently');
});

test('relative piece without COORDS is listed until anchored; anchors across two pieces are refused', () => {
  const s = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  const t = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]], [30, [5000, 0, 0]]] });
  let map = pair(s, t);
  assert.equal(row(map, 30).status, STATUS.ONLY_SOURCE);
  assert.equal(row(map, 30).note, 'RELATIVE_PIECE_NEEDS_ANCHORS');
  map = pair(s, t, {}, { poses: [{ anchors: [{ source: 30, target: 30 }] }] });
  assert.equal(row(map, 30).status, STATUS.ANCHOR);
  assert.equal(row(map, 40).status, STATUS.SAME);
  assert.throws(() => pair(s, t, {}, { poses: [{ anchors: [{ source: 10, target: 10 }, { source: 20, target: 20 }, { source: 30, target: 30 }] }] }),
    /ANCHORS_CROSS_DISCONNECTED_COMPONENTS/);
});

test('restraints pair through the map by GUID / tag / CNode / direction; ties, count changes and unmapped CNodes are held', () => {
  const { text: t } = makeSyntheticPair(EF05, [{ kind: 'RENUMBER', from: 5000, add: 100000 }]);
  const nodes = nodeCorrespondence(pair(EF05, t));
  assert.equal(nodes.get('5930'), '105930');
  const rec = (slot, node, cnode, dir, extra = {}) => ({ pointer: 1, slot, node, typeCode: 1, stiffness: 1e12, gap: 0,
    friction: 0, connectingNode: cnode, directionCosines: { x: dir[0], y: dir[1], z: dir[2] }, ...extra });
  // Slot order is swapped in TARGET: the pairing must follow CNode and direction, never slot order.
  const src = [rec(1, 5930, 5000, [1, 0, 0]), rec(2, 5930, 0, [0, 1, 0])];
  const tgt = [rec(1, 105930, 0, [0, 1, 0]), rec(2, 105930, 105000, [1, 0, 0])];
  const paired = pairCiiRestraintRecords(src, tgt, nodes);
  assert.equal(paired.status, 'QUALIFIED');
  assert.deepEqual(paired.pairs.map((p) => [p.source.slot, p.target.slot]), [[1, 2], [2, 1]]);
  assert.equal(paired.pairs[0].proposed.connectingNode, 105000, 'CNode compared and written through the map');
  const tie = pairCiiRestraintRecords([rec(1, 5930, 0, [1, 0, 0]), rec(2, 5930, 0, [1, 0, 0])],
    [rec(1, 105930, 0, [1, 0, 0]), rec(2, 105930, 0, [1, 0, 0])], nodes);
  assert.deepEqual(tie.blockers, ['RESTRAINT_RECORD_PAIRING_AMBIGUOUS']);
  assert.deepEqual(pairCiiRestraintRecords(src, tgt.slice(0, 1), nodes).blockers, ['RESTRAINT_RECORD_CARDINALITY_CHANGE']);
  const unmapped = pairCiiRestraintRecords([rec(1, 5930, 99999, [1, 0, 0])], [rec(1, 105930, 99999, [1, 0, 0])], nodes);
  assert.ok(unmapped.blockers.includes('RESTRAINT_CONNECTING_NODE_CORRESPONDENCE_REQUIRED'));
  const byTag = pairCiiRestraintRecords([rec(1, 5930, 0, [1, 0, 0], { tag: 'A' }), rec(2, 5930, 0, [1, 0, 0], { tag: 'B' })],
    [rec(1, 105930, 0, [1, 0, 0], { tag: 'B' }), rec(2, 105930, 0, [1, 0, 0], { tag: 'A' })], nodes);
  assert.deepEqual(byTag.pairs.map((p) => [p.source.tag, p.target.slot]), [['A', 2], ['B', 1]]);
});

test('the public demo pair (EF-05 + the fixed edit set) maps 616 same place + 1 moved', async () => {
  const edits = JSON.parse(readFileSync(new URL('tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/demo-pair.json', root), 'utf8'));
  assert.equal(edits.source, FIXTURES['EF-05']);
  const { text: t, manifest } = makeSyntheticPair(EF05, edits.edits);
  assert.equal(manifest.length, edits.edits.length);
  const map = pair(EF05, t);
  assert.equal(map.counts.samePlace, 616);
  assert.equal(map.counts.moved, 1);
  assert.equal(row(map, 2920).status, STATUS.MOVED);
  assert.equal(wrong(map).length, 0);
  assert.equal(map.counts.elements.mapped, 616);
});

test('Property Transfer version gate accepts v11 and v14 and refuses others', () => {
  const bytes = (t) => Uint8Array.from(Buffer.from(t, 'latin1'));
  assert.equal(indexCiiV14(bytes(EF05)).version, 11);
  assert.equal(indexCiiV14(bytes(EF05)).counts.NUMELT, 616);
  assert.throws(() => indexCiiV14(bytes(EF05.replace('      11.0000', '      15.0000'))), /UNSUPPORTED_CII_VERSION|PROPERTY_V11_V14_ONLY/);
});

// Review round 1 (PR 331).
test('rule (c) guards, one at a time: no tie, close next candidate, nearer claimant, fitting rival, close other rival', () => {
  const graph = (links) => ({ adjacency: new Map(Object.entries(links).map(([id, to]) => [id, to.map((t) => ({ to: t }))])) });
  const S = graph({ s: ['n1', 'n2'], r: ['n1', 'n2'], q: ['n3'] });
  const T = graph({ A: ['m1', 'm2'], B: ['m1'], C: ['m9'] });
  const ctx = { S, T, mappedOf: (n) => ({ n1: 'm1', n2: 'm2', n3: 'm3' })[n] || null };
  const c = (target, distance) => ({ target, distance });
  const claims = (entries) => new Map(Object.entries(entries).map(([t, list]) => [t, list.map(([source, distance]) => ({ source, distance }))]));
  const tie = [c('A', 2), c('B', 2)];
  assert.equal(ruleC('s', tie, claims({ A: [['s', 2]], B: [['s', 2]] }), 1, null, ctx)?.target, 'A', 'base case: A fits');
  assert.equal(ruleC('s', [c('A', 2)], claims({ A: [['s', 2]] }), 1, null, ctx), null, 'no tie on either side');
  assert.equal(ruleC('s', [...tie, c('C', 2.5)], claims({ A: [['s', 2]], B: [['s', 2]], C: [['s', 2.5]] }), 1, null, ctx), null,
    'the next candidate that is not tied is closer than the clear gap');
  assert.equal(ruleC('s', tie, claims({ A: [['q', 1], ['s', 2]], B: [['s', 2]] }), 1, null, ctx), null, 'a claimant is nearer to A');
  assert.equal(ruleC('s', tie, claims({ A: [['s', 2], ['r', 2]], B: [['s', 2]] }), 1, null, ctx), null, 'a tied rival fits A too');
  assert.equal(ruleC('s', tie, claims({ A: [['s', 2], ['q', 2.5]], B: [['s', 2]] }), 1, null, ctx), null,
    'another claimant of A is closer than the clear gap');
});

test('anchors: one SOURCE or TARGET node may be an anchor only once across every pose', () => {
  const s = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 40, [1000, 0, 0]]], coords: [[10, [0, 0, 0]], [30, [5000, 0, 0]]] });
  assert.throws(() => pair(s, s, {}, { poses: [{ anchors: [{ source: 10, target: 10 }] }, { anchors: [{ source: 30, target: 10 }] }] }),
    /CIIFR_ANCHOR_REPEATED/);
});

test('settings: a blank or non-decimal text is refused, never read as 0 or 16', () => {
  for (const bad of [{ clearGapMm: '' }, { clearGapMm: '  ' }, { samePlaceMm: '0x10' }, { movedMm: '1e2' }, { samePlaceMm: '-1' }])
    assert.throws(() => checkMapSettings(bad), /CIIFR_MAP_SETTING_OUT_OF_RANGE/, JSON.stringify(bad));
  assert.deepEqual(checkMapSettings({ samePlaceMm: ' 7.5 ', movedMm: '100', clearGapMm: '.5' }), { samePlaceMm: 7.5, movedMm: 100, clearGapMm: 0.5 });
});

test('element only needs a station inside the element: near an element end it is only in SOURCE', () => {
  // SOURCE 30 is a dead end 3 mm beyond TARGET 10 (which SOURCE 10 takes): the projection is clamped to the end of 10->20.
  const s = cii({ elements: [[10, 20, [1000, 0, 0]], [30, 31, [0, 0, 1000]]], coords: [[10, [0, 0, 0]], [30, [-3, 0, 0]]] });
  const t = cii({ elements: [[10, 20, [1000, 0, 0]]], coords: [[10, [0, 0, 0]]] });
  const map = pair(s, t);
  assert.equal(row(map, 10).target, '10');
  assert.equal(row(map, 30).status, STATUS.ONLY_SOURCE);
  assert.equal(row(map, 30).onTargetElement, null);
});

test('an unticked user pick survives the map JSON; a pick can be cleared', () => {
  const { text: t } = makeSyntheticPair(EF05, [{ kind: 'NODE_MOVE', node: 3150, by: [0, 0, -2.5] }]);
  const S = doc(EF05), T = doc(t, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T', picks: { 3150: '3150', 10070: '10070' }, unticks: ['3150'] });
  assert.equal(row(map, 3150).decidedBy, 'UNTICKED');
  assert.equal(nodeCorrespondence(map).has('3150'), false);
  const loaded = loadNodeMap(nodeMapJsonText(map), S, T, { createdAt: 'T' });
  assert.deepEqual(loaded.changed, []);
  assert.equal(nodeMapJsonText(loaded.map), nodeMapJsonText(map));
  const cleared = mapCiiPair(S, T, {}, { createdAt: 'T', picks: { 10070: '10070' } });
  assert.equal(row(cleared, 3150).status, STATUS.PICK);
});
