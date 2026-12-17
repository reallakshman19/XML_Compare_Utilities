// CIIFR engine fix F5 (transfer speed, concept note §12.5): three engine hot spots, the same results.
//  1 cii-workspace-transfer-plan.js: the review's id sets were rebuilt for every row; they are now made once per call of an
//    operation builder (reviewAuthorityFor, rowAuthorityFor).
//  2 cii-workspace-transfer-scope.js: uniqueOperations sorted with localeCompare(…, { numeric: true }) on every comparison; now
//    one key per operation and a cached Intl.Collator (as F4).
//  3 cii-workspace-method-c-candidates.js: `nearest` sorted every TARGET node for each SOURCE node; now one pass under the same
//    `rank`, keeping the first of equals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair, nodeMapJsonText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { runTransfer, TRANSFER_FAMILIES } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { findMethodCCandidates } from '../tabs/cii-workspace/cii-workspace-method-c-candidates.js';

const root = new URL('../', import.meta.url);
const PT = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/';
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const full = (b) => createHash('sha256').update(b).digest('hex');
const fx = (p) => readFileSync(new URL('fixtures/' + p, root), 'latin1');
const doc = (t, side) => readCiiForMap({ text: t, name: side + '.cii', sha256: full(Buffer.from(t, 'latin1')), side });
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// Recorded before F5 (main f294df2f with S1, whose map output is the same) with the code of these tests: sha256 (16).
const MAPS = [
  ['uxml-v2-transfer/EF05/source.cii', 'uxml-v2-transfer/EF05-on/step10.cii', 617, 'bf0759905893262d'],
  ['uxml-v2-transfer/EF05/supports-edits.cii', 'uxml-v2-transfer/EF05/source.cii', 617, '7f68ac5d4df32ee1'],
  ['uxml-v2-transfer/BM2/source.cii', 'uxml-v2-transfer/BM2-on/step10.cii', 425, 'b4125773cb4adca3'],
  ['ciifr-property-transfer/RMS-BLOW-1.step10.cii', 'ciifr-property-transfer/RMS-BLOW-1.step10.cii', 89, 'e7ec51c7fa4e4704'],
];
const METHOD_C = [
  [0, 7, 617, 'b9697cdd197b59ef'], [0, 100, 617, 'f75fba75518471e6'], [1, 7, 617, 'a3bbb59721dfd2aa'],
  [1, 100, 617, '6877967f0b83434f'], [2, 7, 407, '020b63dd766699ee'], [2, 100, 407, '313c2d95caf0bbec'],
];

for (const [s, t, n, want] of MAPS) {
  test(`same node map as before F5: ${s} -> ${t}`, () => {
    const map = mapCiiPair(doc(fx(s), 'SOURCE'), doc(fx(t), 'TARGET'), {}, { createdAt: 'T' });
    assert.equal(map.nodes.length, n);
    assert.equal(sha(nodeMapJsonText(map)), want);
  });
}

test('same method-c rows (alternatives and nearest) as before F5, on three public pairs and two tolerances', () => {
  for (const [i, tol, n, want] of METHOD_C) {
    const [s, t] = MAPS[i];
    const S = doc(fx(s), 'SOURCE').graph, T = doc(fx(t), 'TARGET').graph;
    const pose = { anchors: [{ source: S.components[0][0], target: T.components[0][0] }], sourceComponent: 0, targetComponent: 0,
      rotation: I3, translation: [0, 0, 0], status: 'VEC' };
    const rows = findMethodCCandidates(S, T, pose, { x: tol, y: tol, z: tol }).rows;
    assert.equal(rows.length, n);
    assert.ok(rows.every((r) => r.nearest), 'every row has a nearest node');
    assert.equal(sha(JSON.stringify(rows)), want, s + ' tol ' + tol);
  }
});

test('nearest: of equally near TARGET nodes, the rank order picks the lowest id (as the sort did)', () => {
  const S = { member: 'S', sha256: 's', nodes: [{ id: '1', xyz: [0, 0, 0], component: 0 }], components: [['1']], edges: [] };
  const T = { member: 'T', sha256: 't', components: [['20', '3', '7']], edges: [],
    nodes: [{ id: '20', xyz: [10, 0, 0], component: 0 }, { id: '3', xyz: [-10, 0, 0], component: 0 }, { id: '7', xyz: [0, 10, 0], component: 0 }] };
  for (const g of [S, T]) g.nodeIndex = new Map(g.nodes.map((x) => [x.id, x]));
  const pose = { anchors: [{ source: '1', target: '3' }], sourceComponent: 0, targetComponent: 0, rotation: I3, translation: [0, 0, 0], status: 'X' };
  const row = findMethodCCandidates(S, T, pose, { x: 1, y: 1, z: 1 }).rows[0];
  assert.deepEqual(row.nearest, { target: '3', residual: [-10, 0, 0], distance: 10 });
});

const TRANSFERS = [['EF-05 demo pair', '46949f9d134e4b19', '7fe6c2d2d3ea7e42'], ['BM2 source -> step10', '2179f39902265314', '08ce6cb05bb4d25b']];
test('same transfers as before F5 (rows, NEW file, proof, audit, new map): EF-05 demo pair and BM2 source -> step10', async () => {
  const EF05 = fx('uxml-v2-transfer/EF05-on/step10.cii');
  const DEMO = JSON.parse(readFileSync(new URL(PT + 'demo-pair.json', root), 'utf8'));
  const pairs = [[EF05, makeSyntheticPair(EF05, DEMO.edits).text], [fx('uxml-v2-transfer/BM2/source.cii'), fx('uxml-v2-transfer/BM2-on/step10.cii')]];
  for (const [i, [s, t]] of pairs.entries()) {
    const map = mapCiiPair(doc(s, 'SOURCE'), doc(t, 'TARGET'), {}, { createdAt: 'T' });
    const r = await runTransfer({ map, source: { bytes: bytes(s), name: 'S.cii' }, target: { bytes: bytes(t), name: 'T.cii' } },
      // The families as at F5: Equipment became a transfer family in note Rev 4.12; the audit lists the families picked, and
      // these pairs hold no equipment record, so the vectors recorded before F5 stay the reference.
      { families: TRANSFER_FAMILIES.filter((f) => f !== 'Equipment'), removeTargetOnly: true }, { createdAt: 'T' });
    assert.equal(r.written, true, TRANSFERS[i][0]);
    assert.equal(String(r.sha256).slice(0, 16), TRANSFERS[i][1], TRANSFERS[i][0]);
    assert.equal(sha(JSON.stringify({ rows: r.rows, sha256: r.sha256, proof: r.proof, audit: r.audit, map: r.newMapJson, blockers: r.blockers })),
      TRANSFERS[i][2], TRANSFERS[i][0]);
  }
});

test('the engine files hold the F5 code, and the served copies are the same files', () => {
  const read = (p) => readFileSync(new URL(p, root), 'utf8');
  for (const f of ['cii-workspace-transfer-plan.js', 'cii-workspace-transfer-scope.js', 'cii-workspace-method-c-candidates.js']) {
    assert.equal(read('docs/tabs/cii-workspace/' + f), read('tabs/cii-workspace/' + f), f);
  }
  const plan = read('tabs/cii-workspace/cii-workspace-transfer-plan.js');
  assert.doesNotMatch(plan, /function reviewAuthority\(|function rowAuthority\(/);
  assert.equal((plan.match(/const authorityOf = reviewAuthorityFor\(review\);/g) || []).length, 3);
  assert.match(plan, /const authorityOfRow = rowAuthorityFor\(review\);/);
  const scope = read('tabs/cii-workspace/cii-workspace-transfer-scope.js');
  assert.match(scope, /const OPERATION_ORDER = new Intl\.Collator\(undefined, \{ numeric: true \}\);/);
  assert.ok(scope.includes('  return [...rows.values()].sort((a, b) => OPERATION_ORDER.compare(key.get(a), key.get(b)));\n'));
  const mc = read('tabs/cii-workspace/cii-workspace-method-c-candidates.js');
  assert.ok(mc.includes('      if(nearest===null||rank(c,nearest)<0)nearest=c;}\n'));
  assert.doesNotMatch(mc, /\.sort\(rank\)\[0\]/);
});

test('reviewAuthorityFor and rowAuthorityFor answer as the per-row rules they replace, for every combination', async () => {
  const { _test } = await import('../tabs/cii-workspace/cii-workspace-transfer-plan.js');
  // The rules before F5, as they were (a Set made from the review on every call).
  const before = (review, id) => {
    if (new Set(review?.rejectedCorrespondenceIds || []).has(id)) return null;
    if (new Set(review?.lockedCorrespondenceIds || []).has(id)) return 'LOCKED';
    return new Set(review?.reviewedCorrespondenceIds || []).has(id) ? 'REVIEWED' : null;
  };
  const beforeRow = (row, review) => {
    if (!row) return null;
    if (new Set(review?.rejectedCorrespondenceIds || []).has(row.correspondenceId)) return null;
    if (row.status === 'LOCKED') return 'LOCKED';
    return before(review, row.correspondenceId);
  };
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const reviews = [undefined, null, {}, { reviewedCorrespondenceIds: ['a', 'b', 'c', 'd'], lockedCorrespondenceIds: ['a', 'b', 'e', 'f'],
    rejectedCorrespondenceIds: ['a', 'c', 'e', 'g'] }, { reviewedCorrespondenceIds: ['h'] }, { lockedCorrespondenceIds: ['h'] }];
  for (const review of reviews) {
    const authorityOf = _test.reviewAuthorityFor(review), authorityOfRow = _test.rowAuthorityFor(review);
    assert.equal(authorityOfRow(null), null); assert.equal(authorityOfRow(undefined), null);
    for (const id of ids) {
      assert.equal(authorityOf(id), before(review, id), JSON.stringify(review) + ' ' + id);
      for (const status of ['LOCKED', 'REVIEWED', 'CONFLICT', undefined]) {
        const row = { correspondenceId: id, status };
        assert.equal(authorityOfRow(row), beforeRow(row, review), JSON.stringify(review) + ' ' + id + ' ' + status);
      }
    }
  }
});
