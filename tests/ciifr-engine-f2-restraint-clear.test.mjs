// CIIFR engine fix F2 (concept note §13.15): the engine's restraint clear (clearPlan in cii-workspace-restraint-slot-transfer.js)
// took the block from the node's own element and the slot number from TARGET's record. When TARGET keeps the record in another
// element's block, that slot of the node's block can hold another node's restraint, and the CII Workspace screens (which call
// the same code without CIIFR's guard) would clear it. The engine now clears only where the record is, and refuses otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { augmentCiiEngineeringDeltasWithRestraintSlots } from '../tabs/cii-workspace/cii-workspace-restraint-slot-transfer.js';
import { CII_WORKSPACE_SCHEMAS } from '../tabs/cii-workspace/cii-workspace-contracts.js';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { buildCompareContext } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { operationVerdict, NOT_TRANSFERRED } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const EFS = 'fixtures/uxml-v2-transfer/EF05/source.cii';
// TARGET: EF-05 source with the record of pointer 2 slot 1 changed from node 90 to node 3240 (as in the M4a S2 test). Node
// 3240's own block is pointer 79, whose slot 1 holds node 3250.
const misplaced = () => makeSyntheticPair(text(EFS), [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 24, field: 0, value: 3240 }]).text;

async function enginePlans(sourceText, targetText) {
  const S = await intakeCiiWorkspaceDocument(bytes(sourceText), 's.cii', { side: 'SOURCE' });
  const T = await intakeCiiWorkspaceDocument(bytes(targetText), 't.cii', { side: 'TARGET' });
  const nodes = new Set([...Object.keys(S.auxiliaryEvidence.restraints.byNode), ...Object.keys(T.auxiliaryEvidence.restraints.byNode)]);
  for (const e of Object.values(S.auxiliaryEvidence.elements || {})) { nodes.add(String(e.from)); nodes.add(String(e.to)); }
  const correspondence = { nodeRows: [...nodes].map((n) => ({ correspondenceId: 'node:' + n, kind: 'NODE', sourceNodeId: n, targetNodeId: n, status: 'LOCKED' })) };
  const base = { schema: CII_WORKSPACE_SCHEMAS.engineeringDeltaSet, rows: [], changedRows: [], summary: {} };
  const out = augmentCiiEngineeringDeltasWithRestraintSlots(base, S, T, correspondence, S.physicalFile.text, T.physicalFile.text, {});
  return Object.fromEntries(out.rows.map((r) => [r.targetIdentity, r.sourceValue]));
}

test('the shared engine function (the CII Workspace screens\' path) refuses a clear whose record is in another element\'s block', async () => {
  const plans = await enginePlans(text(EFS), misplaced());
  assert.equal(plans['3240'].mode, 'CLEAR');
  assert.equal(plans['3240'].status, 'BLOCKED');                       // on main: QUALIFIED, clearing pointer 79 slot 1 (node 3250)
  assert.deepEqual([...plans['3240'].blockers], ['RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK']);
  assert.equal(plans['3240'].recordPointer, 2);                         // where the record is (the block of element 80-90)
  assert.equal(plans['3240'].recordSlot, 1);
  assert.equal(plans['3240'].pointer, undefined);                      // the wrong block is not named as a target (review N2)
  assert.equal(plans['3240'].proposedSlot, undefined);                // nothing to write
  assert.equal(plans['90'].status, 'QUALIFIED');                       // the add at node 90 is planned as before
  assert.equal(plans['90'].mode, 'CREATE');
});

test('a clear whose record is in the node\'s own block is planned as before, in that block and slot', async () => {
  // TARGET: EF-05 source; SOURCE: EF-05 source with node 3250's restraint (pointer 79 slot 1) taken out: TARGET's record is cleared.
  const s = makeSyntheticPair(text(EFS), [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 78 * 24, field: 0, value: 0 },
    { kind: 'SECTION_FIELD', section: 'RESTRANT', row: 78 * 24, field: 1, value: 0 }]).text;
  const plans = await enginePlans(s, text(EFS));
  assert.equal(plans['3250'].status, 'QUALIFIED', JSON.stringify(plans['3250']?.blockers));
  assert.equal(plans['3250'].mode, 'CLEAR');
  assert.equal(plans['3250'].pointer, 79);
  assert.equal(plans['3250'].slot, 1);
  assert.equal(Math.round(plans['3250'].beforeSlot.line1[0]), 3250);
});

test('the public pairs: every clear and add is planned as on main (26 clears, 6 adds, each clear in a slot that holds its node)', async () => {
  const PAIRS = [['EF05/source', 'EF05/supports-edits', 1, 0], ['EF05/supports-edits', 'EF05/source', 0, 1], ['EF05/source', 'EF05-on/step10', 0, 9],
    ['EF05-on/step10', 'EF05/source', 2, 0], ['BM2/source', 'BM2-on/step10', 1, 5], ['BM2-on/step10', 'BM2/source', 2, 2],
    ['EF05/source', 'EF05-on/shared-points', 0, 9], ['EF05/source', 'EF05/broken-pipe', 0, 0]];
  let creates = 0, clears = 0;
  for (const [s, t, wantCreate, wantClear] of PAIRS) {
    const st = text('fixtures/uxml-v2-transfer/' + s + '.cii'), tt = text('fixtures/uxml-v2-transfer/' + t + '.cii');
    const sb = bytes(st), tb = bytes(tt);
    const S = readCiiForMap({ text: st, name: 's.cii', sha256: sha(sb), side: 'SOURCE' }), T = readCiiForMap({ text: tt, name: 't.cii', sha256: sha(tb), side: 'TARGET' });
    const ctx = await buildCompareContext({ map: mapCiiPair(S, T, {}, { createdAt: 'T' }), source: { bytes: sb, name: 's.cii', doc: S }, target: { bytes: tb, name: 't.cii', doc: T } });
    const plans = (ctx.deltas?.rows || ctx.deltas || []).filter((d) => d.property === 'Qualified restraint slot mutation').map((d) => d.sourceValue);
    const ok = plans.filter((p) => p.status === 'QUALIFIED');
    const c = ok.filter((p) => p.mode === 'CREATE').length, k = ok.filter((p) => p.mode === 'CLEAR');
    assert.deepEqual([c, k.length], [wantCreate, wantClear], s + ' -> ' + t);
    for (const p of k) assert.equal(Math.round(Number(p.beforeSlot.line1[0])), Number(p.targetNode), s + ' -> ' + t + ' clear at ' + p.targetNode);
    assert.ok(!plans.some((p) => (p.blockers || []).includes('RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK')), 'no public clear is refused by F2');
    creates += c; clears += k.length;
  }
  assert.deepEqual([clears, creates], [26, 6]);
});

test('CIIFR keeps its own reason, in words, when the engine refuses such a clear', () => {
  const op = (blockers) => ({ status: 'BLOCKED', blockers, action: 'DELETE' });
  assert.equal(operationVerdict(op(['RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED', 'RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK']), 'DELETE'),
    NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK);
  assert.equal(operationVerdict(op(['RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK'])), NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK);
  // Other engine refusals keep the engine's own codes, as before.
  assert.equal(operationVerdict(op(['RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED', 'RESTRAINT_SLOT_CLEAR_TARGET_RECORD_AMBIGUOUS']), 'DELETE'),
    'RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED, RESTRAINT_SLOT_CLEAR_TARGET_RECORD_AMBIGUOUS');
});
