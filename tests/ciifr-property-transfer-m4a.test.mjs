// CIIFR Compare & Transfer M4a: restraints added into a free slot of TARGET's existing restraint block, or (only when the user
// chooses to remove) restraints only TARGET has cleared, by the engine's Writer 1B slot rule, with the M3a proof (the restraint
// counts move by exactly the planned amount). Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 3.0, §7.1, §7.2 (M4a), §7.4, §7.5.
// Real public pairs only: EF-05 source / supports-edits / step 10 and BM2 source / step 10. The nodes and counts were measured
// by the M4 survey; the written restraints are checked against an engine read of the new file and SOURCE's own records, and
// every byte outside the audited spans against TARGET, outside the transfer code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planTransfer, writeTransfer, proveTransfer, operationVerdict, NOT_TRANSFERRED, RESTRAINT_SLOT_RULE,
  EXISTING_FIELD_AUTHORITY } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { transferTickable, restraintStructure, restraintGroup, transferRowKeys, RESTRAINT_PRESENCE } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { REASON_TEXT, reasonText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const FILES = {
  efs: 'fixtures/uxml-v2-transfer/EF05/source.cii', efe: 'fixtures/uxml-v2-transfer/EF05/supports-edits.cii',
  ef10: 'fixtures/uxml-v2-transfer/EF05-on/step10.cii', bms: 'fixtures/uxml-v2-transfer/BM2/source.cii',
  bm10: 'fixtures/uxml-v2-transfer/BM2-on/step10.cii',
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const R = ['Restraints'];
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);
const checkText = (proof, id) => proof.checks.find((c) => c.id === id)?.text || '';
const SLOT_PROPERTY = 'Qualified restraint slot mutation';

// One map, context and report per pair (the transfer of each test plans from them).
const cache = new Map();
function prepared(a, b, texts = null) {
  const name = a + '>' + b;
  if (!cache.has(name)) cache.set(name, (async () => {
    const [st, tt] = texts || [text(FILES[a]), text(FILES[b])];
    const sb = bytes(st), tb = bytes(tt);
    const S = readCiiForMap({ text: st, name: a + '.cii', sha256: sha(sb), side: 'SOURCE' });
    const T = readCiiForMap({ text: tt, name: b + '.cii', sha256: sha(tb), side: 'TARGET' });
    const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
    const input = { map, source: { bytes: sb, name: a + '.cii', doc: S }, target: { bytes: tb, name: b + '.cii', doc: T } };
    const context = await buildCompareContext(input);
    const report = await buildCompareReport(input, { context, createdAt: 'T' });
    return { sb, tb, map, context, report, keys: transferRowKeys(report) };
  })());
  return cache.get(name);
}
async function writeAndProve(p, planned) {
  const sb0 = p.sb.slice(), tb0 = p.tb.slice();
  const written = await writeTransfer(p.context, planned, p.tb, { source: 's.cii', target: 't.cii' });
  const proof = await proveTransfer({ context: p.context, report: p.report, planned, written, sourceBytes: sb0, targetBytes: tb0 });
  return { written, proof };
}
const rowsAt = (planned, node) => planned.rows.filter((r) => r.row.family === 'Restraints' && r.row.sourceKey === 'node ' + node);
const states = (rows) => [...new Set(rows.map((r) => r.state + (r.reason ? ' ' + r.reason : '')))];
// The engine's own read of a file: the restraint records at each node.
const restraintsOf = async (b, name) => (await intakeCiiWorkspaceDocument(b, name, { side: 'TARGET' })).auxiliaryEvidence.restraints.byNode;
const restraintValues = (r) => ({ typeCode: r.typeCode, stiffness: r.stiffness, gap: r.gap, friction: r.friction,
  connectingNode: r.connectingNode, cosines: [r.directionCosines?.x, r.directionCosines?.y, r.directionCosines?.z] });
// Every byte outside the audited spans equals TARGET, and the length is the same (Writer 1B never adds or removes bytes).
function assertOnlyAudited(written, tb) {
  assert.equal(written.bytes.length, tb.length);
  const spans = written.audit.changes.map((c) => [c.byteStart, c.byteEnd]);
  for (let i = 0; i < tb.length; i += 1) if (!spans.some(([x, y]) => i >= x && i < y)) assert.equal(written.bytes[i], tb[i], 'byte ' + i);
}

// ---- The ticks: presence rows of restraints are the add and remove ticks; a restraint is one group ----
test('restraint presence rows are the add/remove ticks; other presence rows are not; a node\'s rows are one group', () => {
  const row = (property, outcome, family = 'Restraints') => ({ family, property, outcome, sourceKey: 'node 90', targetKey: 'node 90' });
  assert.equal(transferTickable(row(RESTRAINT_PRESENCE, 'only in SOURCE')), true);
  assert.equal(transferTickable(row(RESTRAINT_PRESENCE, 'only in TARGET')), true);
  assert.equal(transferTickable(row(RESTRAINT_PRESENCE, 'held')), false);
  // M4d: rigid presence rows are ticks too (an add, or a removal with the box).
  assert.equal(transferTickable(row('Rigid presence', 'only in SOURCE', 'Rigids')), true);
  assert.equal(transferTickable(row('Hanger presence', 'only in SOURCE', 'Hangers')), false);
  assert.equal(transferTickable(row('Restraint code set', 'changed')), true);
  const report = { rows: [row(RESTRAINT_PRESENCE, 'only in SOURCE'), { ...row(RESTRAINT_PRESENCE, 'only in TARGET'), sourceKey: 'node 240', targetKey: 'node 240' },
    row('Restraint code set', 'changed'), row('Rigid presence', 'only in SOURCE', 'Rigids')] };
  assert.deepEqual([...restraintStructure(report)], [['node 90|node 90', 'CREATE'], ['node 240|node 240', 'DELETE']]);
  assert.equal(restraintGroup(report.rows[2]), 'node 90|node 90');
});

test('operation verdict: a slot operation is applied only for the action and mode of its own presence row', () => {
  const op = (o = {}) => ({ status: 'PREVIEW_READY', action: 'CREATE', property: SLOT_PROPERTY, policyAuthority: RESTRAINT_SLOT_RULE,
    proposed: { mode: 'CREATE' }, blockers: [], ...o });
  assert.equal(operationVerdict(op(), 'CREATE'), null);
  const clear = (held) => op({ action: 'DELETE', proposed: { mode: 'CLEAR', targetNode: '90', beforeSlot: { line1: [held, 14] } } });
  assert.equal(operationVerdict(clear(90), 'DELETE'), null);
  // (review round 1, S2) the slot the engine would clear holds another node: refused.
  assert.equal(operationVerdict(clear(3250), 'DELETE'), NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK);
  assert.equal(operationVerdict(op({ action: 'DELETE', proposed: { mode: 'CLEAR', targetNode: '90' } }), 'DELETE'),
    NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK);
  assert.equal(operationVerdict(op({ proposed: undefined, sourceEvidence: { value: { mode: 'CREATE' } } }), 'CREATE'), null);
  assert.equal(operationVerdict(op(), 'DELETE'), NOT_TRANSFERRED.STRUCTURAL_M4);                       // an add is never a removal
  assert.equal(operationVerdict(op({ proposed: { mode: 'CLEAR' } }), 'CREATE'), NOT_TRANSFERRED.STRUCTURAL_M4);   // mode must agree
  assert.equal(operationVerdict(op({ action: 'DELETE' }), 'CREATE'), NOT_TRANSFERRED.STRUCTURAL_M4);                // action must agree
  assert.equal(operationVerdict(op({ policyAuthority: 'CII_WRITER_2_RESTRAINT_BLOCK_CREATE' }), 'CREATE'), NOT_TRANSFERRED.STRUCTURAL_M4);
  assert.equal(operationVerdict(op({ property: 'Qualified restraint record pairing' }), 'CREATE'), NOT_TRANSFERRED.STRUCTURAL_M4);
  assert.equal(operationVerdict(op({ status: 'BLOCKED', blockers: ['RESTRAINT_TARGET_FREE_SLOT_REQUIRED'] }), 'CREATE'),
    'RESTRAINT_TARGET_FREE_SLOT_REQUIRED');
  // Without a presence row (M3a's call) a slot operation stays structure, and the rule is not an existing-field authority.
  assert.equal(operationVerdict(op()), NOT_TRANSFERRED.STRUCTURAL_M4);
  assert.equal(EXISTING_FIELD_AUTHORITY.test(RESTRAINT_SLOT_RULE), false);
});

// ---- EF-05 source -> supports-edits: node 90 only in SOURCE (free slot), node 240 only in TARGET (no single block) ----
test('EF-05: a restraint TARGET lacks is added into its free slot, whole, as SOURCE has it; proof all green', async () => {
  const p = await prepared('efs', 'efe');
  const { result } = { result: await runTransfer({ map: p.map, source: { bytes: p.sb, name: 's.cii' }, target: { bytes: p.tb, name: 't.cii' } },
    { families: R }, { createdAt: 'T' }) };
  assert.equal(result.written, true);
  assert.deepEqual(failed(result.proof), []);
  const at90 = result.rows.filter((r) => r.sourceKey === 'node 90');
  assert.deepEqual([...new Set(at90.map((r) => r.state))], ['WRITE']);
  assert.ok(at90.some((r) => r.property === RESTRAINT_PRESENCE) && at90.length === 6);
  assert.equal(new Set(at90.map((r) => r.operationId)).size, 1);           // one slot operation, its rows written whole
  assert.ok(at90.every((r) => r.slot === 'CREATE'));                       // the result rows carry the action (review round 1, N1)
  // Node 240 (only TARGET has it) is kept: the remove box is off.
  const at240 = result.rows.filter((r) => r.sourceKey === 'node 240');
  assert.deepEqual([...new Set(at240.map((r) => r.reason))], [NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN]);
  assert.equal(at240.length, 6);
  // The node 50 stiffness change is still the record pairing's COPY (M3a), not a slot operation.
  assert.deepEqual(result.rows.filter((r) => r.state === 'WRITE' && r.sourceKey === 'node 50').map((r) => r.property), ['Restraint stiffness values']);
  assert.deepEqual([result.audit.choices.removeTargetOnly, result.audit.choices.restraintsAdded, result.audit.choices.restraintsRemoved], [false, 1, 0]);
  assert.match(checkText(result.proof, 'reread'),
    /record counts as planned \(restraints: 1 added, 0 removed\): restraintNodeCount 193 -> 194, restraintRecordCount 193 -> 194/);
  assert.ok(result.audit.changes.every((c) => c.section === 'RESTRANT' && /^CII_WRITER_1/.test(c.rule)));
  assertOnlyAudited(result, p.tb);
  // The engine's own read of the new file: node 90 holds SOURCE's restraint; node 240 still holds TARGET's.
  const before = await restraintsOf(p.sb, 's.cii'), after = await restraintsOf(result.bytes, 'n.cii'), target = await restraintsOf(p.tb, 't.cii');
  assert.equal(target['90'], undefined);
  assert.deepEqual(after['90'].map(restraintValues), before['90'].map(restraintValues));
  assert.deepEqual(after['240'].map(restraintValues), target['240'].map(restraintValues));
});

test('EF-05: with "remove" ticked, a restraint only TARGET has that sits in no single block is refused with the engine\'s code', async () => {
  const p = await prepared('efs', 'efe');
  const planned = planTransfer(p.context, p.report, { families: R, removeTargetOnly: true });
  const at240 = rowsAt(planned, 240);
  assert.equal(at240.length, 6);
  assert.deepEqual(states(at240), ['NOT_TRANSFERRED RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED, RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED']);
  // (review round 1, N1) a refused removal reads as a removal; the same code on an add still names the new block.
  assert.match(reasonText(at240[0].reason, at240[0].slot), /not in one single block the engine can clear, so it is not removed/);
  assert.match(reasonText(at240[0].reason, 'CREATE'), /no single restraint block at this node to hold it/);
  assert.deepEqual(planned.structure, { added: 1, removed: 0 });
});

test('EF-05 the other way: "remove" clears the restraint only TARGET has; without it, it is kept and listed', async () => {
  const p = await prepared('efe', 'efs');
  const kept = planTransfer(p.context, p.report, { families: R });
  assert.deepEqual(states(rowsAt(kept, 90)), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN]);
  assert.deepEqual(kept.structure, { added: 0, removed: 0 });
  const planned = planTransfer(p.context, p.report, { families: R, removeTargetOnly: true });
  assert.deepEqual(states(rowsAt(planned, 90)), ['WRITE']);
  assert.deepEqual(states(rowsAt(planned, 240)).map((s) => s.split(' ')[0]), ['NOT_TRANSFERRED']);   // no single block in TARGET
  assert.deepEqual(planned.structure, { added: 0, removed: 1 });
  const { written, proof } = await writeAndProve(p, planned);
  assert.deepEqual(failed(proof), []);
  assert.match(checkText(proof, 'reread'), /\(restraints: 0 added, 1 removed\): restraintNodeCount 192 -> 191, restraintRecordCount 192 -> 191/);
  assertOnlyAudited(written, p.tb);
  const after = await restraintsOf(written.bytes, 'n.cii'), target = await restraintsOf(p.tb, 't.cii');
  assert.equal(target['90'].length, 1);
  assert.equal(after['90'], undefined);                                     // the slot is empty now
  assert.deepEqual(Object.keys(after).length, Object.keys(target).length - 1);
  assert.equal(written.audit.choices.removeTargetOnly, true);
});

test('a restraint is added whole: unticking any of its rows, or leaving its presence row off the tick list, holds all', async () => {
  const p = await prepared('efs', 'efe');
  const all = planTransfer(p.context, p.report, { families: R });
  const at90 = rowsAt(all, 90).map((r) => r.key);
  const value = rowsAt(all, 90).find((r) => r.row.property !== RESTRAINT_PRESENCE).key;
  const unticked = planTransfer(p.context, p.report, { families: R, untick: [value] });
  assert.deepEqual(states(rowsAt(unticked, 90)).sort(), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.RESTRAINT_GROUP_UNTICKED,
    'NOT_TRANSFERRED ' + NOT_TRANSFERRED.UNTICKED].sort());
  assert.deepEqual(unticked.structure, { added: 0, removed: 0 });
  const presence = rowsAt(all, 90).find((r) => r.row.property === RESTRAINT_PRESENCE).key;
  const tickList = all.rows.filter((r) => r.state === 'WRITE').map((r) => r.key).filter((k) => k !== presence);
  const listed = planTransfer(p.context, p.report, { families: R, tick: tickList });
  assert.ok(rowsAt(listed, 90).every((r) => r.state === 'NOT_TRANSFERRED'));
  assert.deepEqual(listed.structure, { added: 0, removed: 0 });
  assert.ok(listed.rows.some((r) => r.state === 'WRITE' && r.row.sourceKey === 'node 50'));   // the pairing COPY still goes
  assert.equal(at90.length, 6);
});

test('a value row takes the slot operation only with its restraint\'s presence row; a restraint one of whose rows cannot be planned is not added', async () => {
  const p = await prepared('efs', 'efe');
  // The report without node 90's presence row: its value rows are no longer an add; the only operation at node 90 is the
  // slot CREATE, which a value row takes only together with its presence row (M4 plan §4), so they are not written.
  const noPresence = { ...p.report, rows: p.report.rows.filter((r) => !(r.sourceKey === 'node 90' && r.property === RESTRAINT_PRESENCE)) };
  const a = planTransfer(p.context, noPresence, { families: R });
  assert.deepEqual(states(rowsAt(a, 90)), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.NO_TRANSFER_OPERATION]);
  assert.deepEqual(a.structure, { added: 0, removed: 0 });
  // One value row of the add without its engine delta: the restraint is not added at all, its other rows say why.
  const k = p.report.rows.findIndex((r) => r.sourceKey === 'node 90' && r.property === 'Restraint gap values');
  const broken = { ...p.report, rows: p.report.rows.map((r, i) => (i === k ? { ...r, deltaId: 'no-such-delta' } : r)) };
  const b = planTransfer(p.context, broken, { families: R });
  assert.deepEqual(states(rowsAt(b, 90)).sort(), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.NO_TRANSFER_OPERATION,
    'NOT_TRANSFERRED ' + NOT_TRANSFERRED.RESTRAINT_GROUP_UNTICKED].sort());
  assert.deepEqual(b.structure, { added: 0, removed: 0 });
});

// ---- BM2: adds, removals, held nodes, refusals in one transfer ----
test('BM2: one restraint added and five removed in one transfer; held nodes stay held; proof all green', async () => {
  const p = await prepared('bms', 'bm10');
  const planned = planTransfer(p.context, p.report, { families: R, removeTargetOnly: true });
  assert.deepEqual(planned.structure, { added: 1, removed: 5 });
  const restraint = planned.rows.filter((r) => r.row.family === 'Restraints' && r.state !== 'SAME');
  assert.equal(restraint.filter((r) => r.reason === NOT_TRANSFERRED.HELD_PAIRING).length, 60);
  // (M4 plan §4) A written restraint row is a slot operation exactly when its node's presence differs; else the pairing's.
  const structure = restraintStructure(p.report), ops = new Map(planned.plan.operations.map((o) => [o.operationId, o]));
  for (const r of restraint.filter((x) => x.state === 'WRITE')) {
    assert.equal(ops.get(r.operationId).property === SLOT_PROPERTY, structure.has(restraintGroup(r.row)), r.key);
  }
  const { written, proof } = await writeAndProve(p, planned);
  assert.deepEqual(failed(proof), []);
  assert.match(checkText(proof, 'reread'), /\(restraints: 1 added, 5 removed\): restraintNodeCount 58 -> 54, restraintRecordCount 58 -> 54/);
  assertOnlyAudited(written, p.tb);
  const after = await restraintsOf(written.bytes, 'n.cii'), source = await restraintsOf(p.sb, 's.cii');
  for (const [group, action] of structure) {
    const node = group.split('|')[0].replace('node ', '');
    const rows = planned.rows.filter((r) => restraintGroup(r.row) === group);
    if (!rows.every((r) => r.state === 'WRITE')) continue;
    if (action === 'CREATE') assert.deepEqual(after[node].map(restraintValues), source[node].map(restraintValues), 'node ' + node);
    else assert.equal(after[node], undefined, 'node ' + node);
  }
});

test('BM2 the other way: two added and two removed leave the counts as before; the proof says so', async () => {
  const p = await prepared('bm10', 'bms');
  const planned = planTransfer(p.context, p.report, { families: R, removeTargetOnly: true });
  assert.deepEqual(planned.structure, { added: 2, removed: 2 });
  const { written, proof } = await writeAndProve(p, planned);
  assert.deepEqual(failed(proof), []);
  assert.match(checkText(proof, 'reread'), /record counts as before \(restraints: 2 added, 2 removed\)/);
  assert.deepEqual([written.audit.choices.restraintsAdded, written.audit.choices.restraintsRemoved], [2, 2]);
});

test('EF-05 step 10: nine restraints only TARGET has are cleared; two only SOURCE has are added; the rest need a new block', async () => {
  const out = await prepared('efs', 'ef10');
  const off = planTransfer(out.context, out.report, { families: R });
  assert.equal(off.writable, false);
  assert.ok(off.rows.filter((r) => r.row.family === 'Restraints' && r.state !== 'SAME').every((r) => r.reason === NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN));
  const on = planTransfer(out.context, out.report, { families: R, removeTargetOnly: true });
  assert.deepEqual(on.structure, { added: 0, removed: 9 });
  assert.equal(on.rows.filter((r) => /RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED/.test(r.reason || '')).length, 12);
  const back = await prepared('ef10', 'efs');
  const add = planTransfer(back.context, back.report, { families: R });
  assert.deepEqual(add.structure, { added: 2, removed: 0 });
  assert.equal(add.rows.filter((r) => /RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED/.test(r.reason || '')).length, 54);
});

// ---- The proof's new rules, broken on purpose ----
test('proof: the restraint counts must move by exactly the planned amount; a removed restraint may leave only its own rows', async () => {
  const add = await prepared('efs', 'efe');
  const planned = planTransfer(add.context, add.report, { families: R });
  const { written } = await writeAndProve(add, planned);
  const prove = (pl, p = add, w = written) => proveTransfer({ context: p.context, report: p.report, planned: pl, written: w, sourceBytes: p.sb.slice(), targetBytes: p.tb.slice() });
  const none = await prove({ ...planned, structure: { added: 0, removed: 0 } });
  assert.deepEqual(failed(none), ['reread']);
  assert.match(checkText(none, 'reread'), /record counts CHANGED: restraintNodeCount 193 -> 194, restraintRecordCount 193 -> 194/);
  const two = await prove({ ...planned, structure: { added: 2, removed: 0 } });
  assert.deepEqual(failed(two), ['reread']);
  const remove = await prepared('efe', 'efs');
  const cleared = planTransfer(remove.context, remove.report, { families: R, removeTargetOnly: true });
  const w2 = await writeTransfer(remove.context, cleared, remove.tb, {});
  // Without the allowance (the rows not marked as a removal) the restraint family is compared less: the proof fails.
  const unmarked = { ...cleared, rows: cleared.rows.map((r) => (r.slot ? { ...r, slot: undefined } : r)) };
  const less = await prove(unmarked, remove, w2);
  assert.ok(failed(less).includes('recompare'));
  assert.match(checkText(less, 'recompare'), /less compared than before: Restraints/);
  // (review round 1, N3) The counts move as planned, but at another node than planned: the re-read names both nodes.
  const slotId = rowsAt(planned, 90)[0].operationId;
  const elsewhere = { ...planned, plan: { ...planned.plan, operations: planned.plan.operations.map((o) => (o.operationId === slotId
    ? { ...o, proposed: { ...o.proposed, targetNode: '80' } } : o)) } };
  const moved = await prove(elsewhere);
  assert.deepEqual(failed(moved), ['reread']);
  assert.match(checkText(moved, 'reread'), /restraints not at the planned nodes: node 80 0 -> 0 \(planned 1\), node 90 0 -> 1 \(planned 0\)$/);
  // (review round 1, N2) An add brings its CNode row: one other restraint row leaving the compare is no longer hidden by it.
  const counts = { ...add.report.counts, Restraints: { ...add.report.counts.Restraints, compared: add.report.counts.Restraints.compared + 1 } };
  const dropped = await proveTransfer({ context: add.context, report: { ...add.report, counts }, planned, written, sourceBytes: add.sb.slice(),
    targetBytes: add.tb.slice() });
  assert.deepEqual(failed(dropped), ['recompare']);
  assert.match(checkText(dropped, 'recompare'), /less compared than before: Restraints/);
});

// ---- Review round 1: two adds into one block (S1); a removal whose record is in another element's block (S2) ----
test('two restraints added into one block: the first takes the free slot, the other is listed, nothing else is lost (S1)', async () => {
  // SOURCE: EF-05 source with a second restraint, at node 80, in the block of element 80-90 (pointer 2, slot 2). TARGET: EF-05
  // supports-edits, whose block for that element has all six slots free. The engine plans both adds into its first free slot.
  const f = (row, field, value) => ({ kind: 'SECTION_FIELD', section: 'RESTRANT', row, field, value });
  const st = makeSyntheticPair(text(FILES.efs), [f(28, 0, 80), f(28, 1, 14), f(28, 4, 0.3), f(29, 1, 1)]).text;
  const p = await prepared('efs+80', 'efe', [st, text(FILES.efe)]);
  const planned = planTransfer(p.context, p.report, { families: R });
  assert.deepEqual(states(rowsAt(planned, 80)), ['WRITE']);
  assert.deepEqual(states(rowsAt(planned, 90)), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER]);
  assert.equal(rowsAt(planned, 90).length, 6);
  assert.deepEqual(planned.structure, { added: 1, removed: 0 });
  assert.ok(planned.rows.some((r) => r.state === 'WRITE' && r.row.sourceKey === 'node 50'));   // the pairing COPY still goes
  const { written, proof } = await writeAndProve(p, planned);
  assert.deepEqual(failed(proof), []);
  assertOnlyAudited(written, p.tb);
  const after = await restraintsOf(written.bytes, 'n.cii'), source = await restraintsOf(p.sb, 's.cii');
  assert.deepEqual(after['80'].map(restraintValues), source['80'].map(restraintValues));
  assert.equal(after['90'], undefined);
  assert.match(reasonText(NOT_TRANSFERRED.RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER), /takes the same free slot/);
});

test('a removal whose TARGET record is in another element\'s block is refused; the restraint in that slot is kept (S2)', async () => {
  // TARGET: EF-05 source with the node of pointer 2 slot 1 changed from 90 to 3240. Node 3240's own block is pointer 79, whose
  // slot 1 holds node 3250: the engine would clear node 3250's restraint.
  const tt = makeSyntheticPair(text(FILES.efs), [{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: 24, field: 0, value: 3240 }]).text;
  const p = await prepared('efs', 'efs@3240', [text(FILES.efs), tt]);
  const planned = planTransfer(p.context, p.report, { families: R, removeTargetOnly: true });
  assert.deepEqual(states(rowsAt(planned, 3240)), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK]);
  assert.deepEqual(states(rowsAt(planned, 90)), ['WRITE']);
  assert.deepEqual(planned.structure, { added: 1, removed: 0 });
  const { written, proof } = await writeAndProve(p, planned);
  assert.deepEqual(failed(proof), []);
  const after = await restraintsOf(written.bytes, 'n.cii'), target = await restraintsOf(p.tb, 't.cii');
  assert.deepEqual(after['3250'].map(restraintValues), target['3250'].map(restraintValues));
  assert.deepEqual(after['3240'].map(restraintValues), target['3240'].map(restraintValues));
  assert.match(reasonText(NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK), /another element's block, so it is not removed/);
});

// ---- The screen and the page ----
test('screen: rows of restraints only TARGET has show, and are sent, only with the remove box ticked; a new compare turns it off', async () => {
  const { mountCiifrTransfer } = await import('../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js');
  const el = (tag = 'div') => ({ tag, children: [], dataset: {}, attrs: {}, textContent: '', disabled: false, hidden: false, checked: false, value: '',
    append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {}, closest() { return { querySelector: () => el('span') }; }, matches() { return false; }, remove() {}, click() {} });
  globalThis.document = { createElement: (t) => el(t), body: el('body') };
  const family = el('input'); family.value = 'Restraints'; family.checked = true; family.dataset.ctFamily = '';
  const nodes = {};
  for (const s of ['[data-ct-status]', '[data-ct-names]', '[data-ct-remove]', '[data-ct-remove-n]', '[data-ct-sif]', '[data-ct-sif-source]',
    '[data-ct-sif-target]', '[data-ct-counts]', '[data-ct-write]', '[data-ct-rows]', '[data-ct-result]', '[data-ct-proof]', '[data-ct-not-n]',
    '[data-ct-not]']) nodes[s] = el();
  nodes['[data-ct-remove]'].matches = (s) => s.includes('[data-ct-remove]');
  const handlers = {}, posted = [];
  const worker = { onmessage: null, onerror: null, postMessage(m) { posted.push(m); }, terminate() {} };
  const area = { querySelector: (s) => nodes[s], addEventListener: (t, fn) => { handlers[t] = fn; },
    querySelectorAll: (s) => (s === '[data-ct-family]' ? [family]
      : s.startsWith('[data-ct-family],') ? [family, ...(s.split(',').includes('[data-ct-remove]') ? [nodes['[data-ct-remove]']] : [])] : []) };
  const pair = { map: {}, source: { bytes: new Uint8Array(1), name: 's' }, target: { bytes: new Uint8Array(1), name: 't' } };
  let listener;
  mountCiifrTransfer({ querySelector: (s) => (s === '[data-ct]' ? area : null) }, { pair: () => pair }, { onReport: (fn) => { listener = fn; } },
    { createWorker: () => worker, workerSilenceMs: 100000 });
  const r = (node, property, outcome) => ({ family: 'Restraints', property, outcome, sourceKey: 'node ' + node, targetKey: 'node ' + node,
    mapStatus: 'same place', deltaId: 'd' + node + property, sourceValue: 'x', targetValue: 'y' });
  await listener({ map: {}, rows: [r(90, RESTRAINT_PRESENCE, 'only in SOURCE'), r(90, 'Restraint code set', 'changed'),
    r(240, RESTRAINT_PRESENCE, 'only in TARGET'), r(240, 'Restraint code set', 'changed')] }, pair);
  assert.equal(nodes['[data-ct-rows]'].children.length, 2);                  // node 90 only
  assert.equal(nodes['[data-ct-remove-n]'].textContent, '1');
  assert.match(nodes['[data-ct-counts]'].textContent, /^Rows: 2 ticked · 0 unticked · 2 other/);
  const press = async () => { const b = el('button'); b.dataset.ctWrite = ''; const run = handlers.click({ target: { closest: () => b } });
    await new Promise((res) => setTimeout(res, 0)); return run; };
  let run = press();
  await new Promise((res) => setTimeout(res, 0));
  assert.equal(posted[0].picks.tick.length, 2);
  assert.equal(posted[0].picks.removeTargetOnly, undefined);
  assert.equal(nodes['[data-ct-remove]'].disabled, true);                     // locked while writing
  worker.onmessage({ data: { id: posted[0].id, result: { written: false, rows: [], blockers: ['X'] } } });
  await run;
  nodes['[data-ct-remove]'].checked = true;
  handlers.change({ target: nodes['[data-ct-remove]'] });
  assert.equal(nodes['[data-ct-rows]'].children.length, 4);
  run = press();
  await new Promise((res) => setTimeout(res, 0));
  assert.equal(posted[1].picks.tick.length, 4);
  assert.equal(posted[1].picks.removeTargetOnly, true);
  const refused = { key: 'k240', family: 'Restraints', property: RESTRAINT_PRESENCE, sourceKey: 'node 240', targetKey: 'node 240',
    state: 'NOT_TRANSFERRED', reason: 'RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED', slot: 'DELETE' };
  worker.onmessage({ data: { id: posted[1].id, result: { written: false, rows: [refused], blockers: ['X'] } } });
  await run;
  // (review round 1, N1) the list words a refused removal as a removal
  assert.match(nodes['[data-ct-not]'].children[0].children[6].textContent, /so it is not removed$/);
  await listener({ map: {}, rows: [r(240, RESTRAINT_PRESENCE, 'only in TARGET')] }, pair);   // a new compare
  assert.equal(nodes['[data-ct-remove]'].checked, false);
  assert.equal(nodes['[data-ct-rows]'].children.length, 0);
});

test('page and words: the remove box with its count; every new reason in words; the served screen copy is the same file', () => {
  const page = text('docs/cii-fnr-vnext.html');
  assert.match(page, /<input type="checkbox" data-ct-remove> remove restraints and rigids only TARGET has \(<span data-ct-remove-n>0<\/span>\)/);
  assert.doesNotMatch(page, /data-ct-remove checked/);                       // off by default
  for (const code of ['REMOVAL_NOT_CHOSEN', 'RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED', 'RESTRAINT_TARGET_FREE_SLOT_REQUIRED',
    'RESTRAINT_SLOT_CREATE_SOURCE_RECORD_AMBIGUOUS', 'RESTRAINT_SLOT_CLEAR_TARGET_RECORD_AMBIGUOUS', 'RESTRAINT_SLOT_CLEAR_METADATA_OR_CUSTODY_INVALID',
    'RESTRAINT_CONNECTING_NODE_CORRESPONDENCE_REQUIRED', 'RESTRAINT_SLOT_MUTATION_EXACTLY_ONE_CARDINALITY_STEP_REQUIRED',
    'RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER', 'RESTRAINT_RECORD_NOT_IN_NODE_BLOCK']) {
    assert.ok(REASON_TEXT[code], code);
  }
  const P = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';
  assert.equal(sha(readFileSync(new URL(P, root))), sha(readFileSync(new URL('docs/' + P, root))));
});
