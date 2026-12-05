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
test('reader fails closed on custody the note measured (review B1, S2): unreferenced record, CONTROL count, blank pointer', () => {
  const code = (t) => readAuxRecords(t, 'BEND').code;
  // A record no element points to (pointer set to 0 without deleting the record) is BLOCKED, not "no bend".
  assert.equal(code(makeSyntheticPair(RMS, [{ kind: 'AUX_POINTER_SET', section: 'BEND', element: 25, pointer: 0 }]).text), 'BEND_RECORD_UNREFERENCED');
  // Every bend pointer 0 with the records still there (review B1 input): BLOCKED.
  let none = RMS;
  for (const e of readAuxRecords(RMS, 'BEND').elements.filter((x) => x.pointer)) none = makeSyntheticPair(none, [{ kind: 'AUX_POINTER_SET', section: 'BEND', element: e.number, pointer: 0 }]).text;
  assert.equal(code(none), 'BEND_RECORD_UNREFERENCED');
  // CONTROL bend count not equal to the record count.
  const lines = RMS.split('\n'), c = lines.findIndex((l) => /^#\$ CONTROL/.test(l)) + 2;
  const control = (n) => lines.map((l, i) => (i === c ? String(n).padStart(15, ' ') + l.slice(15) : l)).join('\n');
  assert.equal(controlBends(control(11)), 11);
  assert.equal(code(control(11)), null);
  assert.equal(code(control(12)), 'BEND_CONTROL_COUNT_MISMATCH');
  assert.equal(code(lines.map((l, i) => (i === c ? ' '.repeat(15) + l.slice(15) : l)).join('\n')), 'BEND_CONTROL_COUNT_UNREADABLE');
  // Row count not a multiple of 3 is BLOCKED even when no element points into the section.
  const b = none.split('\n'), at = b.findIndex((l) => /^#\$ BEND/.test(l));
  assert.equal(code([...b.slice(0, at + 1), ...b.slice(at + 2)].join('\n')), 'BEND_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_3');
  // A blank bend pointer field is unreadable, not 0 (review S2); so is a pointer row that is not 6 numbers.
  const el25 = readAuxRecords(RMS, 'BEND').elements[24];
  assert.equal(el25.pointer > 0, true);
  const e = RMS.split('\n'), first = e.findIndex((l) => /^#\$ ELEMENTS/.test(l)) + 1, ptrRow = first + 24 * 15 + 12;
  assert.equal(code(e.map((l, i) => (i === ptrRow ? ' '.repeat(15) + l.slice(15) : l)).join('\n')), 'BEND_POINTER_UNREADABLE');
  assert.equal(code(e.map((l, i) => (i === ptrRow ? l.slice(0, 2 + 13 * 3) : l)).join('\n')), 'BEND_POINTER_UNREADABLE');
  // ELEMENTS custody: a row missing, an unreadable FROM/TO.
  assert.equal(code([...e.slice(0, first + 3), ...e.slice(first + 4)].join('\n')), 'AUX_ELEMENT_BLOCK_ROW_COUNT_NOT_MULTIPLE_OF_15');
  assert.equal(code(e.map((l, i) => (i === first ? l.replace(/\d/, 'X') : l)).join('\n')), 'AUX_ELEMENT_HEADER_UNREADABLE');
});
test('review B1 input: both sides with every bend pointer 0 and a TARGET radius change give BLOCKED, never 0 rows', async () => {
  let none = RMS;
  for (const e of readAuxRecords(RMS, 'BEND').elements.filter((x) => x.pointer)) none = makeSyntheticPair(none, [{ kind: 'AUX_POINTER_SET', section: 'BEND', element: e.number, pointer: 0 }]).text;
  const b = none.split('\n'), at = b.findIndex((l) => /^#\$ BEND/.test(l));
  const target = b.map((l, i) => (i === at + 1 ? '  ' + '304.800'.padStart(13, ' ') + l.slice(15) : l)).join('\n');
  const { rep } = await report(none, target);
  assert.match(rep.counts.Bends.notCompared || '', /^BLOCKED: SOURCE BEND_RECORD_UNREFERENCED/);
  assert.deepEqual(bendRows(rep), []);
  assert.equal(rep.counts.Bends.compared, 0);
});
test('a SOURCE side that cannot be read names SOURCE', async () => {
  const source = makeSyntheticPair(RMS, [{ kind: 'AUX_POINTER_SET', section: 'BEND', element: 37, pointer: 1 }]).text;
  const { rep } = await report(source, RMS);
  assert.match(rep.counts.Bends.notCompared || '', /^BLOCKED: SOURCE BEND_POINTER_SHARED/);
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
  // M2b-2: EF-05 also has 3 reducers (v11: presence + 5 fields each); no flanges, no allowables.
  assert.equal(rep.comparedPropertyCount, rep.engine.comparedPropertyCount + 77 * 15 + 3 * 6);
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
  const removed = makeSyntheticPair(RMS, [{ kind: 'AUX_RECORD_DELETE', section: 'BEND', element: 25 }]).text;
  assert.deepEqual([readAuxRecords(removed, 'BEND').state, readAuxRecords(removed, 'BEND').recordCount], ['READ', 10]);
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
  assert.match(bendRows(rep)[0].sourceWitness, /^AUX_RECORD_ON_REVERSED_ELEMENT .*; BEND record \d+, CII lines \d+-\d+$/);
  assert.equal(rep.counts.Bends.held, 1);
  // A held bend is not a compared property (as in Restraints): 10 bends x 15 compared, all same, plus the presence of the
  // reversed one, which does not depend on the direction (M2b-2 review round 1).
  assert.deepEqual([rep.counts.Bends.compared, rep.counts.Bends.same], [10 * 15 + 1, 10 * 15 + 1]);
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
test('N4 after a map change (review S1): the old job is stopped, nothing runs on the page, the screen says the map is ready', { timeout: 30000 }, async () => {
  globalThis.document ||= { createElement: () => ({ append() {}, addEventListener() {}, textContent: '' }) };
  const S = doc(RMS, 'SOURCE'), T = doc(RMS, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  const pair = { map, source: { bytes: bytes(RMS), name: 's.cii', text: RMS }, target: { bytes: bytes(RMS), name: 't.cii', text: RMS } };
  const workers = [];
  const createWorker = () => { const w = { posted: 0, terminated: false, postMessage() { this.posted += 1; }, terminate() { this.terminated = true; } }; workers.push(w); return w; };
  const screen = fakeScreen();
  let onChange = null;
  mountCiifrReport(screen.panel, { pair: () => pair, onMapChange(fn) { onChange = fn; } }, { workerSilenceMs: 80, createWorker });
  const running = screen.handlers.click({ target: { closest: () => ({ dataset: { crRun: '' } }) } });
  await new Promise((r) => setTimeout(r, 10));
  const job = workers.find((w) => w.posted === 1);
  assert.ok(job, 'the job went to a Worker');
  onChange();                                   // the map changes while the Worker is silent
  assert.equal(job.terminated, true, 'the old job is stopped at once');
  await running;
  await new Promise((r) => setTimeout(r, 200)); // past the silence time: no page fallback starts
  assert.equal(screen.nodes['[data-cr-status]'].textContent, 'Map ready. Press Compare to build the report.');
});
test('N4: the progress message re-arms the watchdog and the final message clears it', { timeout: 30000 }, async () => {
  globalThis.document ||= { createElement: () => ({ append() {}, addEventListener() {}, textContent: '' }) };
  const S = doc(RMS, 'SOURCE'), T = doc(RMS, 'TARGET');
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  const pair = { map, source: { bytes: bytes(RMS), name: 's.cii', text: RMS }, target: { bytes: bytes(RMS), name: 't.cii', text: RMS } };
  const done = await buildCompareReport({ map, source: { bytes: bytes(RMS), name: 's.cii', doc: S }, target: { bytes: bytes(RMS), name: 't.cii', doc: T } }, { createdAt: 'T' });
  const workers = [];
  const createWorker = () => { const w = { terminated: false, postMessage(m) { this.id = m.id; }, terminate() { this.terminated = true; } }; workers.push(w); return w; };
  const screen = fakeScreen();
  mountCiifrReport(screen.panel, { pair: () => pair, onMapChange() {} }, { workerSilenceMs: 60, createWorker });
  const running = screen.handlers.click({ target: { closest: () => ({ dataset: { crRun: '' } }) } });
  await new Promise((r) => setTimeout(r, 5));
  const w = workers.find((x) => x.id);
  for (let i = 0; i < 4; i += 1) { await new Promise((r) => setTimeout(r, 40)); w.onmessage({ data: { id: w.id, progress: 'step ' + i } }); }
  assert.equal(w.terminated, false, '160 ms of work with progress every 40 ms is not "silent" at 60 ms');
  w.onmessage({ data: { id: w.id, report: done } });
  await running;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(w.terminated, false, 'the final message cleared the watchdog');
  assert.match(screen.nodes['[data-cr-status]'].textContent, /^Report ready \(in the background, \d+ ms\)\./);
});
test('the served copy of report-view.js is byte-equal to the root copy', () => {
  const rel = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-view.js';
  assert.equal(sha(text('docs/' + rel)), sha(text(rel)));
});
