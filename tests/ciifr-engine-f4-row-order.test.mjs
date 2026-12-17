// CIIFR engine fix F4 (transfer speed, concept note §12.5): five engine steps sorted their delta rows with a comparator that
// built two key strings and called localeCompare(…, undefined, { numeric: true }) on every comparison: about 30% of a compare
// and of a transfer. Each now builds one key per row and compares with a cached Intl.Collator(undefined, { numeric: true }) (one per file),
// which is what localeCompare with those arguments uses; the sort is stable, so the order (and every byte after it) is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';

const root = new URL('../', import.meta.url);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const FILES = ['cii-workspace-writer1b-deltas.js', 'cii-workspace-engineering-delta.js', 'cii-workspace-writer1c-sif-deltas.js',
  'cii-workspace-restraint-slot-transfer.js', 'cii-workspace-restraint-transfer.js'];
const oldOrder = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const ROW_ORDER = new Intl.Collator(undefined, { numeric: true });
const keyOf = (r) => `${r.sourceIdentity}|${r.category}|${r.property}`;

// Recorded before F4 on main 4d64ff5d (the engine and fixtures are the same at 6e252815, F4's base; only the note differs), with
// compare() below: sha256 (16) of the delta row order, of the whole delta set and of the whole report (createdAt fixed).
const PAIRS = [
  ['uxml-v2-transfer/EF05/source.cii', 'uxml-v2-transfer/EF05-on/step10.cii', 20136, 'a7e43213ba763fe9', '96e9bb381c3e85e7', 'ef1c759f3235735f'],
  ['uxml-v2-transfer/EF05/supports-edits.cii', 'uxml-v2-transfer/EF05/source.cii', 20056, '1443f3f816b5a313', 'b01a9cc0228436da', 'aee66d2ddc0e29da'],
  ['uxml-v2-transfer/BM2/source.cii', 'uxml-v2-transfer/BM2-on/step10.cii', 13437, '82f79b5cf2b6d891', 'c3310874f72df601', '147118b417684625'],
  ['uxml-v2-transfer/BM2-on/step10.cii', 'uxml-v2-transfer/BM2/source.cii', 13437, '82f79b5cf2b6d891', '473a5a27456f367d', 'a8a8dd6259660218'],
];

async function compare(s, t) {
  const sb = new Uint8Array(readFileSync(new URL('fixtures/' + s, root))), tb = new Uint8Array(readFileSync(new URL('fixtures/' + t, root)));
  const txt = (b) => Buffer.from(b).toString('latin1');
  const map = mapCiiPair(readCiiForMap({ text: txt(sb), name: 'S', sha256: sha(sb), side: 'SOURCE' }),
    readCiiForMap({ text: txt(tb), name: 'T', sha256: sha(tb), side: 'TARGET' }), {}, { createdAt: 'T' });
  const input = { map, source: { bytes: sb, name: 'S.cii' }, target: { bytes: tb, name: 'T.cii' } };
  const context = await buildCompareContext(input);
  return { context, report: await buildCompareReport(input, { context, createdAt: 'T' }) };
}

test('the cached collator orders as localeCompare with { numeric: true }, on awkward keys', () => {
  const keys = ['N10|PROCESS|T1', 'N9|PROCESS|T1', 'N100|PROCESS|T1', 'n10|PROCESS|T1', 'N10|process|T1', 'N10|PROCESS|t1', 'N010|PROCESS|T1',
    'E10-20|WALL|OD', 'E10-200|WALL|OD', 'E2-20|WALL|OD', 'E10.5|A|B', 'E10,5|A|B', 'É10|A|B', 'E 10|A|B', 'E-10|A|B', 'E_10|A|B', '|A|B', '',
    'R1:2|RESTRAINT|slot', 'R1:10|RESTRAINT|slot', 'S1|SIF|1E-04', 'S1|SIF|1e-04', 'NODE 1000000000000000000001|X|Y', 'NODE 999|X|Y'];
  for (const a of keys) for (const b of keys) assert.equal(Math.sign(ROW_ORDER.compare(a, b)), Math.sign(oldOrder(a, b)), a + ' / ' + b);
});

test('the engine files hold the F4 sort, and the served copies are the same files', () => {
  for (const f of FILES) {
    const a = readFileSync(new URL('tabs/cii-workspace/' + f, root), 'utf8');
    assert.equal(readFileSync(new URL('docs/tabs/cii-workspace/' + f, root), 'utf8'), a, f);
    assert.match(a, /const ROW_ORDER = new Intl\.Collator\(undefined, \{ numeric: true \}\);/, f);
    // A later step sorts the rows again, so an earlier step's key is not seen in the final rows: check it here.
    assert.ok(a.includes('  const rowKey = new Map(rows.map((row) => [row, `${row.sourceIdentity}|${row.category}|${row.property}`]));\n'
      + '  rows.sort((a, b) => ROW_ORDER.compare(rowKey.get(a), rowKey.get(b)));\n'), f);
    assert.doesNotMatch(a, /\.property\}`\.localeCompare\(/, f);
  }
});

for (const [s, t, n, order, deltas, report] of PAIRS) {
  test(`same delta order, delta set and report as main before F4: ${s} -> ${t}`, async () => {
    const r = await compare(s, t);
    const rows = r.context.deltas.rows, keys = rows.map(keyOf);
    assert.equal(rows.length, n);
    for (let i = 1; i < keys.length; i += 1) assert.ok(oldOrder(keys[i - 1], keys[i]) <= 0, 'row ' + i + ' out of order');
    assert.equal(sha(keys.join('\n')).slice(0, 16), order);
    assert.equal(sha(JSON.stringify(r.context.deltas)).slice(0, 16), deltas);
    assert.equal(sha(JSON.stringify(r.report)).slice(0, 16), report);
  });
}
