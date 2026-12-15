// CIIFR Compare & Transfer M4c: a restraint TARGET lacks, at a node where TARGET has no restraint block, is added into a new,
// empty block the engine appends first (Writer 2 rule CII_WRITER_2_RESTRAINT_BLOCK_APPEND, change E2, as CAESAR II adds one:
// after the last block, on the element whose TO node the restraint is at, CONTROL count + 1), then filled by Writer 1B as in
// M4a. Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 4.0, §7.2, §7.4, §7.5. Real public pairs only (EF-05, BM2); nodes measured by the M4c
// survey (D:/t/m4c-measure/probe-need.out). The new files are checked by the engine's own read and line by line against TARGET.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { buildCompareContext, buildCompareReport } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planTransfer, planNewBlocks, writeTransfer, proveTransfer, NOT_TRANSFERRED, NO_SINGLE_BLOCK, NEW_BLOCK_RULE,
  noSingleBlock } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { RESTRAINT_PRESENCE, transferRowKeys } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { REASON_TEXT, reasonText } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';
import { RESTRAINT_BLOCK_APPEND } from '../tabs/cii-workspace/cii-workspace-writer2-restraint-block-append-plan.js';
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
const cache = new Map();
function prepared(a, b, texts = null) {
  const name = a + '>' + b;
  // At most two compared pairs are kept (EF-05 contexts are large; review round 1 tests ran out of memory with all kept).
  if (!cache.has(name) && cache.size >= 2) cache.delete(cache.keys().next().value);
  if (!cache.has(name)) cache.set(name, (async () => {
    const [st, tt] = texts || [text(FILES[a]), text(FILES[b])];
    const p = input(st, tt, a + '.cii', b + '.cii');
    const i = { map: p.map, source: { bytes: p.sb, name: a + '.cii', doc: p.S }, target: { bytes: p.tb, name: b + '.cii', doc: p.T } };
    const context = await buildCompareContext(i);
    const report = await buildCompareReport(i, { context, createdAt: 'T' });
    return { ...p, context, report };
  })());
  return cache.get(name);
}
const presence = (result) => result.rows.filter((r) => r.family === 'Restraints' && r.property === RESTRAINT_PRESENCE);
const addsWritten = (result) => presence(result).filter((r) => r.state === 'WRITE' && r.slot === 'CREATE').map((r) => r.targetKey.slice(5));
const newBlockNodes = (result) => presence(result).filter((r) => r.state === 'WRITE' && r.newBlock).map((r) => r.targetKey.slice(5));
const notWritten = (result) => Object.fromEntries(presence(result).filter((r) => r.state !== 'WRITE' && r.slot === 'CREATE')
  .map((r) => [r.targetKey.slice(5), r.reason]));
const restraintsOf = async (b, name) => (await intakeCiiWorkspaceDocument(b.slice(), name, { side: 'TARGET' })).auxiliaryEvidence.restraints.byNode;
const values = (list) => (list || []).map((r) => ({ typeCode: r.typeCode, stiffness: r.stiffness, gap: r.gap, friction: r.friction,
  connectingNode: r.connectingNode, cosines: [r.directionCosines?.x, r.directionCosines?.y, r.directionCosines?.z] }));
// Line by line against TARGET: the lines before RESTRANT's end may differ only at the listed line numbers (0-based), RESTRANT
// may only grow by `added` rows after its last row, and every line after it is the same.
function linesChanged(tt, nt) {
  const a = tt.split('\n'), b = nt.split('\n');
  const end = (l) => { const s = l.indexOf('#$ RESTRANT'); let e = s + 1; while (!l[e].startsWith('#$')) e += 1; return e; };
  const ea = end(a), eb = end(b);
  const changed = [];
  for (let i = 0; i < ea; i += 1) if (a[i] !== b[i]) changed.push(i);
  const after = a.slice(ea).every((l, i) => l === b[eb + i]) && a.length - ea === b.length - eb;
  return { changed, added: eb - ea, after, newRows: b.slice(ea, eb) };
}

test('EF-05 step 10 -> source: nine restraints go into nine new blocks, two into free slots; proof all green', async () => {
  const p = input(text(FILES.ef10), text(FILES.efs), 'ef10.cii', 'efs.cii');
  const result = await transfer(p);
  assert.equal(result.written, true);
  assert.deepEqual(failed(result.proof), []);
  const NINE = ['910', '1500', '2110', '2710', '4760', '5990', '6650', '7020', '7700'];
  assert.deepEqual(newBlockNodes(result).sort((a, b) => a - b), NINE.map(Number).sort((a, b) => a - b).map(String));
  assert.equal(addsWritten(result).length, 11);
  assert.deepEqual(notWritten(result), {});
  // Each value row of a new-block restraint is written with it, and says so.
  assert.ok(result.rows.filter((r) => r.family === 'Restraints' && NINE.includes(r.targetKey.slice(5)) && r.state !== 'SAME')
    .every((r) => r.state === 'WRITE' && r.newBlock?.pointer >= 193));
  assert.deepEqual(result.audit.newBlocks.blocks.map((b) => [b.node, b.element, b.pointer, b.end]), [
    ['910', '909-910', 193, 'TO'], ['1500', '1499-1500', 194, 'TO'], ['2110', '2109-2110', 195, 'TO'], ['2710', '2709-2710', 196, 'TO'],
    ['4760', '4759-4760', 197, 'TO'], ['5990', '5989-5990', 198, 'TO'], ['6650', '6649-6650', 199, 'TO'], ['7020', '7019-7020', 200, 'TO'],
    ['7700', '7699-7700', 201, 'TO']]);
  assert.deepEqual([result.audit.newBlocks.rule, result.audit.newBlocks.validation, result.audit.choices.newBlocks], [NEW_BLOCK_RULE, 'PASS', 9]);
  assert.equal(result.audit.target.sha256, sha(p.tb));                      // the audit names TARGET, not E2's copy
  // Each pointer change belongs to its own node's rows only (both lists in element order).
  const pointerChanges = result.audit.changes.filter((c) => c.rule === NEW_BLOCK_RULE && c.field === 'ELEMENT_RESTRAINT_POINTER');
  assert.equal(pointerChanges.length, 9);
  pointerChanges.forEach((c, i) => assert.ok(c.rows.length > 0 && c.rows.every((k) => k.includes('|node ' + result.audit.newBlocks.blocks[i].node + '|')), c.rows.join()));
  assert.match(checkText(result.proof, 'bytes'), /^9 new restraint block\(s\): 18954 bytes added by 11 audited change\(s\); then \d+ byte\(s\) changed, 0 outside/);
  assert.match(checkText(result.proof, 'reread'), /restraints: 11 added, 0 removed\): restraintNodeCount 192 -> 203, restraintRecordCount 192 -> 203$/);
  assert.match(checkText(result.proof, 'validators'), /PASS; new-block validator \(run again on the copy\): PASS$/);
  // The engine's own read: every restraint of SOURCE now in the new file with SOURCE's values (the round trip back to step 10),
  // each of the nine in slot 1 of its new block.
  const source = await restraintsOf(p.sb, 's.cii'), after = await restraintsOf(result.bytes, 'n.cii');
  assert.deepEqual(Object.keys(after).sort(), Object.keys(source).sort());
  for (const node of Object.keys(source)) assert.deepEqual(values(after[node]), values(source[node]), 'node ' + node);
  result.audit.newBlocks.blocks.forEach((b) => assert.deepEqual(after[b.node].map((r) => [Number(r.pointer), Number(r.slot)]), [[b.pointer, 1]]));
  // Line by line: CONTROL row 2, the nine pointer rows and the two free-slot adds (2 rows each) changed; 216 rows appended.
  const lines = linesChanged(text(FILES.efs), latin1(result.bytes));
  assert.deepEqual([lines.changed.length, lines.added, lines.after], [1 + 9 + 4, 216, true]);
  assert.equal(lines.newRows.filter((l, i) => i % 24 >= 4 && l !== text(FILES.efs).split('\n')[text(FILES.efs).split('\n').indexOf('#$ RESTRANT') + 5 + (i % 4)]).length, 0);
});

test('BM2 step 10 -> source: six new blocks in one round; the two next to them wait; the next round adds them', async () => {
  const p = input(text(FILES.bm10), text(FILES.bms), 'bm10.cii', 'bms.cii');
  const one = await transfer(p);
  assert.deepEqual(failed(one.proof), []);
  // (review round 1, S1) Node 3420, which waits, no longer takes the free slot of node 3430's new block (3420-3430).
  assert.deepEqual(newBlockNodes(one), ['120', '210', '280', '3410', '3430', '3590']);
  assert.equal(addsWritten(one).length, 8);
  const waiting = notWritten(one);
  assert.deepEqual(waiting, { 3420: RESTRAINT_BLOCK_APPEND.NEXT_TO_ANOTHER_NEW_BLOCK, 3600: RESTRAINT_BLOCK_APPEND.NEXT_TO_ANOTHER_NEW_BLOCK });
  assert.match(reasonText(RESTRAINT_BLOCK_APPEND.NEXT_TO_ANOTHER_NEW_BLOCK), /write, compare the new file again, then add this one$/);
  // SOURCE again onto the new file: 3420 goes into a free slot of 3430's block, 3600 into a new block. Every round's proof
  // is green and adds only what waited.
  let last = one, rounds = 1;
  const added = [];
  while (Object.keys(notWritten(last)).length && rounds < 4) {
    const before = Object.keys(notWritten(last)).sort();
    last = await transfer(input(text(FILES.bm10), latin1(last.bytes), 'bm10.cii', 'n' + rounds + '.cii'));
    rounds += 1;
    assert.deepEqual(failed(last.proof), [], 'round ' + rounds);
    assert.ok(addsWritten(last).length > 0 && addsWritten(last).every((n) => before.includes(n)), 'round ' + rounds);
    added.push(...addsWritten(last));
  }
  assert.deepEqual([rounds, added.sort()], [2, Object.keys(waiting).sort()]);
  const source = await restraintsOf(p.sb, 's.cii'), after = await restraintsOf(last.bytes, 'n.cii');
  for (const node of [...Object.keys(waiting), ...newBlockNodes(one)]) assert.deepEqual(values(after[node]), values(source[node]), 'node ' + node);
});

test('BM2 source -> step 10: node 3379 gets a new block and node 579 a free slot, in one transfer', async () => {
  const p = input(text(FILES.bms), text(FILES.bm10), 'bms.cii', 'bm10.cii');
  const result = await transfer(p);
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual([newBlockNodes(result), addsWritten(result).sort()], [['3379'], ['3379', '579']]);
  const source = await restraintsOf(p.sb, 's.cii'), after = await restraintsOf(result.bytes, 'n.cii');
  for (const node of ['3379', '579']) assert.deepEqual(values(after[node]), values(source[node]));
  assert.equal(result.bytes.length - p.tb.length, 2106);                    // one block of 24 rows of this file
});

test('EF-05 supports-edits -> source: node 240 goes into a new block on its TO element, though SOURCE keeps it elsewhere', async () => {
  const p = input(text(FILES.efe), text(FILES.efs), 'efe.cii', 'efs.cii');
  const result = await transfer(p);
  assert.deepEqual(failed(result.proof), []);
  assert.deepEqual(result.audit.newBlocks.blocks.map((b) => [b.node, b.end, b.pointer]), [['240', 'TO', 193]]);
  const source = await restraintsOf(p.sb, 's.cii'), after = await restraintsOf(result.bytes, 'n.cii');
  assert.deepEqual(values(after['240']), values(source['240']));
  assert.notEqual(Number(source['240'][0].pointer), 193);                   // the same values, another block
});

test('no new block unless asked by the engine\'s own refusal: "newBlocks: false" and planTransfer keep M4a exactly', async () => {
  const p = await prepared('ef10', 'efs');
  const plain = planTransfer(p.context, p.report, { families: R });
  const refused = plain.rows.filter((r) => r.slot === 'CREATE' && r.row.property === RESTRAINT_PRESENCE && r.state !== 'WRITE');
  assert.equal(refused.length, 9);
  assert.ok(refused.every((r) => noSingleBlock(r.reason) && r.reason.includes(NO_SINGLE_BLOCK)));
  assert.equal(noSingleBlock(NO_SINGLE_BLOCK + ', RESTRAINT_TARGET_FREE_SLOT_REQUIRED'), false);
  const off = await planNewBlocks(p.context, p.report, { families: R, newBlocks: false });
  assert.deepEqual([off.staged, off.planned.rows.filter((r) => r.state === 'WRITE').length], [null, plain.rows.filter((r) => r.state === 'WRITE').length]);
  const on = await planNewBlocks(p.context, p.report, { families: R });
  assert.equal(on.staged.blocks.length, 9);
  assert.notEqual(on.context, p.context);                                   // planned on E2's copy
  // The tick keys are the same on the copy: what the user ticked is what is planned.
  assert.deepEqual(transferRowKeys(on.report), transferRowKeys(p.report));
  // Unticking a new-block restraint keeps its block out.
  const key = on.planned.rows.find((r) => r.newBlock && r.row.targetKey === 'node 910').key;
  const less = await planNewBlocks(p.context, p.report, { families: R, untick: [key] });
  assert.equal(less.staged.blocks.length, 8);
  assert.ok(!less.staged.blocks.some((b) => b.node === '910'));
});

test('a restraint with a TAG gets no new block (the engine\'s own refusal is named); the other eight do', async () => {
  // SOURCE: EF-05 step 10 with a TAG on node 910's restraint (block 26, slot 1). Writer 1B never copies a TAG or GUID, so the
  // block E2 would add for 910 could not take its restraint: no block is kept for it (Owner 7 Dec: TAG/GUID still refused).
  const l = text(FILES.ef10).split('\n'); const s = l.indexOf('#$ RESTRANT');
  const base = s + 1 + 25 * 24;
  assert.match(l[base], /^ +910\.000 /);
  l[base + 2] = '           3 ABC'.padEnd(l[base + 2].length);
  const p = await prepared('ef10+tag', 'efs', [l.join('\n'), text(FILES.efs)]);
  const { planned, staged } = await planNewBlocks(p.context, p.report, { families: R });
  assert.equal(staged.blocks.length, 8);
  assert.ok(!staged.blocks.some((b) => b.node === '910'));
  const at910 = [...new Set(planned.rows.filter((r) => r.row.family === 'Restraints' && r.row.targetKey === 'node 910' && r.state !== 'SAME')
    .map((r) => r.state + ' ' + r.reason))];
  assert.equal(at910.length, 1);
  assert.match(at910[0], /^NOT_TRANSFERRED .*RESTRAINT_SLOT_CREATE_SOURCE_RECORD_NOT_QUALIFIED/);
  assert.match(reasonText(at910[0].slice(16)), /it has a TAG or GUID/);
});

test('a new block that would make another add of this transfer unclear is left for the next round', async () => {
  // SOURCE: EF-05 source with a restraint at node 120 too (in a free slot of block 2). TARGET: EF-05 supports-edits, where node
  // 90 is added into block 2 (element 80-90) and node 120 has no block. A block for 120 on element 90-120 would give node 90 two
  // blocks, so the engine could not add node 90: node 120 waits; node 90 is added.
  const f = (row, field, value) => ({ kind: 'SECTION_FIELD', section: 'RESTRANT', row, field, value });
  const st = makeSyntheticPair(text(FILES.efs), [f(28, 0, 120), f(28, 1, 14), f(28, 4, 0.3), f(29, 1, 1)]).text;
  const p = await prepared('efs+120', 'efe', [st, text(FILES.efe)]);
  const { planned, staged } = await planNewBlocks(p.context, p.report, { families: R });
  assert.equal(staged, null);
  const state = (node) => [...new Set(planned.rows.filter((r) => r.row.family === 'Restraints' && r.row.targetKey === 'node ' + node && r.state !== 'SAME')
    .map((r) => r.state + ' ' + (r.reason || '')))];
  assert.deepEqual(state(120), ['NOT_TRANSFERRED ' + NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND]);
  assert.deepEqual(state(90), ['WRITE ']);
  assert.match(reasonText(NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND), /then add this one$/);
});

test('a neighbour E2 refuses does not take the free slot of a new block (review round 1, S1); the next run adds it there', async () => {
  // SOURCE: BM2 source plus restraints at nodes 3130 (a branch: no unique owner) and 3180 (element 3130-3180), in free slots of
  // one block. TARGET: BM2 source. Node 3180 gets a new block on 3130-3180; node 3130 keeps E2's own refusal and is not put
  // into 3180's block in this transfer; the next transfer adds it into that block's next free slot.
  const T = text(FILES.bms), lines = T.split(/\r?\n/), s = lines.indexOf('#$ RESTRANT');
  let e = s + 1; while (!lines[e].startsWith('#$')) e += 1;
  const rows = lines.slice(s + 1, e); let at = -1;
  for (let b = 0; b < rows.length / 24 && at < 0; b += 1) {
    const empty = [0, 1, 2, 3, 4, 5].filter((k) => /^\s*0\.0+\s+0\.0+\s/.test(rows[b * 24 + k * 4]));
    if (empty.length >= 3 && empty.includes(4) && empty.includes(5)) at = b * 24;
  }
  const f = (row, field, value) => ({ kind: 'SECTION_FIELD', section: 'RESTRANT', row, field, value });
  const add = (node, row) => [f(row, 0, node), f(row, 1, 14), f(row, 4, 0.3), f(row + 1, 1, 1)];
  const st = makeSyntheticPair(T, [...add(3130, at + 16), ...add(3180, at + 20)]).text;
  const p = input(st, T, 's.cii', 't.cii');
  const r = await transfer(p);
  assert.deepEqual(failed(r.proof), []);
  assert.deepEqual(r.audit.newBlocks.blocks, [{ node: '3180', pointer: 52, element: '3130-3180', end: 'TO' }]);
  assert.deepEqual(notWritten(r), { 3130: RESTRAINT_BLOCK_APPEND.OWNER_NOT_UNIQUE });
  assert.deepEqual(newBlockNodes(r), ['3180']);
  const again = await transfer(input(st, latin1(r.bytes), 's.cii', 't1.cii'));
  assert.deepEqual([failed(again.proof), addsWritten(again), again.audit.newBlocks], [[], ['3130'], null]);
  assert.deepEqual((await restraintsOf(again.bytes, 'n.cii'))['3130'].map((q) => [q.pointer, q.slot]), [[52, 2]]);
});

// The adds a plan did not write, node -> reason (planNewBlocks' own rows).
const waitingIn = (planned) => Object.fromEntries(planned.rows.filter((x) => x.row.family === 'Restraints' && x.row.property === RESTRAINT_PRESENCE
  && x.slot === 'CREATE' && x.state !== 'WRITE').map((x) => [x.row.targetKey.slice(5), x.reason]));

test('a CONTROL count not in CAESAR II\'s layout: no new block, the rest is still written (review round 1, S2)', async () => {
  // TARGET's CONTROL restraint count left-justified (it reads as 192): E2's plan refuses it; the free-slot adds are written.
  const T = text(FILES.efs), l = T.split('\n'), c = l.indexOf('#$ CONTROL') + 2;
  l[c] = l[c].slice(0, 41) + '192'.padEnd(13) + l[c].slice(54);
  const r = await transfer(input(text(FILES.ef10), l.join('\n'), 's.cii', 't.cii'));
  assert.deepEqual([r.written, failed(r.proof), r.audit.newBlocks, addsWritten(r)], [true, [], null, ['800', '4650']]);
  assert.deepEqual(new Set(Object.values(notWritten(r))), new Set([RESTRAINT_BLOCK_APPEND.CONTROL_LAYOUT]));
  assert.equal(Object.keys(notWritten(r)).length, 9);
});

test('an engine refusal past E2\'s plan lists the adds as not planned; it never stops the transfer (review round 1, S2, N5)', async () => {
  // Here the TARGET document is not its bytes, so E2's writer refuses: no copy, the nine adds are listed.
  const p = await prepared('ef10', 'efs');
  const forged = { ...p.context, targetDocument: { ...p.context.targetDocument, contentSha256: 'a'.repeat(64) } };
  const np = await planNewBlocks(forged, p.report, { families: R });
  assert.equal(np.staged, null);
  assert.deepEqual(new Set(Object.values(waitingIn(np.planned))), new Set([NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NOT_PLANNED]));
  assert.equal(Object.keys(waitingIn(np.planned)).length, 9);
});

test('when the rounds run out, the blocks still open wait for the next transfer (review round 1, N5)', async () => {
  // SOURCE: EF-05 source plus restraints at node 120 (block 2) and node 1500 (block 2). TARGET: EF-05 supports-edits, where
  // node 90 is added into block 2. Round 1: a block for 120 (on 90-120) would give node 90 two blocks, so it is dropped; the
  // block for 1500 needs a second round. With one round both wait; with the default, 1500 gets its block.
  const f = (row, field, value) => ({ kind: 'SECTION_FIELD', section: 'RESTRANT', row, field, value });
  const st = makeSyntheticPair(text(FILES.efs), [f(28, 0, 120), f(28, 1, 14), f(28, 4, 0.3), f(29, 1, 1),
    f(32, 0, 1500), f(32, 1, 14), f(32, 4, 0.3), f(33, 1, 1)]).text;
  const p = await prepared('efs+120+1500', 'efe', [st, text(FILES.efe)]);
  const one = await planNewBlocks(p.context, p.report, { families: R, newBlockRounds: 1 });
  assert.equal(one.staged, null);
  assert.deepEqual(waitingIn(one.planned), { 120: NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND, 1500: NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND });
  const six = await planNewBlocks(p.context, p.report, { families: R });
  assert.deepEqual([six.staged.blocks.map((b) => b.node + '@' + b.pointer), waitingIn(six.planned)],
    [['1500@193'], { 120: NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND }]);
});

test('proof: E2\'s changes must give exactly the copy, the new restraints must sit in their new blocks, both validators must pass', async () => {
  const p = await prepared('efe', 'efs');
  const { context, planned, staged } = await planNewBlocks(p.context, p.report, { families: R });
  const written = await writeTransfer(context, planned, staged.bytes, {}, staged);
  const prove = (o = {}) => proveTransfer({ context: p.context, report: p.report, planned, written, sourceBytes: p.sb.slice(), targetBytes: p.tb.slice(), staged, ...o });
  assert.deepEqual(failed(await prove()), []);
  const e2 = written.audit.changes.filter((c) => c.rule === NEW_BLOCK_RULE);
  assert.deepEqual(e2.map((c) => [c.section, c.field]), [['CONTROL', 'CONTROL_RESTRAINT_BLOCK_COUNT'], ['ELEMENTS', 'ELEMENT_RESTRAINT_POINTER'],
    ['RESTRANT', 'RESTRAINT_BLOCKS_APPENDED']]);
  assert.ok(e2.every((c) => c.rows.length === 6 && c.operations.length === 1));   // node 240's six rows, its one slot operation
  // An audited E2 change that is not what was written.
  const swap = (change) => ({ ...written, audit: { ...written.audit, changes: written.audit.changes.map((c) => (c === e2[2] ? change(c) : c)) } });
  const tampered = await prove({ written: swap((c) => ({ ...c, after: c.after.replace('0.000000', '9.000000') })) });
  assert.deepEqual(failed(tampered), ['bytes']);
  assert.match(checkText(tampered, 'bytes'), /NOT as audited/);
  // An E2 change of a kind E2 never writes, though its bytes match.
  const otherKind = await prove({ written: swap((c) => ({ ...c, field: 'ELEMENT_FIELD' })) });
  assert.deepEqual(failed(otherKind), ['bytes']);
  // An E2 change no ticked row owns.
  assert.deepEqual(failed(await prove({ written: swap((c) => ({ ...c, rows: [] })) })), ['owners']);
  // Without the copy, E2's changes are not proved.
  assert.ok(failed(await prove({ staged: null })).includes('bytes'));
  // The restraint in another block than planned.
  const elsewhere = await prove({ planned: { ...planned, newBlocks: planned.newBlocks.map((b) => ({ ...b, pointer: 194 })) } });
  assert.deepEqual(failed(elsewhere), ['reread']);
  assert.match(checkText(elsewhere, 'reread'), /node 240 not in block 194, new block pointers 193$/);
  // (review round 1, N2) The proof runs E2's validator again on the copy: a carried status is not taken.
  assert.deepEqual(failed(await prove({ staged: { ...staged, validation: { status: 'FAIL', failures: ['x'] } } })), []);
  // A copy whose sha is not E2's.
  const otherSha = await prove({ staged: { ...staged, append: { ...staged.append, sha256: 'a'.repeat(64) } } });
  assert.deepEqual(failed(otherSha), ['validators']);
  assert.match(checkText(otherSha, 'validators'), /new-block validator \(run again on the copy\): FAIL, copy sha not as audited$/);
  // A stray byte put into the copy, the new file and the audit (labelled as E2's CONTROL change, the copy's sha forged too):
  // E2's own validator, run again, and the count of E2's changes both refuse it.
  const tt = latin1(p.tb), at = tt.indexOf('Source: AVEVA PSI') + 'Source: AVEVA PS'.length;
  const poke = (b) => { const c = b.slice(); c[at] = 'X'.charCodeAt(0); return c; };
  const copy2 = poke(staged.bytes), out2 = poke(written.bytes), copySha = sha(copy2), outSha = sha(out2);
  const stray = { ...e2[0], byteStart: at, byteEnd: at + 1, before: 'I', after: 'X' };
  const forged = await prove({ staged: { ...staged, bytes: copy2, append: { ...staged.append, sha256: copySha } },
    written: { ...written, bytes: out2, sha256: outSha, audit: { ...written.audit, output: { ...written.audit.output, sha256: outSha },
      newBlocks: { ...written.audit.newBlocks, copySha256: copySha }, changes: [stray, ...written.audit.changes] } } });
  assert.deepEqual(failed(forged), ['bytes', 'validators']);
  assert.match(checkText(forged, 'validators'), /new-block validator \(run again on the copy\): FAIL$/);
  // The slots are written into the copy only.
  await assert.rejects(writeTransfer(context, planned, p.tb, {}, staged), /CIIFR_M4C_STAGED_COPY_REQUIRED/);
});

test('words: every new-block refusal in words; the result names each new block; the served screen copy is the same file', async () => {
  for (const code of [...Object.values(RESTRAINT_BLOCK_APPEND), NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND, NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NOT_PLANNED]) {
    assert.ok(REASON_TEXT[code], code);
  }
  assert.doesNotMatch(REASON_TEXT[NO_SINGLE_BLOCK], /later/);
  const P = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';
  assert.equal(sha(readFileSync(new URL(P, root))), sha(readFileSync(new URL('docs/' + P, root))));
  // Close M4 (U3): the result line comes from structuralResultLines.
  const { structuralResultLines } = await import('../' + P);
  assert.deepEqual(structuralResultLines({ rows: [], audit: { newBlocks: { blocks: [{ node: 240, element: '230-240', pointer: 7 }] } } }),
    ['New restraint block(s): node 240 on element 230-240 (block 7)']);
});
