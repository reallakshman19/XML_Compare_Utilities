// Engine change E2 (CIIFR M4c, Owner approval 7 Dec 2026): Writer 2 restraint block APPEND, its plan, physical write and
// separate validator, on the public EF-05 file (CII v11, 616 elements, 192 restraint blocks). The new blocks are empty: the
// restraint values are written later by Writer 1B (covered by the M4c transfer tests). The delete path's CREATE blocker stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';
import { buildCiiWriter2RestraintBlockAppendPlan, RESTRAINT_BLOCK_APPEND, CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY,
  cleanEmptySlotRows } from '../tabs/cii-workspace/cii-workspace-writer2-restraint-block-append-plan.js';
import { applyCiiWriter2RestraintBlockAppend, _test as W } from '../tabs/cii-workspace/cii-workspace-writer2-restraint-block-append-write.js';
import { validateCiiWriter2RestraintBlockAppend } from '../tabs/cii-workspace/cii-workspace-writer2-restraint-block-append-validation.js';
import { CII_WRITER_2_RESTRAINT_CREATE_BLOCKER } from '../tabs/cii-workspace/cii-workspace-writer2-restraint-delete-compaction-plan.js';
import { sha256CiiByteString } from '../tabs/cii-workspace/cii-workspace-byte-sha256.js';

const EF05 = readFileSync(new URL('../fixtures/uxml-v2-transfer/EF05/source.cii', import.meta.url), 'latin1');
const bytesOf = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const intake = (t) => intakeCiiWorkspaceDocument(bytesOf(t), 't.cii', { side: 'TARGET' });
// The nine EF-05 step 10 restraints EF-05 source has no block for (M4 survey, D:/t/m4c-measure/probe-need.out).
const NINE = ['910', '1500', '2110', '2710', '4760', '5990', '6650', '7020', '7700'];
const B = RESTRAINT_BLOCK_APPEND;
const restrantRows = (t) => { const l = t.split('\n'); const s = l.indexOf('#$ RESTRANT'); let e = s + 1; while (!l[e].startsWith('#$')) e += 1; return l.slice(s + 1, e); };
const controlRow2 = (t) => t.split('\n')[t.split('\n').indexOf('#$ CONTROL') + 2];
let target;
const doc = async () => (target ||= await intake(EF05));

test('plan: one empty block per node, on the element whose TO node it is, numbered after the last block in element order', async () => {
  const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: await doc(), targetNodes: [...NINE].reverse() });
  assert.equal(plan.ready, true);
  assert.equal(plan.policy, CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY);
  assert.deepEqual([plan.blockCountBefore, plan.blockCountAfter, plan.controlCountBefore, plan.controlCountAfter], [192, 201, 192, 201]);
  assert.deepEqual(plan.blocks.map((b) => [b.targetNode, b.end, b.owner.from + '-' + b.owner.to, b.pointer]), [
    ['910', 'TO', '909-910', 193], ['1500', 'TO', '1499-1500', 194], ['2110', 'TO', '2109-2110', 195], ['2710', 'TO', '2709-2710', 196],
    ['4760', 'TO', '4759-4760', 197], ['5990', 'TO', '5989-5990', 198], ['6650', 'TO', '6649-6650', 199], ['7020', 'TO', '7019-7020', 200],
    ['7700', 'TO', '7699-7700', 201]]);
  // The template is TARGET's own first clean empty slot, its exact bytes (3DC writes its stiffness 1.751270E+12), six times.
  assert.deepEqual([plan.template.pointer, plan.template.slot], [1, 2]);
  assert.equal(plan.blockBytes, restrantRows(EF05).slice(4, 8).map((r) => r + '\n').join('').repeat(6));
  assert.match(plan.blockBytes, /^ {7}0\.000000 {5}0\.000000 1\.751270E\+12/);
});

test('plan: each refusal has its own code; a node next to a block of this append waits for the next round', async () => {
  const d = await doc();
  const refused = (nodes) => Object.fromEntries(buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: d, targetNodes: nodes })
    .refused.map((r) => [r.targetNode, r.blockers]));
  // Node 90: its element 80-90 (its TO owner) has block 2, and node 90 has a record there.
  assert.deepEqual(refused(['90'])['90'], [B.NODE_HAS_BLOCK, B.NODE_HAS_RECORD, B.OWNER_HAS_BLOCK]);
  assert.deepEqual(refused(['999999'])['999999'], [B.NODE_INVALID, B.OWNER_NOT_UNIQUE]);
  assert.deepEqual(refused(['x'])['x'], [B.NODE_INVALID, B.OWNER_NOT_UNIQUE]);
  // A branch: a node where two elements end (found on the file, never hard-coded).
  const els = Object.values(d.auxiliaryEvidence.elements);
  const branch = [...new Set(els.map((e) => String(e.to)))].find((n) => els.filter((e) => String(e.to) === n).length > 1
    && els.every((e) => (String(e.from) !== n && String(e.to) !== n) || !Number(e.pointers.restraint)));
  if (branch) assert.ok(refused([branch])[branch].includes(B.OWNER_NOT_UNIQUE), branch);
  // 909 and 910 are the two ends of element 909-910: 909 (first) takes block 193 on element 900-909; 910 would sit on 909-910.
  const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: d, targetNodes: ['910', '909'] });
  assert.deepEqual(plan.blocks.map((b) => [b.targetNode, b.owner.from + '-' + b.owner.to]), [['909', '900-909']]);
  assert.deepEqual(plan.refused, [{ targetNode: '910', blockers: [B.NEXT_TO_ANOTHER_NEW_BLOCK] }]);
  // New block numbers follow element order, not node numbers: node 39 (element 1) before node 10 (element 48).
  assert.deepEqual(buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: d, targetNodes: ['10', '39'] }).blocks
    .map((b) => [b.targetNode, b.owner.parsedElementIndex, b.pointer]), [['39', 1, 193], ['10', 48, 194]]);
  // Nothing to append is not ready.
  assert.equal(buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: d, targetNodes: ['90'] }).ready, false);
});

test('plan: whole-file refusals: not v11, CONTROL count not the RESTRANT block count', async () => {
  const v14 = await intake(EF05.replace('5.00000      11.0000', '5.00000      14.0000'));
  assert.ok(buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: v14, targetNodes: NINE }).blockers.includes(B.V11_REQUIRED));
  const row2 = controlRow2(EF05);
  const wrongCount = await intake(EF05.replace(row2, row2.slice(0, 41) + '191'.padStart(13) + row2.slice(54)));
  const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: wrongCount, targetNodes: NINE });
  assert.deepEqual([plan.ready, plan.blockers.includes(B.CONTROL_MISMATCH), plan.blocks.length], [false, true, 0]);
  assert.ok(plan.refused.every((r) => r.blockers.includes(B.CONTROL_MISMATCH)));
  assert.throws(() => applyCiiWriter2RestraintBlockAppend({ targetDocument: wrongCount, targetNodes: NINE }), /CII_WRITER_2_RESTRAINT_APPEND_BLOCKED/);
  // A slot with a TAG is not a clean empty slot (never copied as the template).
  assert.equal(cleanEmptySlotRows(restrantRows(EF05).slice(4, 8)), true);
  assert.equal(cleanEmptySlotRows([...restrantRows(EF05).slice(4, 6), '           3 ABC', restrantRows(EF05)[7]]), false);
  assert.equal(cleanEmptySlotRows(restrantRows(EF05).slice(0, 4)), false);   // slot 1 holds node 50
});

test('write: CONTROL 192 -> 201, nine pointers 0 -> 193..201, 216 rows after the last block; nothing else; validator PASS', async () => {
  const d = await doc();
  const result = applyCiiWriter2RestraintBlockAppend({ targetDocument: d, targetNodes: NINE });
  const after = Buffer.from(result.bytes).toString('latin1');
  assert.deepEqual(result.mutations.map((m) => m.kind), ['CONTROL_RESTRAINT_BLOCK_COUNT', ...NINE.map(() => 'ELEMENT_RESTRAINT_POINTER'), 'RESTRAINT_BLOCKS_APPENDED']);
  assert.equal(result.byteLengthAfter - result.byteLengthBefore, result.plan.blockBytes.length * 9);
  assert.equal(controlRow2(after).slice(41, 54), '          201');
  assert.equal(controlRow2(EF05).slice(41, 54), '          192');
  assert.equal(restrantRows(after).length, restrantRows(EF05).length + 216);
  assert.deepEqual(restrantRows(after).slice(0, 192 * 24), restrantRows(EF05));
  // Rebuilt independently: TARGET with those three kinds of change gives exactly the new file.
  let expected = EF05;
  const lines = expected.split('\n');
  const el = lines.indexOf('#$ ELEMENTS');
  const reread = await intake(after);
  for (const e of Object.values(d.auxiliaryEvidence.elements)) {
    const want = result.plan.blocks.find((b) => b.owner.parsedElementIndex === Number(e.parsedElementIndex));
    assert.equal(Number(reread.auxiliaryEvidence.elements[e.parsedElementIndex].pointers.restraint || 0), want ? want.pointer : Number(e.pointers.restraint || 0));
    if (want) { const i = el + 1 + Number(e.parsedElementIndex) * 15 + 12; lines[i] = lines[i].slice(0, 41) + String(want.pointer).padStart(13) + lines[i].slice(54); }
  }
  const c = lines.indexOf('#$ CONTROL') + 2; lines[c] = lines[c].slice(0, 41) + '201'.padStart(13) + lines[c].slice(54);
  const next = lines.findIndex((l, i) => i > lines.indexOf('#$ RESTRANT') && l.startsWith('#$'));
  lines.splice(next, 0, ...result.plan.blockBytes.repeat(9).split('\n').slice(0, -1));
  expected = lines.join('\n');
  assert.equal(after, expected);
  assert.equal(result.sha256, sha256CiiByteString(after));
  // The new blocks hold no restraint: the intake's counts and records are as before.
  assert.deepEqual([reread.summary.restraintNodeCount, reread.summary.restraintRecordCount], [192, 192]);
  const v = validateCiiWriter2RestraintBlockAppend({ before: d, after: reread, writerResult: result });
  assert.deepEqual([v.status, v.failures, v.blocks, v.rowsAdded], ['PASS', [], 9, 216]);
});

test('write: a TARGET whose bytes are not its intake\'s is refused; the delete path still refuses every new block', async () => {
  const d = await doc();
  assert.throws(() => applyCiiWriter2RestraintBlockAppend({ targetDocument: { ...d, contentSha256: 'a'.repeat(64) }, targetNodes: NINE }),
    /TARGET0_SHA256_MISMATCH/);
  assert.equal(CII_WRITER_2_RESTRAINT_CREATE_BLOCKER, 'WRITER_2_RESTRAINT_BLOCK_CREATE_ALLOCATION_NOT_QUALIFIED');
  // A CONTROL count that reads as 192 but is not in the field's own layout (left-justified, zero-padded) is refused by the plan
  // (review round 1, S2), so the writer never overwrites it.
  const row2 = controlRow2(EF05);
  for (const field of ['192'.padEnd(13), '0000000000192']) {
    const odd = await intake(EF05.replace(row2, row2.slice(0, 41) + field + row2.slice(54)));
    const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: odd, targetNodes: NINE });
    assert.deepEqual([plan.ready, plan.blockers], [false, [B.CONTROL_LAYOUT]], field);
    assert.throws(() => applyCiiWriter2RestraintBlockAppend({ targetDocument: odd, targetNodes: NINE }), /APPEND_BLOCKED:RESTRAINT_BLOCK_APPEND_CONTROL_COUNT_NOT_RIGHT_JUSTIFIED/);
    // The writer's own preimage check still refuses a plan that does not hold on these bytes.
    const good = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: await doc(), targetNodes: NINE });
    assert.throws(() => W.controlChange(odd, good), /CONTROL_PREIMAGE_MISMATCH/);
  }
});

test('validator: blind to the writer, it names a moved old block, a wrong pointer, a wrong count, a stray byte, a non-template row', async () => {
  const d = await doc();
  const result = applyCiiWriter2RestraintBlockAppend({ targetDocument: d, targetNodes: NINE });
  const good = Buffer.from(result.bytes).toString('latin1');
  const check = async (text) => {
    const after = await intake(text);
    return validateCiiWriter2RestraintBlockAppend({ before: d, after, writerResult: { ...result, sha256: after.contentSha256 } });
  };
  const swapRows = (t, a, b) => { const r = restrantRows(t); const l = t.split('\n'); const s = l.indexOf('#$ RESTRANT') + 1;
    [l[s + a], l[s + b]] = [r[b], r[a]]; return l.join('\n'); };
  const cases = [
    ['old block moved', swapRows(good, 0, 24), /RESTRANT row 1 changed/],
    ['pointer 193 -> 194', (() => { const l = good.split('\n'); const i = l.indexOf('#$ ELEMENTS') + 1 + 68 * 15 + 12; l[i] = l[i].slice(0, 41) + '194'.padStart(13) + l[i].slice(54); return l.join('\n'); })(),
      /field 4 0 -> 194, planned 193/],
    ['CONTROL 200', good.replace(controlRow2(good), controlRow2(good).slice(0, 41) + '200'.padStart(13) + controlRow2(good).slice(54)), /field 4 192 -> 200, planned 201/],
    ['stray byte in ELEMENTS', (() => { const l = good.split('\n'); const i = l.indexOf('#$ ELEMENTS') + 1; l[i] = l[i].slice(0, 10) + '9' + l[i].slice(11); return l.join('\n'); })(),
      /line \d+ changed/],
    ['RESTRANT marker line (review round 1, N1)', good.replace('#$ RESTRANT\n', '#$ RESTRANT  \n'), /RESTRANT marker line changed/],
    ['new row not the template', (() => { const l = good.split('\n'); const i = l.indexOf('#$ RESTRANT') + 1 + 192 * 24 + 1; l[i] = l[i].replace('0.000000', '1.000000'); return l.join('\n'); })(),
      /new RESTRANT row \d+ is not the empty-slot template/],
  ];
  for (const [name, text, why] of cases) {
    const v = await check(text);
    assert.equal(v.status, 'FAIL', name);
    assert.ok(v.failures.some((f) => why.test(f)), name + ': ' + v.failures.join(' | '));
  }
  // The writer's own sha must be the new file's.
  const v = validateCiiWriter2RestraintBlockAppend({ before: d, after: await intake(good), writerResult: { ...result, sha256: 'b'.repeat(64) } });
  assert.deepEqual(v.failures, ['new file sha256 is not the writer\'s']);
});
