// CIIFR Compare & Transfer M2: compare report tests (concept note §12.2 "M2 Report") and the G1 parser fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import {
  buildCompareReport, reportCsvText, reportJsonText, elementRecordLines, COMPARE_REPORT_SCHEMA, CSV_COLUMNS, OUTCOME,
} from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { parse } from '../parser/caesar-parser.js';
import { validateElements } from '../parser/validator.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const FIXTURES = {
  'EF-05': 'fixtures/uxml-v2-transfer/EF05-on/step10.cii',
  BM2: 'fixtures/uxml-v2-transfer/BM2-on/step10.cii',
  'RMS-BLOW-1': 'fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii',
  'S1 (v14)': 'Benchmark/S1.CII',
  // Nodes with 2-3 restraint records that the engine cannot pair one to one (review round 1, B2).
  'SOURCE 3': 'Benchmark/CIICompare/SOURCE 3.CII',
  'TARGET 3-1': 'Benchmark/CIICompare/TARGET 3-1.CII',
};
const EF05 = text(FIXTURES['EF-05']);
const DEMO = JSON.parse(readFileSync(new URL('tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/demo-pair.json', root), 'utf8'));
const sha = (t) => createHash('sha256').update(t, 'latin1').digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const doc = (t, side) => readCiiForMap({ text: t, sha256: sha(t), side, name: side.toLowerCase() + '.cii' });

async function report(sourceText, targetText, { mapOptions = {}, withDocs = true } = {}) {
  const S = doc(sourceText, 'SOURCE'), T = doc(targetText, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T', ...mapOptions });
  const rep = await buildCompareReport({ map, source: { bytes: bytes(sourceText), name: 'source.cii', ...(withDocs ? { doc: S } : {}) },
    target: { bytes: bytes(targetText), name: 'target.cii', ...(withDocs ? { doc: T } : {}) } }, { createdAt: 'T' });
  return { map, rep };
}
const listed = (rep, family) => rep.rows.filter((r) => !family || r.family === family);

// ---- G1: the shared parser reads the first element record ----
test('G1: the parser reads all 616 EF-05 element records, the first one included', () => {
  const parsed = parse(EF05, 'step10.accdb');
  assert.equal(parsed.meta.numElements, 616);
  assert.equal(parsed.elements.length, 616);
  const first = parsed.elements[0];
  assert.deepEqual([first.from, first.to, first.T1, first.P1, first.od, first.odNotStored], [10, 30, 120, 700, 0, true]);
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.log.some((l) => /Element 10→30: OD stored as 0/.test(l.msg)), 'OD 0 is listed as a warning');
  assert.ok(!parsed.log.some((l) => /legacy element-start fallback/.test(l.msg)), 'the fixed 15-row layout is used');
});
test('G1: an OD of 0 without the neutral-CII flag (XML path) is still an error', () => {
  const element = { index: 0, from: 10, to: 20, od: 0, wall: 0, length: 100, T1: 0, P1: 0 };
  const v = validateElements([element], {});
  assert.equal(v.errors.length, 1);
  assert.match(v.errors[0].msg, /OD = 0 \(must be > 0\)/);
  const flagged = validateElements([{ ...element, odNotStored: true }], {});
  assert.equal(flagged.errors.length, 0);
  assert.match(flagged.warnings.map((w) => w.msg).join('\n'), /OD stored as 0/);
});
test('G1: other models read the same element count as their CONTROL record', () => {
  for (const path of [FIXTURES.BM2, FIXTURES['RMS-BLOW-1'], FIXTURES['S1 (v14)'], 'Benchmark/T.CII']) {
    const parsed = parse(text(path), 'x.cii');
    assert.equal(parsed.elements.length, parsed.meta.numElements, path);
  }
});

// ---- The demo pair: exactly the rows of the edits manifest ----
test('demo pair: each edit gives its rows, nothing else (first element T1 included)', async () => {
  const { text: target, manifest } = makeSyntheticPair(EF05, DEMO.edits);
  const { rep } = await report(EF05, target);
  assert.equal(rep.schema, COMPARE_REPORT_SCHEMA);
  const fieldName = { '1:3': 'T1', '3:0': 'P1' };
  const expected = [];
  for (const e of manifest) {
    if (e.kind === 'ELEMENT_FIELD') expected.push(['Process', fieldName[e.row + ':' + e.field], e.from + '->' + e.to, String(e.before), String(e.after)]);
    if (e.kind === 'SECTION_FIELD' && e.section === 'RESTRANT') expected.push(['Restraints', 'Restraint stiffness values', 'node 50', String(e.before), String(e.after)]);
    if (e.kind === 'SECTION_FIELD' && e.section === 'RIGID') expected.push(['Rigids', 'Rigid weight', '30->39 rigid', String(e.before), String(e.after)]);
  }
  const nonGeometry = rep.rows.filter((r) => r.family !== 'Geometry')
    .map((r) => [r.family, r.property, r.sourceKey, r.sourceValue, r.targetValue]);
  assert.deepEqual(nonGeometry.sort(), expected.sort());
  assert.ok(nonGeometry.some((r) => r[2] === '10->30'), 'G1: T1 on the first element record is reported');
  assert.ok(rep.rows.every((r) => r.outcome === OUTCOME.CHANGED && r.targetKey === r.sourceKey));
  // A moved node gives GEOMETRY rows only: its position and the elements touching it.
  const moves = manifest.filter((e) => e.kind === 'NODE_MOVE');
  const geometry = listed(rep, 'Geometry');
  for (const g of geometry) {
    const ids = g.sourceKey.replace('node ', '').split('->');
    assert.ok(moves.some((m) => ids.includes(m.node)), 'geometry row ' + g.property + ' ' + g.sourceKey + ' touches a moved node');
  }
  for (const m of moves) {
    const position = geometry.find((g) => g.property === 'Node position (map frame)' && g.sourceKey === 'node ' + m.node);
    assert.equal(Number(position.delta), Math.hypot(...m.by));
    assert.equal(geometry.filter((g) => g.property === 'Element vector' && g.sourceKey.split('->').includes(m.node)).length, m.elementsTouched);
  }
  assert.equal(rep.counts.Geometry.changed, 9);
  assert.equal(rep.rows.length, expected.length + 9);
  assert.equal(listed(rep, 'Not compared').length, 0);
  assert.equal(rep.counts.Process.compared, 616 * 23, 'every process field of every mapped element is compared');
});

test('the worker path (bytes only, no parsed doc) gives the same report', async () => {
  const { text: target } = makeSyntheticPair(EF05, DEMO.edits);
  const a = await report(EF05, target);
  const b = await report(EF05, target, { withDocs: false });
  assert.equal(reportJsonText(b.rep), reportJsonText(a.rep));
});

// ---- Self-pairs: nothing differs, nothing is left uncompared ----
for (const [name, path] of Object.entries(FIXTURES)) {
  test('self-pair ' + name + ': 0 differences, 0 not compared', async () => {
    const t = text(path);
    const { rep } = await report(t, t);
    assert.deepEqual(rep.rows, []);
    for (const [family, c] of Object.entries(rep.counts)) {
      assert.equal(c.changed + c.onlyInSource + c.onlyInTarget + c.held + c.notMapped, 0, family);
    }
    assert.ok(rep.counts.Process.compared > 0 && rep.counts.Geometry.compared > 0);
  });
}

// ---- Pointer numbers are local: never compared ----
function swapIntegerToken(row, index, value) {
  let i = -1;
  return row.replace(/\s*-?\d+/g, (token) => { i += 1; return i === index ? String(value).padStart(token.length) : token; });
}
function swapRigidPointers(cii, a, b) {
  const lines = cii.split('\n');
  const start = lines.findIndex((l) => /^#\$ ELEMENTS/.test(l));
  const rigidAt = lines.findIndex((l) => /^#\$ RIGID/.test(l));
  const blockRow = (element, row) => start + 1 + (element - 1) * 15 + row;
  const pointerOf = (element) => Number(lines[blockRow(element, 12)].trim().split(/\s+/)[1]);
  const pa = pointerOf(a), pb = pointerOf(b);
  lines[blockRow(a, 12)] = swapIntegerToken(lines[blockRow(a, 12)], 1, pb);
  lines[blockRow(b, 12)] = swapIntegerToken(lines[blockRow(b, 12)], 1, pa);
  [lines[rigidAt + pa], lines[rigidAt + pb]] = [lines[rigidAt + pb], lines[rigidAt + pa]];
  return { text: lines.join('\n'), pa, pb };
}
test('pointer numbers are never compared: the same rigid under another pointer is "same"', async () => {
  // Element 2 (30->39) holds rigid pointer 1; give that rigid a weight in both files, then renumber the pointers in TARGET.
  const { text: source } = makeSyntheticPair(EF05, [{ kind: 'SECTION_FIELD', section: 'RIGID', row: 0, field: 0, value: 250 }]);
  const rigidElements = [];
  const lines = source.split('\n'); const start = lines.findIndex((l) => /^#\$ ELEMENTS/.test(l));
  for (let e = 1; e <= 616 && rigidElements.length < 2; e += 1) {
    if (Number(lines[start + 1 + (e - 1) * 15 + 12].trim().split(/\s+/)[1]) > 0) rigidElements.push(e);
  }
  const { text: target, pa, pb } = swapRigidPointers(source, ...rigidElements);
  assert.notEqual(pa, pb);
  assert.notEqual(sha(target), sha(source));
  const { rep } = await report(source, target);
  assert.deepEqual(rep.rows, [], 'no row: pointer numbers differ, content does not');
  assert.equal(rep.counts.Rigids.compared, 422, '211 rigid weights + 211 rigid presences');
});

// ---- Owners without a pair ----
// An end element whose loose node has no COORDS row (as in the map tests). Every EF-05 end element carries a rigid and a
// restraint pointer; the generator leaves those records in place (orphans that no element points to).
function endElement(cii) {
  const g = doc(cii, 'SOURCE').graph, seeded = new Set(g.coordinateFrames.flatMap((f) => f.witnesses));
  return g.edges.find((e) => Number(e.to) < 5000 && g.nodeIndex.get(e.to).degree === 1 && !seeded.has(e.to)).index + 1;
}
test('deleted end element: its far node is "only in SOURCE" and the element is "not compared"; nothing else', async () => {
  const { text: target } = makeSyntheticPair(EF05, [{ kind: 'DELETE_END_ELEMENT', element: endElement(EF05) }]);
  const { rep, map } = await report(EF05, target);
  const nc = listed(rep, 'Not compared');
  assert.equal(nc.length, 2);
  assert.equal(nc.filter((r) => r.property === 'Node' && r.outcome === OUTCOME.ONLY_SOURCE).length, 1);
  assert.equal(nc.filter((r) => r.property === 'Element' && r.outcome === OUTCOME.NOT_MAPPED).length, 1);
  assert.equal(rep.rows.length, 2, 'no differences on the other elements');
  assert.equal(map.counts.onlyInSource, 1);
});
test('an unticked pair is not compared: its node and elements are listed under "Not compared"', async () => {
  const { text: target } = makeSyntheticPair(EF05, DEMO.edits);
  const { rep } = await report(EF05, target, { mapOptions: { unticks: ['50'] } });
  const node = rep.rows.find((r) => r.family === 'Not compared' && r.sourceKey === 'node 50');
  assert.ok(node && node.mapStatus.includes('unticked'));
  assert.ok(!rep.rows.some((r) => r.family === 'Restraints' && r.sourceKey === 'node 50'), 'the node 50 stiffness change is not reported');
  assert.ok(!rep.rows.some((r) => r.family === 'Process' && r.sourceKey === '50->70'), 'P1 on 50->70 is not reported');
  assert.ok(rep.rows.some((r) => r.family === 'Not compared' && r.property === 'Element' && r.sourceKey === '50->70'));
});
test('restraint records that cannot be paired are held (different record count on node 50)', async () => {
  // TARGET gets a second record (type 15, +Z) in slot 2 of node 50's block.
  const { text: target } = makeSyntheticPair(EF05, [
    { kind: 'SECTION_FIELD', section: 'RESTRANT', row: 4, field: 0, value: 50 },
    { kind: 'SECTION_FIELD', section: 'RESTRANT', row: 4, field: 1, value: 15 },
    { kind: 'SECTION_FIELD', section: 'RESTRANT', row: 5, field: 2, value: 1 },
  ]);
  const { rep } = await report(EF05, target);
  // Data properties only: the engine's writer-plan row ("Qualified restraint slot mutation") is never listed.
  assert.deepEqual(rep.rows.map((r) => r.property),
    ['Restraint code set', 'Restraint direction-cosine set', 'Restraint friction values', 'Restraint record pairing']);
  assert.ok(rep.rows.every((r) => r.family === 'Restraints' && r.sourceKey === 'node 50' && r.outcome === OUTCOME.HELD),
    'every node 50 restraint row is held, nothing else is listed');
  const why = rep.rows.find((r) => r.property === 'Restraint record pairing');
  assert.match(why.sourceWitness, /RESTRAINT_RECORD_CARDINALITY_CHANGE \(1 → 2\)/);
  assert.equal(rep.counts.Restraints.held, rep.rows.length);
  assert.equal(rep.counts.Restraints.changed, 0);
});

// ---- Review round 1 of PR 332 ----
const row = (r) => [r.family, r.property, r.sourceKey, r.outcome, r.sourceValue, r.targetValue];
test('one edit per family gives exactly its row (OD, wall, first-element OD, SIF, restraint type, CNode)', async () => {
  const cases = [
    [{ kind: 'ELEMENT_FIELD', element: 3, row: 0, field: 5, value: 273.1 }, [['Pipe size and wall', 'OD', '39->40', 'changed', '219.1', '273.1']]],
    [{ kind: 'ELEMENT_FIELD', element: 3, row: 1, field: 0, value: 12.7 }, [['Pipe size and wall', 'Wall thickness', '39->40', 'changed', '0.01', '12.7']]],
    [{ kind: 'ELEMENT_FIELD', element: 1, row: 0, field: 5, value: 100 }, [['Pipe size and wall', 'OD', '10->30', 'changed', '0', '100']]],
    [{ kind: 'SECTION_FIELD', section: 'SIF&TEES', row: 0, field: 1, value: 3 }, [['SIF & tees', 'SIF/Tee normalized raw payload', '39->40', 'changed'],
      ['SIF & tees', 'SIF/Tee raw code (field 2)', '39->40', 'changed', '0', '3']]],
    [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 0, field: 1, value: 15 }, [['Restraints', 'Restraint code set', 'node 50', 'changed', '14', '15']]],
    // B1: CNode is not in the engine's numeric record set; it must still be reported.
    [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 0, field: 5, value: 30 }, [['Restraints', 'Restraint CNode', 'node 50', 'changed', '0', '30']]],
  ];
  for (const [edit, expected] of cases) {
    const { text: target } = makeSyntheticPair(EF05, [edit]);
    const { rep } = await report(EF05, target);
    assert.deepEqual(rep.rows.map((r, i) => row(r).slice(0, expected[i]?.length ?? 6)), expected, JSON.stringify(edit));
  }
});
test('a node name edit gives one Node names row', async () => {
  const lines = EF05.split('\n'); const at = lines.findIndex((l) => /^#\$ NODENAME/.test(l));
  // Node 50's name is written twice (to-name of the element ending there, from-name of the next one): change both.
  for (let k = at + 1; k <= at + 2; k += 1) lines[k] = lines[k].replace('PS-14167/DATUM', 'PS-14167/DATUX');
  const { rep } = await report(EF05, lines.join('\n'));
  assert.equal(rep.rows.length, 1, JSON.stringify(rep.rows.map(row)));
  assert.equal(rep.rows[0].family, 'Node names');
  assert.match(rep.rows[0].targetValue, /PS-14167\/DATUX/);
});
test('equal record counts that cannot be paired: held only when something changed, with the blocker code', async () => {
  // SOURCE 3 node 5040 has 3 records (pointer 132); TARGET changes slot 3's type 14 -> 15.
  const S3 = text(FIXTURES['SOURCE 3']);
  const { text: target } = makeSyntheticPair(S3, [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 131 * 24 + 2 * 4, field: 1, value: 15 }]);
  const { rep } = await report(S3, target);
  assert.deepEqual(rep.rows.map((r) => [r.property, r.sourceKey, r.outcome]),
    [['Restraint code set', 'node 5040', 'held'], ['Restraint record pairing', 'node 5040', 'held']]);
  assert.equal(rep.rows[1].sourceWitness, 'RESTRAINT_RECORD_PAIRING_AMBIGUOUS');
  const self = await report(S3, S3);
  assert.equal(self.rep.counts.Restraints.compared, rep.counts.Restraints.compared, 'the reason row is not a compared property');
});
function setElementToken(cii, element, row, token, value) {
  const lines = cii.split('\n'); const start = lines.findIndex((l) => /^#\$ ELEMENTS/.test(l));
  const r = start + 1 + (element - 1) * 15 + row;
  lines[r] = swapIntegerToken(lines[r], token, value);
  return lines.join('\n');
}
test('a rigid removed in TARGET is "only in SOURCE" (S1)', async () => {
  const target = setElementToken(EF05, 2, 12, 1, 0);   // element 2 (30->39) loses its rigid pointer
  const { rep } = await report(EF05, target);
  assert.deepEqual(rep.rows.map(row), [['Rigids', 'Rigid presence', '30->39 rigid', OUTCOME.ONLY_SOURCE, 'rigid', 'no rigid']]);
  const back = await report(target, EF05);
  assert.deepEqual(back.rep.rows.map((r) => r.outcome), [OUTCOME.ONLY_TARGET]);
});
test('a family the engine could not compare is named, not shown as 0 differences (S2)', async () => {
  const t = text(FIXTURES['S1 (v14)']);
  const { rep } = await report(t, t);
  assert.match(rep.counts['SIF & tees'].notCompared || '', /^BLOCKED/);
  assert.ok(rep.limitations.some((l) => /^SIF & tees not compared for these files \(BLOCKED/.test(l)));
  const ef = await report(EF05, EF05);
  assert.ok(!Object.values(ef.rep.counts).some((c) => c.notCompared), 'EF-05 compares every M2 family');
});

// ---- Custody, outputs ----
test('a map made from other files is refused', async () => {
  const { text: target } = makeSyntheticPair(EF05, DEMO.edits);
  const S = doc(EF05, 'SOURCE'), T = doc(target, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  await assert.rejects(buildCompareReport({ map, source: { bytes: bytes(EF05), doc: S }, target: { bytes: bytes(EF05), doc: T } }),
    /CIIFR_REPORT_SHA_MISMATCH:TARGET/);
  await assert.rejects(buildCompareReport({ map: { schema: 'X' }, source: {}, target: {} }), /CIIFR_REPORT_MAP_REQUIRED/);
});
test('CSV has the note 6.4 columns, quotes commas, and the JSON is deterministic', async () => {
  const { text: target } = makeSyntheticPair(EF05, DEMO.edits);
  const { rep } = await report(EF05, target);
  const csv = reportCsvText(rep).split('\r\n');
  assert.equal(csv[0], '﻿' + CSV_COLUMNS.join(','), 'UTF-8 byte-order mark, then the header');
  assert.equal(csv.length, rep.rows.length + 2);
  assert.ok(csv.some((l) => l.includes('"(0, 0, 500)"')), 'a value with commas is quoted');
  const again = await report(EF05, target);
  assert.equal(reportJsonText(again.rep), reportJsonText(rep));
  assert.equal(JSON.parse(reportJsonText(rep)).limitations.length, rep.limitations.length);
  // Formula guard: text that starts like a formula is written as text; numbers stay numbers.
  const one = reportCsvText(rep, [{ property: '=HYPERLINK("x")', sourceValue: '-5', targetValue: '+1.5e3', sourceKey: '@a', targetKey: '-X' }]).split('\r\n')[1];
  assert.equal(one, ",\"'=HYPERLINK(\"\"x\"\")\",'@a,'-X,,,-5,+1.5e3,,,,", '12 columns: the M2b-1 partial column is last (empty here)');
});
test('elementRecordLines gives the 15 raw rows of an element record', () => {
  const lines = elementRecordLines(EF05, 1);
  assert.equal(lines.length, 15);
  assert.match(lines[0], /^\s+10\.0000\s+30\.0000/);
  assert.match(elementRecordLines(EF05, 2)[0], /^\s+30\.0000\s+39\.0000/);
});
