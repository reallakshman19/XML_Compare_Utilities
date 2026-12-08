// CIIFR Compare & Transfer M4b: with "remove restraints only TARGET has" ticked, a removal that empties its restraint block
// takes the block out (the engine's existing Writer 2 delete, CII_WRITER_2_RESTRAINT_BLOCK_DELETE_COMPACTION_PLAN, used as it
// is: later blocks move up, their element pointers down, the emptied block's element points at 0, CONTROL count - 1), as in
// every file CAESAR II writes (none has an empty block). Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 4.1, §7.2, §7.4, §7.5.
// Real public pairs only (EF-05, BM2); nodes measured by the M4b survey (D:/t/m4b-measure/probe-delete.out). The new files
// are checked by the engine's own read and line by line against TARGET.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planBlockDeletes, carryBlockDeletes, planNewBlocks, writeTransfer, proveTransfer, NOT_TRANSFERRED, NO_SINGLE_BLOCK,
  BLOCK_DELETE_RULE, BLOCK_DELETE_ID } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { RESTRAINT_PRESENCE, transferRowKeys, transferTickable } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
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
const latin1 = (b) => Buffer.from(b).toString('latin1');
const R = ['Restraints'];
const REMOVE = { removeTargetOnly: true };
const failed = (proof) => proof.checks.filter((c) => !c.ok).map((c) => c.id);
const checkText = (proof, id) => proof.checks.find((c) => c.id === id)?.text || '';

function input(st, tt, a, b) {
  const sb = bytes(st), tb = bytes(tt);
  const S = readCiiForMap({ text: st, name: a, sha256: sha(sb), side: 'SOURCE' });
  const T = readCiiForMap({ text: tt, name: b, sha256: sha(tb), side: 'TARGET' });
  return { sb, tb, map: mapCiiPair(S, T, {}, { createdAt: 'T' }), S, T };
}
const transfer = (p, picks = {}) => runTransfer({ map: p.map, source: { bytes: p.sb, name: 's.cii' }, target: { bytes: p.tb, name: 't.cii' } },
  { families: R, ...picks }, { createdAt: 'T' });
const presence = (result) => result.rows.filter((r) => r.family === 'Restraints' && r.property === RESTRAINT_PRESENCE);
const node = (r) => r.targetKey.slice(5);
// The removals written, node -> how: 'block P' (taken out with its block, P TARGET's block number) or 'clear: <why kept>'.
const removals = (result) => Object.fromEntries(presence(result).filter((r) => r.slot === 'DELETE' && r.state === 'WRITE')
  .map((r) => [node(r), r.blockDeleted ? 'block ' + r.blockDeleted.pointer : 'clear: ' + (r.blockKept || '')]));
const refusedRemovals = (result) => Object.fromEntries(presence(result).filter((r) => r.slot === 'DELETE' && r.state !== 'WRITE')
  .map((r) => [node(r), r.reason]));
const doc = (b, name) => intakeCiiWorkspaceDocument(b.slice(), name, { side: 'TARGET' });
// The engine's read of a file: its restraint block count, the blocks no restraint is in, and each node's records (slot, rows).
async function restraintsOf(b, name) {
  const r = (await doc(b, name)).auxiliaryEvidence.restraints, n = r.sectionRowCount / 24;
  const used = new Set(Object.values(r.byNode).flat().map((x) => Number(x.pointer)));
  const records = Object.fromEntries(Object.entries(r.byNode).map(([k, list]) => [k, JSON.stringify(list.map((x) => [x.slot, x.rawRows]))]));
  return { blocks: n, empty: Array.from({ length: n }, (_, i) => i + 1).filter((p) => !used.has(p)), records };
}
const controlCount = (t) => { const l = t.split('\n'); return l[l.indexOf('#$ CONTROL') + 2].slice(41, 54); };
// Line by line against TARGET: TARGET with the listed blocks' 24 rows taken out of RESTRANT, and otherwise only field 4
// (columns 42-54) of some rows before RESTRANT changed (CONTROL row 2 and the element pointer rows). Returns those rows.
function linesAfterBlocksOut(tt, nt, pointers) {
  const a = tt.split('\n'), b = nt.split('\n'), s = a.indexOf('#$ RESTRANT');
  const gone = new Set(pointers.flatMap((p) => Array.from({ length: 24 }, (_, i) => s + 1 + (p - 1) * 24 + i)));
  const expected = a.filter((_, i) => !gone.has(i));
  assert.equal(b.length, expected.length);
  const changed = [];
  expected.forEach((l, i) => {
    if (l === b[i]) return;
    assert.ok(i < s, 'a changed line at or after RESTRANT: ' + i);
    assert.equal(l.slice(0, 41) + l.slice(54), b[i].slice(0, 41) + b[i].slice(54), 'line ' + i + ' changed outside field 4');
    changed.push(i);
  });
  return changed;
}
// The nodes of every restraint row the transfer writes (added, removed or a value written).
const touchedNodes = (result) => [...new Set(result.rows.filter((x) => x.family === 'Restraints' && x.state === 'WRITE').map(node))];
// Every restraint the transfer did not touch is exactly as in TARGET (rows and slot), whatever block it is in now.
function untouchedSame(before, after, touched) {
  const nodes = Object.keys(before.records).filter((k) => !touched.includes(k));
  assert.ok(nodes.length > 0);
  for (const k of nodes) assert.equal(after.records[k], before.records[k], 'node ' + k);
}

const EF05_OUT = ['910', '1500', '2110', '2710', '4760', '5990', '6650', '7020', '7700'];
const EF05_BLOCKS = [26, 40, 55, 70, 134, 164, 178, 184, 200];

test('EF-05 source -> step10: nine emptied blocks taken out, 800 and 4650 still refused; line by line; proof all green', async () => {
  const st = text(FILES.efs), tt = text(FILES.ef10);
  const r = await transfer(input(st, tt, 'efs.cii', 'ef10.cii'), REMOVE);
  assert.equal(r.written, true);
  assert.deepEqual(failed(r.proof), []);
  assert.deepEqual(removals(r), Object.fromEntries(EF05_OUT.map((n, i) => [n, 'block ' + EF05_BLOCKS[i]])));
  // Each still touches two blocks (the engine's own refusal, as in M4a).
  assert.deepEqual(Object.keys(refusedRemovals(r)).sort(), ['4650', '800']);
  for (const why of Object.values(refusedRemovals(r))) assert.match(why, new RegExp(NO_SINGLE_BLOCK));
  const d = r.audit.deletedBlocks;
  assert.equal(d.rule, BLOCK_DELETE_RULE);
  assert.deepEqual(d.blocks.map((b) => [b.pointer, b.nodes.join(','), b.element, b.round]),
    EF05_OUT.map((n, i) => [EF05_BLOCKS[i], n, (Number(n) - 1) + '-' + n, 1]));
  assert.deepEqual([d.rounds.length, d.validation, d.bytesRemoved, d.pointersMoved, d.copySha256], [1, 'PASS', 9 * 2106, 178, r.sha256]);
  assert.equal(r.audit.newBlocks, null);
  // Every audited change is the block delete's, at TARGET's offsets, and belongs to the removals carried in.
  assert.ok(r.audit.changes.every((c) => c.rule === BLOCK_DELETE_RULE && c.operations.every((id) => id.startsWith(BLOCK_DELETE_ID + '1:'))));
  // Each moved pointer belongs to the removals whose blocks were before it (its own block's, when it goes to 0); CONTROL to all.
  for (const c of r.audit.changes.filter((x) => x.field === 'ELEMENT_RESTRAINT_POINTER')) {
    const old = Number(c.before), mine = EF05_OUT.filter((n, i) => (Number(c.after) === 0 ? EF05_BLOCKS[i] === old : EF05_BLOCKS[i] < old));
    assert.deepEqual([...new Set(c.rows.map((k) => k.split('|')[3].slice(5)))].sort(), mine.sort(), 'pointer ' + old);
  }
  assert.equal(r.audit.changes.find((x) => x.field === 'CONTROL_RESTRAINT_BLOCK_COUNT').operations.length, 9);
  assert.equal(r.audit.target.sha256, sha(bytes(tt)));
  assert.match(checkText(r.proof, 'bytes'), /^9 restraint block\(s\) taken out: 18954 bytes removed by 188 audited change\(s\)/);
  assert.match(checkText(r.proof, 'validators'), /block-delete validator \(run again on the copy\): PASS$/);
  assert.equal(r.sha256, '15a155d8ec302fcb57d5e5e7252eaabeb3b2400c4b07e72eaf6d02ee980ac605');
  // The engine's read: 194 blocks, none empty, the nine nodes have no restraint, every other restraint as in TARGET.
  const nt = latin1(r.bytes);
  const before = await restraintsOf(bytes(tt), 't.cii'), after = await restraintsOf(r.bytes, 'n.cii');
  assert.deepEqual([before.blocks, after.blocks, after.empty], [203, 194, []]);
  for (const n of EF05_OUT) assert.equal(after.records[n], undefined);
  assert.deepEqual(touchedNodes(r).sort(), [...EF05_OUT].sort());
  untouchedSame(before, after, touchedNodes(r));
  assert.deepEqual([controlCount(tt).trim(), controlCount(nt)], ['203', '194'.padStart(13)]);
  // Line by line: the 9 blocks' rows gone; CONTROL row 2 and 178 pointer rows changed in field 4 only; nothing else.
  assert.equal(linesAfterBlocksOut(tt, nt, EF05_BLOCKS).length, 1 + 178);
});

test('BM2 source -> step10: eight blocks out in three rounds, then node 3379 into a new block; no empty block left', async () => {
  // Taking 3430's block out lets 3420 through (it no longer touches two blocks), then 3410: each empties its own block too.
  const st = text(FILES.bms), tt = text(FILES.bm10);
  const r = await transfer(input(st, tt, 'bms.cii', 'bm10.cii'), REMOVE);
  assert.deepEqual([r.written, failed(r.proof)], [true, []]);
  const d = r.audit.deletedBlocks;
  assert.deepEqual(d.rounds.map((x) => [x.blocks, x.validation]), [[5, 'PASS'], [2, 'PASS'], [1, 'PASS']]);
  assert.deepEqual(d.blocks.map((b) => [b.round, b.pointer, b.nodes.join(',')]), [[1, 3, '120'], [1, 4, '210'], [1, 5, '280'],
    [1, 53, '3430'], [1, 58, '3600'], [2, 52, '3420'], [2, 57, '3590'], [3, 51, '3410']]);
  assert.deepEqual(Object.keys(refusedRemovals(r)).sort(), ['3140', '720']);
  assert.deepEqual(r.audit.newBlocks.blocks.map((b) => [b.node, b.pointer]), [['3379', 51]]);
  assert.match(checkText(r.proof, 'validators'), /block-delete validator \(run again on the copy\): PASS, PASS, PASS \(3 rounds\)$/);
  assert.match(checkText(r.proof, 'reread'), /restraints: 2 added, 8 removed\): restraintNodeCount 58 -> 52/);
  const before = await restraintsOf(bytes(tt), 't.cii'), after = await restraintsOf(r.bytes, 'n.cii');
  assert.deepEqual([before.blocks, after.blocks, after.empty], [58, 51, []]);
  untouchedSame(before, after, touchedNodes(r));
  assert.equal(r.sha256, 'dcd5f26155f6e8752630ddfc26105392c66cff0b79b9b31b6bf1e590d2bddc01');
  // A pointer moved in several rounds is one change, owned as in one round (review round 1, N3): by the removals of every block
  // taken out before it, in any round, or, when it goes to 0, by its own block's only. CONTROL by all eight.
  const delChanges = r.audit.changes.filter((x) => x.rule === BLOCK_DELETE_RULE);
  for (const c of delChanges.filter((x) => x.field === 'ELEMENT_RESTRAINT_POINTER')) {
    const old = Number(c.before), mine = d.blocks.filter((b) => (Number(c.after) === 0 ? b.pointer === old : b.pointer < old)).flatMap((b) => b.nodes);
    assert.deepEqual([...new Set(c.rows.map((k) => k.split('|')[3].slice(5)))].sort(), mine.sort(), 'pointer ' + old);
  }
  assert.equal(delChanges.filter((x) => x.field === 'ELEMENT_RESTRAINT_POINTER' && Number(x.after) === 0).length, 8);
  assert.equal(delChanges.find((x) => x.field === 'CONTROL_RESTRAINT_BLOCK_COUNT').operations.length, 8);
});

test('BM2 with the ticks the screen sends: the same eight blocks out in three rounds (the tick keys hold on each copy)', async () => {
  const p = input(text(FILES.bms), text(FILES.bm10), 'bms.cii', 'bm10.cii');
  const i = { map: p.map, source: { bytes: p.sb, name: 'bms.cii', doc: p.S }, target: { bytes: p.tb, name: 'bm10.cii', doc: p.T } };
  const report = await buildCompareReport(i, { context: await buildCompareContext(i), createdAt: 'T' });
  // As the screen: every row it offers in the picked family ticked (with the remove box, the restraints only TARGET has too,
  // also those the engine refuses on TARGET and lets through on a copy: 3420, 3590, 3410).
  const tick = transferRowKeys(report).filter((k, n) => report.rows[n].family === 'Restraints' && transferTickable(report.rows[n]));
  const r = await transfer(p, { ...REMOVE, tick });
  assert.deepEqual([r.written, failed(r.proof)], [true, []]);
  assert.deepEqual(r.audit.deletedBlocks.blocks.map((b) => [b.round, b.pointer]), [[1, 3], [1, 4], [1, 5], [1, 53], [1, 58], [2, 52], [2, 57], [3, 51]]);
  assert.equal(r.sha256, 'dcd5f26155f6e8752630ddfc26105392c66cff0b79b9b31b6bf1e590d2bddc01');
});

test('the rounds limit: blocks still emptied when the rounds run out clear their slots and say so', async () => {
  const r = await transfer(input(text(FILES.bms), text(FILES.bm10), 'bms.cii', 'bm10.cii'), { ...REMOVE, blockDeleteRounds: 1 });
  assert.deepEqual([r.written, failed(r.proof)], [true, []]);
  assert.deepEqual(r.audit.deletedBlocks.blocks.map((b) => b.nodes.join(',')), ['120', '210', '280', '3430', '3600']);
  const rm = removals(r), next = 'clear: ' + NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NEXT_ROUND;
  assert.deepEqual([rm['3420'], rm['3590']], [next, next]);
  assert.equal(rm['3410'], undefined);                              // still refused: its node touches two blocks
  assert.match(reasonText(NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NEXT_ROUND), /write, compare the new file again, then remove it$/);
});

test('an engine refusal that names one block keeps that block only; the other eight are taken out', async () => {
  // A TAG left in the empty slot 6 of block 26 (node 910's): the engine refuses that block; the round goes on with the rest.
  const L = text(FILES.ef10).split('\n'), s = L.indexOf('#$ RESTRANT'), row = s + 1 + 25 * 24 + 5 * 4 + 2;
  assert.match(L[row], /^\s*0 /);
  L[row] = L[row].replace(/^(\s*)0 /, '$13 ABC');
  const r = await transfer(input(text(FILES.efs), L.join('\n'), 'efs.cii', 't.cii'), REMOVE);
  assert.deepEqual([r.written, failed(r.proof)], [true, []]);
  assert.deepEqual(removals(r), Object.fromEntries(EF05_OUT.map((n, k) => [n, n === '910' ? 'clear: WRITER_2_RESTRAINT_BLOCK_METADATA_RESIDUE' : 'block ' + EF05_BLOCKS[k]])));
  assert.deepEqual(r.audit.deletedBlocks.rounds.map((x) => x.blocks), [8]);
  // (review round 2, N3) The audit names the code of each removal whose block stays.
  assert.deepEqual(r.audit.blocksKept, [{ node: '910', code: 'WRITER_2_RESTRAINT_BLOCK_METADATA_RESIDUE' }]);
  // (review round 2, N1) With one round only, block 26 keeps the engine's code: the rounds limit does not word it as one more round.
  const r1 = await transfer(input(text(FILES.efs), L.join('\n'), 'efs.cii', 't.cii'), { ...REMOVE, blockDeleteRounds: 1 });
  assert.equal(removals(r1)['910'], 'clear: WRITER_2_RESTRAINT_BLOCK_METADATA_RESIDUE');
});

test('blocks taken out first, then new blocks: EF-05 supports-edits -> source and BM2 step10 -> source', async () => {
  const e = await transfer(input(text(FILES.efe), text(FILES.efs), 'efe.cii', 'efs.cii'), REMOVE);
  assert.deepEqual([e.written, failed(e.proof)], [true, []]);
  assert.deepEqual(e.audit.deletedBlocks.blocks.map((b) => [b.pointer, b.nodes.join(',')]), [[2, '90']]);
  // E2 read the copy without block 2 (191 blocks): the new block for 240 is 192.
  assert.deepEqual(e.audit.newBlocks.blocks.map((b) => [b.node, b.pointer]), [['240', 192]]);
  assert.match(checkText(e.proof, 'bytes'), /^1 restraint block\(s\) taken out: 2106 bytes removed by \d+ audited change\(s\); then 1 new restraint block\(s\): 2106 bytes added/);
  assert.deepEqual([controlCount(latin1(e.bytes)).trim(), (await restraintsOf(e.bytes, 'n.cii')).empty], ['192', []]);
  assert.equal(e.sha256, '1fbac26ebaf084ebf753a9893786e065273c42929ddd852df72aefa0ac921abd');
  const b = await transfer(input(text(FILES.bm10), text(FILES.bms), 'bm10.cii', 'bms.cii'), REMOVE);
  assert.deepEqual([b.written, failed(b.proof)], [true, []]);
  assert.deepEqual(b.audit.deletedBlocks.blocks.map((x) => [x.pointer, x.nodes.join(',')]), [[6, '579'], [47, '3379']]);
  assert.deepEqual(b.audit.newBlocks.blocks.map((x) => x.pointer), [50, 51, 52, 53, 54, 55]);
  const after = await restraintsOf(b.bytes, 'n.cii');
  assert.deepEqual([after.blocks, after.empty, after.records['579'], after.records['3379']], [55, [], undefined, undefined]);
  assert.equal(b.sha256, '78ce1c537ac5a6b03467b7d2f483b50163d729a0e4ce172dc26f85db51597c68');
});

test('blockDelete: false keeps M4a: the nine removals clear their slots and nine empty blocks stay', async () => {
  const tt = text(FILES.ef10);
  const r = await transfer(input(text(FILES.efs), tt, 'efs.cii', 'ef10.cii'), { ...REMOVE, blockDelete: false });
  assert.deepEqual([r.written, failed(r.proof), r.audit.deletedBlocks], [true, [], null]);
  assert.deepEqual(removals(r), Object.fromEntries(EF05_OUT.map((n) => [n, 'clear: '])));
  assert.equal(r.bytes.length, bytes(tt).length);
  assert.deepEqual((await restraintsOf(r.bytes, 'n.cii')).empty, EF05_BLOCKS);
});

test('a block an add of this transfer goes into stays: the removal clears its slot and says why', async () => {
  // SOURCE: EF-05 source plus a restraint at node 909 (in a free slot of its block 1). TARGET: EF-05 step10, where 909 has no
  // restraint and touches one block, 26 (element 909-910), the block of 910, which the removal of 910 empties. 909 is added
  // into block 26, so block 26 stays and 910 is cleared; the other eight blocks are taken out.
  const r = await transfer(input(efsWith909(), text(FILES.ef10), 's.cii', 'ef10.cii'), REMOVE);
  assert.deepEqual([r.written, failed(r.proof)], [true, []]);
  assert.deepEqual(removals(r), { ...Object.fromEntries(EF05_OUT.slice(1).map((n, i) => [n, 'block ' + EF05_BLOCKS[i + 1]])),
    910: 'clear: ' + NOT_TRANSFERRED.RESTRAINT_BLOCK_KEPT_FOR_ADD });
  assert.ok(presence(r).some((x) => node(x) === '909' && x.slot === 'CREATE' && x.state === 'WRITE'));
  const after = await restraintsOf(r.bytes, 'n.cii');
  assert.deepEqual([after.blocks, after.empty], [195, []]);
  assert.match(reasonText(NOT_TRANSFERRED.RESTRAINT_BLOCK_KEPT_FOR_ADD), /goes into the same block, so the block stays$/);
});

// EF-05 source with a restraint at node 909 in a free slot of one of its blocks (the SOURCE side of tests 5 and 8).
function efsWith909() {
  const efs = text(FILES.efs), lines = efs.split(/\r?\n/), s = lines.indexOf('#$ RESTRANT');
  let e = s + 1; while (!lines[e].startsWith('#$')) e += 1;
  const rows = lines.slice(s + 1, e); let at = -1;
  for (let b = 0; b < rows.length / 24 && at < 0; b += 1) {
    const empty = [0, 1, 2, 3, 4, 5].filter((k) => /^\s*0\.0+\s+0\.0+\s/.test(rows[b * 24 + k * 4]));
    if (empty.length >= 3 && empty.includes(5)) at = b * 24;
  }
  return makeSyntheticPair(efs, add909(at + 20)).text;
}
const add909 = (row) => [['0', 909], ['1', 14], ['4', 0.3]].map(([field, value]) => ({ kind: 'SECTION_FIELD', section: 'RESTRANT', row, field: Number(field), value }))
  .concat([{ kind: 'SECTION_FIELD', section: 'RESTRANT', row: row + 1, field: 1, value: 1 }]);

test('a removal that leaves another restraint in its block clears its slot (M4a); the block stays', async () => {
  // Both files also have the same restraint at node 909; TARGET (EF-05 step10) keeps it in slot 2 of block 26, the block of
  // 910 (element 909-910). Removing 910 leaves 909 there: 910 is cleared, block 26 stays; the other eight blocks are taken out.
  const tt = makeSyntheticPair(text(FILES.ef10), add909(25 * 24 + 4)).text;
  const r = await transfer(input(efsWith909(), tt, 's.cii', 't.cii'), REMOVE);
  assert.deepEqual([r.written, failed(r.proof)], [true, []]);
  assert.deepEqual(removals(r), { ...Object.fromEntries(EF05_OUT.slice(1).map((n, i) => [n, 'block ' + EF05_BLOCKS[i + 1]])), 910: 'clear: ' });
  assert.ok(!touchedNodes(r).includes('909'));
  const before = await restraintsOf(bytes(tt), 't.cii'), after = await restraintsOf(r.bytes, 'n.cii');
  assert.deepEqual([after.blocks, after.empty, after.records['910']], [195, [], undefined]);
  assert.equal(after.records['909'], before.records['909']);
});

test('proof: the block delete must give exactly its copy, round by round; each tamper is caught', async () => {
  const p = input(text(FILES.bms), text(FILES.bm10), 'bms.cii', 'bm10.cii');
  const i = { map: p.map, source: { bytes: p.sb, name: 'bms.cii', doc: p.S }, target: { bytes: p.tb, name: 'bm10.cii', doc: p.T } };
  const context = await buildCompareContext(i);
  const report = await buildCompareReport(i, { context, createdAt: 'T' });
  const picks = { families: R, ...REMOVE };
  const del = await planBlockDeletes(context, report, picks);
  const nb = await planNewBlocks(del.context, del.report, picks, () => {}, del.planned);
  const planned = carryBlockDeletes(nb.planned, del), deleted = del.deleted, staged = nb.staged;
  assert.deepEqual(deleted.rounds.map((x) => x.pointers.length), [5, 2, 1]);
  // The values must be written into the copy, never into TARGET.
  await assert.rejects(writeTransfer(nb.context, planned, p.tb, {}, null, deleted), /CIIFR_M4B_STAGED_COPY_REQUIRED/);
  const written = await writeTransfer(nb.context, planned, staged.bytes, {}, staged, deleted);
  const prove = (o = {}) => proveTransfer({ context, report, planned, written, sourceBytes: p.sb.slice(), targetBytes: p.tb.slice(), staged, deleted, ...o });
  assert.deepEqual(failed(await prove()), []);
  const changes = written.audit.changes, isDel = (c) => c.rule === BLOCK_DELETE_RULE;
  const withChanges = (list) => ({ ...written, audit: { ...written.audit, changes: list } });
  // An audited pointer change that is not what was written.
  const ptr = changes.find((c) => isDel(c) && c.field === 'ELEMENT_RESTRAINT_POINTER' && Number(c.after) > 0);
  const t1 = await prove({ written: withChanges(changes.map((c) => (c === ptr ? { ...c, after: String(Number(c.after) + 1).padStart(13) } : c))) });
  assert.deepEqual(failed(t1), ['bytes']);
  assert.match(checkText(t1, 'bytes'), /NOT as audited/);
  // A pointer moved, audited as two changes: the bytes replay and the cuts are where they were; the count of changes is not.
  const half = changes.flatMap((c) => (c === ptr ? [{ ...c, byteEnd: c.byteStart + 6, before: c.before.slice(0, 6), after: c.after.slice(0, 6) },
    { ...c, byteStart: c.byteStart + 6, before: c.before.slice(6), after: c.after.slice(6) }] : [c]));
  assert.equal(half.length, changes.length + 1);
  assert.deepEqual(failed(await prove({ written: withChanges(half) })), ['bytes']);
  // (review round 2, N2) A pointer field that did not move (an element without a block in TARGET), audited as moved: the bytes
  // replay and each change is one field; the count of pointer changes is not.
  const tt0 = latin1(p.tb), tl = tt0.split('\n'), els = tl.indexOf('#$ ELEMENTS');
  const fieldAt = (e) => { const n = els + 1 + e.parsedElementIndex * 15 + 12; let o = 0; for (let k = 0; k < n; k += 1) o += tl[k].length + 1; return o + 41; };
  const moved = changes.filter((c) => isDel(c) && c.field === 'ELEMENT_RESTRAINT_POINTER').sort((a, b) => a.byteStart - b.byteStart);
  const [pa, pb] = moved;
  const els0 = Object.values(context.targetDocument.auxiliaryEvidence.elements), noBlock = els0.filter((e) => Number(e.pointers.restraint || 0) === 0);
  const still = fieldAt(noBlock.find((e) => fieldAt(e) >= pb.byteEnd));
  assert.match(tt0.slice(still, still + 13), /^ {12}0$/);
  const noop = { ...ptr, byteStart: still, byteEnd: still + 13, before: tt0.slice(still, still + 13), after: tt0.slice(still, still + 13) };
  assert.deepEqual(failed(await prove({ written: withChanges([...changes, noop]) })), ['bytes']);
  // Two pointer moves audited as one change, the count kept by that same unmoved pointer: only the shape of the change is wrong.
  const merged = { ...pa, byteEnd: pb.byteEnd, before: tt0.slice(pa.byteStart, pb.byteEnd), after: pa.after + tt0.slice(pa.byteEnd, pb.byteStart) + pb.after };
  assert.deepEqual(failed(await prove({ written: withChanges([...changes.filter((c) => c !== pa && c !== pb), merged, noop]) })), ['bytes']);
  // A block listed as another element's (one without a block in TARGET), in the plan, its rows and the audit alike: the
  // re-read holds; the owner in TARGET does not. Then the audit alone, or the rows alone, naming that element.
  const b0 = planned.blockDeletes.blocks[0], name = noBlock[0].from + '-' + noBlock[0].to;
  const blocksAs = planned.blockDeletes.blocks.map((b) => (b === b0 ? { ...b, element: name } : b));
  const rowsAs = planned.rows.map((x) => (x.blockDeleted?.pointer === b0.pointer ? { ...x, blockDeleted: { ...x.blockDeleted, element: name } } : x));
  const auditAs = { ...written, audit: { ...written.audit, deletedBlocks: { ...written.audit.deletedBlocks, blocks: blocksAs } } };
  assert.deepEqual(failed(await prove({ planned: { ...planned, rows: rowsAs, blockDeletes: { ...planned.blockDeletes, blocks: blocksAs } }, written: auditAs })), ['bytes']);
  assert.deepEqual(failed(await prove({ written: auditAs })), ['bytes']);
  assert.deepEqual(failed(await prove({ planned: { ...planned, rows: rowsAs } })), ['bytes']);
  // No round at all: the validators line says so.
  const none = await prove({ deleted: { ...deleted, rounds: [] } });
  assert.ok(failed(none).includes('validators'));
  assert.match(checkText(none, 'validators'), /no round/);
  // A block taken out, audited as two changes: the bytes still replay, the count does not.
  const blk = changes.find((c) => isDel(c) && c.field === 'RESTRAINT_BLOCK_REMOVED'), mid = blk.byteStart + 1000;
  const split = changes.flatMap((c) => (c === blk ? [{ ...c, byteEnd: mid, before: c.before.slice(0, 1000) }, { ...c, byteStart: mid, before: c.before.slice(1000) }] : [c]));
  assert.deepEqual(failed(await prove({ written: withChanges(split) })), ['bytes']);
  // The audit names another copy.
  const t3 = await prove({ written: { ...written, audit: { ...written.audit, deletedBlocks: { ...written.audit.deletedBlocks, copySha256: 'a'.repeat(64) } } } });
  assert.deepEqual(failed(t3), ['bytes', 'validators']);
  // A round said to take out other blocks than it did (as many): its validator, run again, disagrees.
  const t4 = await prove({ deleted: { ...deleted, rounds: deleted.rounds.map((x, k) => (k === 0 ? { ...x, pointers: [...x.pointers.slice(0, -1), x.pointers[x.pointers.length - 1] - 1] } : x)) } });
  assert.deepEqual(failed(t4), ['validators']);
  // The proof never reads the planner's own copy document (review round 1, S1): a forged one changes nothing.
  assert.deepEqual(failed(await prove({ deleted: { ...deleted, document: context.targetDocument } })), []);
  // A block listed with another TARGET number (as many blocks): its cut is not where that block starts.
  const t9 = await prove({ planned: { ...planned, blockDeletes: { ...planned.blockDeletes,
    blocks: planned.blockDeletes.blocks.map((b, k) => (k === 0 ? { ...b, pointer: b.pointer + 1 } : b)) } } });
  assert.deepEqual(failed(t9), ['bytes']);
  // The plan lists one block fewer.
  const t5 = await prove({ planned: { ...planned, blockDeletes: { ...planned.blockDeletes, blocks: planned.blockDeletes.blocks.slice(1) } } });
  assert.deepEqual(failed(t5), ['reread', 'bytes', 'validators']);
  assert.match(checkText(t5, 'reread'), /restraint blocks 58 -> 51 \(planned 52\)/);
  // The removals carried in left out of the plan.
  const t8 = await prove({ planned: { ...planned, rows: planned.rows.filter((x) => !x.blockDeleted) } });
  assert.ok(failed(t8).includes('reread') && failed(t8).includes('owners'));
  // The new file changed outside the audit (its sha restated): two untouched elements' restraint pointers swapped, or one
  // untouched restraint's gap changed. The re-read names each.
  const restate = async (text1) => { const b1 = bytes(text1), s1 = sha(b1); return { ...written, bytes: b1, sha256: s1, audit: { ...written.audit, output: { ...written.audit.output, sha256: s1 } } }; };
  const nt = latin1(written.bytes), d1 = await doc(written.bytes, 'n.cii');
  const touched = new Set(planned.rows.filter((x) => x.state === 'WRITE' && x.row.family === 'Restraints').map((x) => x.row.targetKey.slice(5)));
  const free = Object.values(d1.auxiliaryEvidence.elements).filter((e) => Number(e.pointers.restraint) > 0
    && e.restraintRecords.length && e.restraintRecords.every((rec) => !touched.has(String(rec.node))));
  const L = nt.split('\n'), es = L.indexOf('#$ ELEMENTS'), row = (e) => es + 1 + e.parsedElementIndex * 15 + 12;
  const [ea, eb] = free;
  const swapped = [...L], fa = L[row(ea)].slice(41, 54), fb = L[row(eb)].slice(41, 54);
  swapped[row(ea)] = L[row(ea)].slice(0, 41) + fb + L[row(ea)].slice(54); swapped[row(eb)] = L[row(eb)].slice(0, 41) + fa + L[row(eb)].slice(54);
  const t6 = await prove({ written: await restate(swapped.join('\n')) });
  assert.ok(failed(t6).includes('reread'));
  assert.match(checkText(t6, 'reread'), new RegExp('element ' + ea.from + '-' + ea.to + ' restraints changed'));
  const rs = L.indexOf('#$ RESTRANT'), rec = free[0].restraintRecords[0], at = rs + 1 + (Number(rec.pointer) - 1) * 24 + (Number(rec.slot) - 1) * 4;
  const gap = [...L]; gap[at] = L[at].slice(0, 41) + '     7.000000' + L[at].slice(54);
  assert.notEqual(gap[at], L[at]);
  const t7 = await prove({ written: await restate(gap.join('\n')) });
  assert.match(checkText(t7, 'reread'), new RegExp('node ' + rec.node + ' restraint changed'));
});

test('when the engine refuses the block delete, the removals stay M4a slot clears and say why; the file is still written', async () => {
  // TARGET's CONTROL restraint count says 204 for 203 blocks: the engine's delete refuses, Writer 1B still clears the slots.
  const l = text(FILES.ef10).split('\n'), c = l.indexOf('#$ CONTROL') + 2;
  l[c] = l[c].slice(0, 41) + '204'.padStart(13) + l[c].slice(54);
  const r = await transfer(input(text(FILES.efs), l.join('\n'), 'efs.cii', 't.cii'), REMOVE);
  assert.deepEqual([r.written, failed(r.proof), r.audit.deletedBlocks], [true, [], null]);
  assert.deepEqual(removals(r), Object.fromEntries(EF05_OUT.map((n) => [n, 'clear: WRITER_2_RESTRAINT_CONTROL_BLOCK_COUNT_MISMATCH'])));
  // (review round 2, N3) The audit names each code too, also when no block is taken out.
  assert.deepEqual(Object.fromEntries(r.audit.blocksKept.map((x) => [x.node, x.code])),
    Object.fromEntries(EF05_OUT.map((n) => [n, 'WRITER_2_RESTRAINT_CONTROL_BLOCK_COUNT_MISMATCH'])));
  assert.match(reasonText('WRITER_2_RESTRAINT_CONTROL_BLOCK_COUNT_MISMATCH'), /so the block stays, empty$/);
});

test('the engine refusing a forged document, or a throw inside the stage, keeps M4a; blocks only, the delete validator still counts', async () => {
  const p = input(text(FILES.efs), text(FILES.ef10), 'efs.cii', 'ef10.cii');
  const i = { map: p.map, source: { bytes: p.sb, name: 'efs.cii', doc: p.S }, target: { bytes: p.tb, name: 'ef10.cii', doc: p.T } };
  const context = await buildCompareContext(i);
  const report = await buildCompareReport(i, { context, createdAt: 'T' });
  const picks = { families: R, ...REMOVE };
  // The nine removals stay slot clears (M4a), each saying why the block stays: returns the reasons given.
  const keptWhy = (del) => {
    assert.equal(del.deleted, null);
    const kept = carryBlockDeletes(del.planned, del).rows.filter((x) => x.blockKept && x.row.property === RESTRAINT_PRESENCE);
    assert.deepEqual(kept.map((x) => x.row.targetKey.slice(5)).sort(), [...EF05_OUT].sort());
    return [...new Set(kept.map((x) => x.blockKept))];
  };
  // The TARGET document is not its bytes: the engine's delete plan refuses, with its own code (not RESTRAINT_BLOCK_DELETE_NOT_PLANNED).
  const forged = { ...context, targetDocument: { ...context.targetDocument, contentSha256: 'a'.repeat(64) } };
  assert.deepEqual(keptWhy(await planBlockDeletes(forged, report, picks)), ['WRITER_2_RESTRAINT_TARGET0_SHA256_MISMATCH']);
  // Anything thrown inside the stage (here by the progress callback) keeps M4a too, and the transfer goes on.
  const throwing = (m) => { if (/^taking out the emptied restraint blocks/.test(m)) throw new Error('stage'); };
  assert.deepEqual(keptWhy(await planBlockDeletes(context, report, picks, throwing)), [NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NOT_PLANNED]);
  for (const code of [NOT_TRANSFERRED.RESTRAINT_BLOCK_KEPT_FOR_ADD, NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NOT_PLANNED,
    NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NEXT_ROUND]) {
    assert.ok(REASON_TEXT[code], code);
  }
  // (review round 1, N6) The engine's other delete codes in words.
  assert.equal(reasonText('WRITER_2_RESTRAINT_TARGET0_SHA256_MISMATCH'), 'TARGET could not be read exactly enough to take a block out '
    + '(WRITER_2_RESTRAINT_TARGET0_SHA256_MISMATCH), so it stays, empty');
  assert.equal(reasonText('WRITER_2_RESTRAINT_SLOT_SHAPE_REQUIRED'),
    'the engine could not confirm taking the block out (WRITER_2_RESTRAINT_SLOT_SHAPE_REQUIRED), so it stays, empty');
  // Blocks only (no value written, no new block): the proof still re-runs the delete validator; a round said to take out
  // another block than it did fails it.
  const del = await planBlockDeletes(context, report, picks);
  const nb = await planNewBlocks(del.context, del.report, picks, () => {}, del.planned);
  assert.equal(nb.staged, null);
  const planned = carryBlockDeletes(nb.planned, del), deleted = del.deleted;
  const written = await writeTransfer(nb.context, planned, deleted.bytes, {}, null, deleted);
  assert.ok(!written.applied);
  const prove = (o = {}) => proveTransfer({ context, report, planned, written, sourceBytes: p.sb.slice(), targetBytes: p.tb.slice(), staged: null, deleted, ...o });
  assert.deepEqual(failed(await prove()), []);
  const other = await prove({ deleted: { ...deleted, rounds: deleted.rounds.map((x) => ({ ...x, pointers: [...x.pointers.slice(0, -1), x.pointers[x.pointers.length - 1] - 1] })) } });
  assert.deepEqual(failed(other), ['validators']);
  // (review round 1, S1) A copy that is not the rounds' last: node 910's block's owner points at another element's block
  // instead of 0, the audit and the new file made to agree with it. The bytes, the re-read and the validators fail.
  const changes = written.audit.changes;
  const toZero = changes.find((c) => c.field === 'ELEMENT_RESTRAINT_POINTER' && Number(c.after) === 0 && c.rows.some((k) => k.split('|')[3] === 'node 910'));
  const aliased = changes.map((c) => (c === toZero ? { ...c, after: '1'.padStart(13) } : c));
  const t0 = latin1(p.tb);
  let out = '', cur = 0;
  for (const c of aliased.filter((x) => x.rule === BLOCK_DELETE_RULE).sort((a, b) => a.byteStart - b.byteStart)) { out += t0.slice(cur, c.byteStart) + c.after; cur = c.byteEnd; }
  const X = bytes(out + t0.slice(cur)), sX = sha(X);
  const alias = await prove({ deleted: { ...deleted, bytes: X },
    written: { ...written, bytes: X, sha256: sX, audit: { ...written.audit, changes: aliased, output: { ...written.audit.output, sha256: sX } } } });
  assert.deepEqual(failed(alias), ['reread', 'bytes', 'validators']);
  assert.match(checkText(alias, 'reread'), /element 909-910 points at block 1 \(its block was taken out\)/);
});
