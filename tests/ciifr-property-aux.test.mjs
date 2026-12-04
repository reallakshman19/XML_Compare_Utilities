// CIIFR Compare & Transfer M2b-1: the exact BEND reader, the Bends family of the report, N4 (silent Worker) and N6 (partial).
// Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.4, §6.2 row 7, §6.2.1, §6.4, §14. Expected values come from the layout
// measurement (D:/t/m2b1-measure/BEND-LAYOUT.md, independent scripts) and from the synthetic edits, not from the reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { readAuxRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { compareAuxFamily } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-compare.js';
import { buildCompareReport, reportCsvText, CSV_COLUMNS, OUTCOME } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { mountCiifrReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const EF05 = text('fixtures/uxml-v2-transfer/EF05-on/step10.cii');
const RMS = text('fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii');
const sha = (t) => createHash('sha256').update(t, 'latin1').digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const doc = (t, side) => readCiiForMap({ text: t, sha256: sha(t), side, name: side.toLowerCase() + '.cii' });
async function report(sourceText, targetText) {
  const S = doc(sourceText, 'SOURCE'), T = doc(targetText, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  const rep = await buildCompareReport({ map, source: { bytes: bytes(sourceText), name: 's.cii', doc: S },
    target: { bytes: bytes(targetText), name: 't.cii', doc: T } }, { createdAt: 'T' });
  return { map, rep };
}
const bendRows = (rep) => rep.rows.filter((r) => r.family === 'Bends');
const row = (r) => [r.property, r.sourceKey, r.outcome, r.sourceValue, r.targetValue, r.delta];
// CONTROL row 2, field 1 = number of bend records (measured in all 6 files), read here by a plain split.
const controlBends = (t) => Number(t.split(/\r?\n/)[t.split(/\r?\n/).findIndex((l) => /^#\$ CONTROL/.test(l)) + 2].trim().split(/\s+/)[0]);

// ---- The reader (note §6.2.1) ----
test('reader: bend records per file equal CONTROL and the measured counts; pointer never shared or out of range', () => {
  const files = { 'fixtures/uxml-v2-transfer/EF05-on/step10.cii': 77, 'fixtures/uxml-v2-transfer/BM2-on/step10.cii': 65,
    'fixtures/ciifr-property-transfer/RMS-BLOW-1.step10.cii': 11, 'Benchmark/CIICompare/SOURCE 3.CII': 37,
    'Benchmark/CIICompare/TARGET 3-1.CII': 38, 'Benchmark/S1.CII': 14 };
  for (const [path, count] of Object.entries(files)) {
    const t = text(path), r = readAuxRecords(t, 'BEND');
    assert.equal(r.state, 'READ', path);
    assert.equal(r.recordCount, count, path);
    assert.equal(r.byElement.size, count, path + ': every record is reached by exactly one element');
    assert.equal(controlBends(t), count, path);
  }
});
test('reader: EF-05 element 14 (210->230) reaches record 1, CII lines 9625-9627, 14 numbers as stored', () => {
  const rec = readAuxRecords(EF05, 'BEND').byElement.get(14);
  assert.deepEqual([rec.from, rec.to, rec.pointer, rec.lines], ['210', '230', 1, [9625, 9627]]);
  assert.deepEqual(rec.values, [0, 0, -2.0202, 229, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(EF05.slice(...rec.byteRange), rec.rows.join('\n'));
});
test('reader: CAESAR-written files do not keep record order, so records are reached by pointer', () => {
  const r = readAuxRecords(text('Benchmark/CIICompare/SOURCE 3.CII'), 'BEND');
  const first = r.byElement.get(29);
  assert.deepEqual([first.from, first.to, first.pointer, first.values[0], first.values[3], first.values[9]], ['60920', '60930', 14, 152.4, 60929, 11.1252]);
  const pointers = [...r.byElement.values()].map((x) => x.pointer);
  assert.ok(pointers.some((p, i) => i > 0 && p < pointers[i - 1]), 'pointer order differs from element order');
});
test('reader fails closed: shared pointer, out of range, row count not a multiple of 3, unreadable row', () => {
  const cases = [
    [[{ kind: 'AUX_POINTER_SET', section: 'BEND', element: 15, pointer: 1 }], 'BEND_POINTER_SHARED'],
    [[{ kind: 'AUX_POINTER_SET', section: 'BEND', element: 15, pointer: 78 }], 'BEND_POINTER_OUT_OF_RANGE'],
  ];
  for (const [edits, code] of cases) {
    const r = readAuxRecords(makeSyntheticPair(EF05, edits).text, 'BEND');
    assert.deepEqual([r.state, r.code, r.byElement.size], ['BLOCKED', code, 0]);
  }
  const lines = EF05.split('\n'), at = lines.findIndex((l) => /^#\$ BEND/.test(l));
  const dropped = [...lines.slice(0, at + 1), ...lines.slice(at + 2)].join('\n');
  assert.equal(readAuxRecords(dropped, 'BEND').code, 'BEND_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_3');
  const garbled = lines.map((l, i) => (i === at + 2 ? l.replace('0.000000', '0.0000X0') : l)).join('\n');
  assert.equal(readAuxRecords(garbled, 'BEND').code, 'BEND_RECORD_UNREADABLE');
  const short = lines.map((l, i) => (i === at + 3 ? l.slice(0, 15) : l)).join('\n');   // row 3 of record 1 with 1 number, not 2
  assert.equal(readAuxRecords(short, 'BEND').code, 'BEND_RECORD_UNREADABLE');
});
test('the reader and the map must name the same element: a disagreement blocks the family', () => {
  const read = readAuxRecords(RMS, 'BEND');
  const map = { elements: [{ status: 'mapped', source: '390->421', target: '390->420', sourceElement: 25, targetElement: 25 }] };
  const out = compareAuxFamily('BEND', 'Bends', map, read, read, () => '');
  assert.deepEqual(out.items, []);
  assert.match(out.blocked.reason, /^CIIFR_AUX_ELEMENT_ORDER_MISMATCH SOURCE element 25$/);
});

// ---- The Bends family of the report (note §6.2 row 7) ----
test('self-pair EF-05: every bend compared (77 presences + 77 x 14 fields), 0 rows; the total adds them to the engine count', async () => {
  const { rep } = await report(EF05, EF05);
  assert.deepEqual(bendRows(rep), []);
  assert.deepEqual(rep.counts.Bends, { compared: 77 * 15, same: 77 * 15, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0 });
  assert.equal(rep.comparedPropertyCount, rep.engine.comparedPropertyCount + 77 * 15);
});
// RMS-BLOW-1 element 25 (390->420) points to record 1: [0, 1, -2.0202, 419, 0, ...] (BEND-LAYOUT.md).
const FIELDS = [[0, 0, 'Bend radius'], [0, 1, 'Bend type code'], [0, 2, 'Bend angle 1'], [0, 3, 'Bend node 1 (offset from TO)'],
  [0, 4, 'Bend angle 2'], [0, 5, 'Bend node 2 (offset from TO)'], [1, 0, 'Bend angle 3'], [1, 1, 'Bend node 3 (offset from TO)'],
  [1, 2, 'Bend miter points'], [1, 3, 'Bend fitting thickness'], [1, 4, 'Bend K-factor'], [1, 5, 'Bend row 2 field 6'],
  [2, 0, 'Bend row 3 field 1'], [2, 1, 'Bend row 3 field 2']];
test('one edit per bend field gives exactly its row with the right values', async () => {
  const before = [0, 1, -2.0202, 419, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const [i, [r, f, property]] of FIELDS.entries()) {
    const node = /node/.test(property), value = node ? 410 : 7.25;
    const { text: target } = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_FIELD', section: 'BEND', element: 25, row: r, field: f, value }]);
    const { rep } = await report(RMS, target);
    const b = before[i];
    const expected = node
      ? [property, '390->420', OUTCOME.CHANGED, b ? '419 (TO-1)' : '0', '410 (TO-10)', '']
      : [property, '390->420', OUTCOME.CHANGED, String(b), '7.25', String(Number((7.25 - b).toPrecision(12)))];
    assert.deepEqual(rep.rows.map(row), [expected], property);
    assert.match(rep.rows[0].sourceWitness, /^BEND record 1, CII lines \d+-\d+$/);
  }
});
test('a bend removed in TARGET is "only in SOURCE"; a bend added is "only in TARGET"', async () => {
  const removed = makeSyntheticPair(RMS, [{ kind: 'AUX_POINTER_SET', section: 'BEND', element: 25, pointer: 0 }]).text;
  assert.deepEqual((await report(RMS, removed)).rep.rows.map(row), [['Bend presence', '390->420', OUTCOME.ONLY_SOURCE, 'bend', 'no bend', '']]);
  const added = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_ADD', section: 'BEND', element: 1, rows: [[304.8, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0]] }]);
  const { rep } = await report(RMS, added.text);
  const key = added.manifest[0].from + '->' + added.manifest[0].to;
  assert.deepEqual(bendRows(rep).map(row), [['Bend presence', key, OUTCOME.ONLY_TARGET, 'no bend', 'bend', '']]);
});
test('pointer numbers are never compared: two bends under swapped pointers (records swapped too) give no row', async () => {
  const { text: target, manifest } = makeSyntheticPair(EF05, [{ kind: 'AUX_POINTER_SWAP', section: 'BEND', a: 14, b: 16 }]);
  assert.deepEqual(manifest[0].pointers, [1, 3]);
  assert.notEqual(sha(target), sha(EF05));
  const { rep } = await report(EF05, target);
  assert.deepEqual(rep.rows, []);
  assert.equal(rep.counts.Bends.compared, 77 * 15);
});
test('a broken BEND section makes the family "not compared (BLOCKED)", never 0 differences', async () => {
  const target = makeSyntheticPair(RMS, [{ kind: 'AUX_POINTER_SET', section: 'BEND', element: 37, pointer: 1 }]).text;
  const { rep } = await report(RMS, target);
  assert.match(rep.counts.Bends.notCompared || '', /^BLOCKED: TARGET BEND_POINTER_SHARED/);
  assert.ok(rep.limitations.some((l) => /^Bends not compared for these files \(BLOCKED: TARGET BEND_POINTER_SHARED/.test(l)));
  assert.deepEqual(bendRows(rep), []);
  assert.equal(rep.counts.Bends.compared, 0);
});
test('a bend on a reversed element is held, with the reason (the bend belongs to the TO end)', async () => {
  const { text: target } = makeSyntheticPair(RMS, [{ kind: 'REVERSE_ELEMENT', element: 25 }]);
  const { rep, map } = await report(RMS, target);
  assert.equal(map.elements.find((e) => e.source === '390->420').status, 'reversed');
  assert.deepEqual(bendRows(rep).map(row), [['Bend record (reversed element)', '390->420', OUTCOME.HELD, 'bend', 'bend', '']]);
  assert.match(bendRows(rep)[0].sourceWitness, /^AUX_RECORD_ON_REVERSED_ELEMENT/);
  assert.equal(rep.counts.Bends.held, 1);
});
test('a model renumbered with its bend nodes gives no bend row (node fields compare as an offset from TO)', async () => {
  const { text: target, manifest } = makeSyntheticPair(RMS, [{ kind: 'RENUMBER', from: 400, add: 10000, aux: true }]);
  assert.ok(manifest[0].auxFieldsChanged > 0);
  const { rep } = await report(RMS, target);
  assert.deepEqual(bendRows(rep), []);
  assert.equal(rep.counts.Bends.compared, 11 * 15);
});

// ---- N6: partial rows are flagged in the CSV (last column) ----
test('N6: a row the engine marks partial says "partial" in the 12th CSV column; the 11 M2 columns stay in place', async () => {
  const { text: target } = makeSyntheticPair(EF05, [{ kind: 'SECTION_FIELD', section: 'SIF&TEES', row: 0, field: 1, value: 3 }]);
  const { rep } = await report(EF05, target);
  assert.deepEqual(CSV_COLUMNS.slice(0, 11), ['family', 'property', 'sourceKey', 'targetKey', 'mapStatus', 'outcome',
    'sourceValue', 'targetValue', 'delta', 'sourceWitness', 'targetWitness']);
  assert.equal(CSV_COLUMNS[11], 'partial');
  assert.ok(rep.rows.some((r) => r.partial), 'the SIF rows are partial (raw code, meaning not mapped)');
  const lines = reportCsvText(rep).split('\r\n').slice(1, -1);
  rep.rows.forEach((r, i) => assert.equal(lines[i].endsWith(r.partial ? ',partial' : ','), true, r.property));
});

// ---- N4: a Worker that never answers does not leave the screen at "Comparing…" ----
function fakeScreen() {
  const el = (extra = {}) => ({ textContent: '', value: '', disabled: false, children: [], append(...c) { this.children.push(...c); },
    replaceChildren() { this.children = []; }, addEventListener() {}, ...extra });
  const nodes = { '[data-cr-status]': el(), '[data-cr-run]': el(), '[data-cr-rows]': el(), '[data-cr-counts]': el(), '[data-cr-shown]': el(),
    '[data-cr-details]': el(), '[data-cr-family]': el(), '[data-cr-outcome]': el({ value: 'differences' }), '[data-cr-find]': el() };
  const handlers = {};
  const area = { querySelector: (s) => nodes[s], querySelectorAll: () => [], addEventListener: (type, fn) => { handlers[type] = fn; } };
  return { panel: { querySelector: (s) => (s === '[data-cr]' ? area : null) }, nodes, handlers };
}
test('N4: a silent Worker job is given up after the silence time and the report runs on the page', { timeout: 30000 }, async () => {
  globalThis.document ||= { createElement: () => ({ append() {}, addEventListener() {}, textContent: '' }) };
  const S = doc(RMS, 'SOURCE'), T = doc(RMS, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  const pair = { map, source: { bytes: bytes(RMS), name: 's.cii', text: RMS }, target: { bytes: bytes(RMS), name: 't.cii', text: RMS } };
  const workers = [];
  const createWorker = () => { const w = { posted: 0, terminated: false, postMessage() { this.posted += 1; }, terminate() { this.terminated = true; } }; workers.push(w); return w; };
  const screen = fakeScreen();
  const view = mountCiifrReport(screen.panel, { pair: () => pair, onMapChange() {} }, { workerSilenceMs: 50, createWorker });
  await screen.handlers.click({ target: { closest: () => ({ dataset: { crRun: '' } }) } });
  assert.equal(workers[0].posted, 1, 'the job went to the Worker first');
  assert.equal(workers[0].terminated, true, 'the silent Worker is stopped');
  assert.match(screen.nodes['[data-cr-status]'].textContent, /^Report ready \(on the page \(the background worker stopped answering\), \d+ ms\)\. \d+ properties compared\./);
  assert.deepEqual(view.report().rows, []);
});
