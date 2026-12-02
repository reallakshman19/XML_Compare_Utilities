// Short drop + end join as UXML stages (Owner 2 Dec 2026, road map "J plan"): elements <= 6 mm dropped (supports to
// the node before), then a loose end joins the one node within 7 mm, measured as the straight-line (SRSS) distance.
// EF-05: the 6 joints step 10 leaves cut (10070/3150 ...) are joined; the 4 joins the engine makes today come out the
// same (3080 -> 10060 ...). Checked against the CII engine itself on 6 models (J plan log, 2 Dec 2026).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {applyDelta, canonicalJson, sealDocument, sha256Hex, undoDelta} from '../uxml/v2/UxmlV2Kernel.js';
import {readPsi116V2} from '../uxml/v2/UxmlV2Psi116Reader.js';
import {writePsi116FromUxmlV2} from '../uxml/v2/UxmlV2Psi116Writer.js';
import {planShortDrop} from '../uxml/v2/topology/ShortDropStage.js';
import {dropAndJoin, planEndJoin} from '../uxml/v2/topology/EndJoinStage.js';

const read = text => readPsi116V2(text, {fileSha256: sha256Hex(text)});
const NS = ' xmlns="http://aveva.com/pipeStress116.xsd"';
const restraint = type => `<Restraint>\n<Type>${type}</Type>\n<Stiffness>1.0E+12</Stiffness>\n</Restraint>\n`;
/** A node: [number, x, y, z, supports?]. */
const node = ([n, x, y, z, sup = []]) => `<Node>\n<NodeNumber>${n}</NodeNumber>\n<ComponentType>PIPE</ComponentType>\n`
  + `<Position>${x} ${y} ${z}</Position>\n${sup.map(restraint).join('')}</Node>\n`;
const branch = (name, nodes) => `<Branch>\n<Branchname>/T/${name}</Branchname>\n${nodes.map(node).join('')}</Branch>\n`;
const xmlOf = branches => `<?xml version="1.0"?>\n<PipeStressExport${NS}>\n<Pipe>\n`
  + branches.map(([name, nodes]) => branch(name, nodes)).join('') + '</Pipe>\n</PipeStressExport>\n';
/** Elements and supports as the engine sees them: numbered nodes in branch order. */
function engineView(doc) {
  const els = [], sup = {};
  for (const p of doc.pipelines) {
    const nodes = p.components.filter(c => c.values.NodeNumber.v > 0);
    nodes.slice(1).forEach((c, i) => els.push(`${nodes[i].values.NodeNumber.v}-${c.values.NodeNumber.v}`));
    for (const c of nodes) if (c.restraints.length) {
      const n = c.values.NodeNumber.v, list = c.restraints.map(r => r.values.Type.v).join(',');
      assert.ok(!sup[n] || sup[n] === list, `node ${n}: one support list (the engine refuses two different ones)`);
      sup[n] = list;
    }
  }
  return {els: els.sort(), sup};
}
const opsOf = out => out.deltas.reduce((n, d) => n + d.ops.length, 0);
/** Every case: written, read back and run again with the same settings changes nothing (review of PR 329). */
const run = (branches, settings) => {
  const out = dropAndJoin(read(xmlOf(branches)), settings);
  const xml = writePsi116FromUxmlV2(out.uxml).text;
  assert.equal(opsOf(dropAndJoin(read(xml), settings)), 0, 'a second run changes nothing');
  return {...out, view: engineView(out.uxml), xml};
};
/** Every delta replays from the input, and its undo gives back exactly the document before it (supports too). */
function assertUndoes(out, input) {
  let doc = input;
  for (const delta of out.deltas) {
    const next = applyDelta(doc, delta);
    assert.equal(canonicalJson(undoDelta(next, delta).uxml.pipelines), canonicalJson(doc.pipelines), `undo of ${delta.stage}`);
    doc = next;
  }
  assert.equal(doc.revision.id, out.uxml.revision.id, 'the deltas replay to the result');
}

// EF-05's case in small: branch A ends 10 -> 20 (flange, 86 mm) -> 30 (3 mm tail, ConnectionType BRAN) and 30 is
// the first node of branch B. Without the drop, A and B share node 30 and nothing is loose.
const EF05_LIKE = [['A', [[5, 0, -500, 0], [10, 0, 0, 0], [20, 0, 86, 0], [30, 0, 89, 0]]],
  ['B', [[30, 0, 89, 0], [40, 0, 389, 0], [50, 300, 389, 0]]], ['C', [[50, 300, 389, 0], [5, 0, -500, 0]]]];

test('EF-05 shape: the 3 mm tail is dropped, then the loose flange end joins the next branch\'s node', () => {
  const tail = JSON.parse(JSON.stringify(EF05_LIKE));
  tail[0][1][3] = [31, 0, 89, 0]; // the tail node numbered apart: as the engine's drop leaves it, 20 is loose 3 mm from 30
  const out = run(tail);
  assert.deepEqual(out.dropped.map(d => [d.NodeNumber, d.into, d.lengthMm]), [[31, 20, 3]]);
  assert.deepEqual(out.joined.map(j => [j.from, j.into, j.distanceMm, j.rule]), [[20, 30, 3, 'unique']]);
  assert.deepEqual(out.view.els, ['10-30', '30-40', '40-50', '5-10', '50-5']);
  const flange = out.uxml.pipelines[0].components[2];
  assert.equal(flange.values.Position.v, '0 89 0', 'the joined end takes the target\'s position (element 10-30 is 89 mm)');
  assert.equal(applyDelta(read(xmlOf(tail)), out.deltas[0]).revision.id, out.deltas[1].base, 'the drop replays');
  assert.equal(out.xml.match(/<NodeNumber>30<\/NodeNumber>/g).length, 2, 'written: branch A now ends at 30');
  assert.doesNotMatch(out.xml, /<NodeNumber>(20|31)<\/NodeNumber>/);
  const again = dropAndJoin(read(out.xml));
  assert.equal(again.deltas[0].ops.length + again.deltas[1].ops.length, 0, 'a second run changes nothing');
});

test('EF-05 (step 10 engine input): the 6 cut joints joined, the engine\'s own 4 island joins the same', () => {
  const text = readFileSync('fixtures/uxml-v2-supports/oracle/EF05/xml/04-mds-closure.xml', 'utf8');
  const out = dropAndJoin(read(text));
  assert.equal(out.dropped.length, 162);
  assert.deepEqual(out.joined.map(j => `${j.from}>${j.into}`), ['3080>10060', '10040>4200', '10050>4300', '10100>3360',
    '10010>4020', '10020>4080', '10030>4140', '10070>3150', '10080>3220', '10090>3290']);
  assert.ok(out.joined.every(j => j.distanceMm === 3 && j.rule === 'unique'));
  assert.deepEqual(out.listed, []);
  const view = engineView(out.uxml);
  for (const el of ['7490-3150', '7510-3220', '7530-3290', '5060-4020', '5650-4080', '6290-4140']) assert.ok(view.els.includes(el), el);
});

test('the tolerance is the straight-line 3D distance, never per axis: 6.9 joins, 7.1 not, exactly 7 joins', () => {
  const pair = (dx, dy, dz) => [['A', [[1, -1000, 0, 0], [2, 0, 0, 0]]], ['B', [[3, dx, dy, dz], [4, dx + 1000, dy, dz]]]];
  const joins = settings => (...d) => run(pair(...d), settings).joined.length;
  const at7 = joins();
  assert.equal(at7(6.9, 0, 0), 1);
  assert.equal(at7(7.1, 0, 0), 0);
  assert.equal(at7(7, 0, 0), 1);
  assert.equal(at7(5, 5, 0), 0, '(5, 5, 0) is 7.07 mm: not joined (every axis is under 7)');
  assert.equal(at7(4, 4, 0), 1, '(4, 4, 0) is 5.66 mm: joined');
  assert.equal(at7(4, 4, 4), 1, '(4, 4, 4) is 6.93 mm: joined');
  assert.equal(joins({endJoinMm: 10})(5, 5, 5), 1, 'the setting is honoured: 8.66 mm joins at 10');
  assert.equal(joins({endJoinMm: null})(1, 0, 0), 0, 'null = off');
  assert.throws(() => run(pair(1, 0, 0), {endJoinMm: '7'}), e => e.code === 'UXML_TOLERANCE_SETTING_INVALID');
});

test('the short drop: <= shortDropMm (SRSS) from the kept node before; supports go to that node; setting honoured', () => {
  const b = [['A', [[1, 0, 0, 0], [2, 3, 4, 0, ['+Y']], [3, 6, 0, 0, ['+Y', 'X']], [4, 1000, 0, 0]]]];
  const out = run(b);
  assert.deepEqual(out.dropped.map(d => [d.NodeNumber, d.into, d.lengthMm]), [[2, 1, 5], [3, 1, 6]],
    '2 is 5 mm from 1; 3 is 6 mm from 1 (the kept node), not from the dropped 2');
  assert.deepEqual(out.view.els, ['1-4']);
  assert.equal(out.view.sup[1], '+Y,X', 'supports moved to the kept node, each once');
  assertUndoes(out, read(xmlOf(b)));
  assert.deepEqual(planShortDrop(read(xmlOf(b)), {shortDropMm: 5.5}).map(d => d.number), [2], 'at 5.5 mm only 2');
  assert.deepEqual(planShortDrop(read(xmlOf(b)), {shortDropMm: null}), [], 'null = off');
  const all = [['A', [[1, 0, 0, 0], [2, 1, 0, 0], [3, 2, 0, 0]]]];
  assert.deepEqual(run(all).dropped, [], 'a branch the drop would empty is left as it is (as the engine does)');
  const unnumbered = [['A', [[1, 0, 0, 0], [-1, 2, 0, 0], [2, 100, 0, 0]]]];
  assert.deepEqual(run(unnumbered).dropped, [], 'unnumbered nodes are not CAESAR II nodes: never measured or dropped');
  // Node 1 is also in branch C: both copies get the same merged list (the engine refuses two lists for one number).
  const shared = [['A', [[1, 0, 0, 0, ['X']], [2, 3, 0, 0, ['+Y']], [3, 1000, 0, 0]]], ['C', [[4, 0, -1000, 0], [1, 0, 0, 0, ['X']]]]];
  const both = run(shared);
  const lists = both.uxml.pipelines.flatMap(p => p.components).filter(c => c.values.NodeNumber.v === 1)
    .map(c => c.restraints.map(r => r.values.Type.v).join(','));
  assert.deepEqual(lists, ['X,+Y', 'X,+Y']);
  assertUndoes(both, read(xmlOf(shared)));
});

test('the short drop keeps and lists a locked node; content between nodes is refused, never lost', () => {
  const b = [['A', [[1, 0, 0, 0, ['X']], [2, 3, 4, 0, ['+Y']], [3, 1000, 0, 0]]]];
  const doc = read(xmlOf(b));
  doc.pipelines[0].components[1].values.NodeNumber.lock = {by: 'transfer'};
  const listed = [];
  assert.deepEqual([planShortDrop(doc, {}, listed), listed.map(l => [l.node, l.into, l.reason])], [[], [[2, 1, 'locked']]]);
  const kept = read(xmlOf(b));
  kept.pipelines[0].components[0].restraints[0].values.Type.lock = {by: 'transfer'};
  const out = dropAndJoin(sealDocument(kept) ?? kept);
  assert.deepEqual([out.dropped, out.listed.map(l => [l.node, l.reason])], [[], [[2, 'locked']]],
    'its support would change node 1, whose support is locked');
  const gap = xmlOf(b).replace('</Node>\n<Node>', '</Node>\n<!-- kept note -->\n<Node>');
  assert.match(gap, /kept note/);
  assert.throws(() => dropAndJoin(read(gap)), e => e.code === 'UXML_SHORT_DROP_GAP_CONTENT');
});

test('an ambiguous end is listed, never guessed; the mutual nearest with a 1 mm lead joins', () => {
  const end = [1, -1000, 0, 0], loose = [2, 0, 0, 0];
  const two = (d1, d2) => [['A', [end, loose]], ['B', [[3, d1, 0, 0], [4, d1, 1000, 0]]], ['C', [[5, -d2, 0, 0], [6, -d2, -1000, 0]]]];
  const near = run(two(2, 2.5)); // 2 sees 3 at 2 mm and 5 at 2.5 mm: no clear partner, from either side
  assert.deepEqual(near.joined, []);
  assert.deepEqual(near.listed.map(l => [l.node, l.reason]), [[2, 'ambiguous'], [3, 'ambiguous'], [5, 'ambiguous']]);
  assert.deepEqual(near.listed[0].candidates, [{number: 3, distanceMm: 2}, {number: 5, distanceMm: 2.5}]);
  assert.equal(near.deltas[1].ops.length, 0);
  // 3 is 1.5 mm nearer than 5, from both sides. Three separate branches: as in the engine's island join, the node
  // outside the main (first largest) island takes the other's number. 5 saw 2 and 3; once 3 is 2, 5 sees only 2
  // (3.5 mm), so the second round joins it: the result is settled.
  assert.deepEqual(run(two(2, 3.5)).joined.map(j => [j.from, j.into, j.rule, j.round]),
    [[3, 2, 'mutual-nearest', 1], [5, 2, 'unique', 2]]);
});

test('a join that clears an ambiguous end: the next round joins it, so a second run changes nothing', () => {
  // 22 sees 32 at 4 mm and 12 at 4.5 mm: ambiguous. Round 1 joins 12 to 2 (3 mm); then 22 sees only 32.
  const b = [['M', [[1, -1000, 0, 0], [2, -3, 0, 0], [3, -3, -1000, 0], [4, -3, -2000, 0], [5, -3, -3000, 0]]],
    ['A', [[11, 0, 0, 1000], [12, 0, 0, 0]]], ['B', [[21, 1004.5, 0, 0], [22, 4.5, 0, 0]]],
    ['T', [[31, 4.5, 1004, 0], [32, 4.5, 4, 0], [33, 4.5, 4, -1000]]]];
  assert.deepEqual(planEndJoin(read(xmlOf(b))).listed.map(l => [l.node, l.reason]), [[22, 'ambiguous']]);
  const out = run(b);
  assert.deepEqual(out.joined.map(j => [j.from, j.into, j.round]), [[12, 2, 1], [22, 32, 2]]);
  assert.equal(out.deltas.length, 3, 'short drop, end join round 1, round 2');
  assert.deepEqual(out.listed, []);
});

test('never a zero-length or a repeated element, measured after the joins before it', () => {
  // 40 joins 20 first; 50 would then join 20 too, and element 40-50 would become 20-20.
  const loop = [['M', [[10, -1000, 0, 0], [20, 0, 0, 0], [30, 0, 0, -1000]]], ['S', [[40, 6.5, 0, 0], [50, 0, 6.5, 0]]]];
  assert.deepEqual(planEndJoin(read(xmlOf(loop))).listed.map(l => [l.node, l.reason]), [[50, 'zero-length']]);
  const out = run(loop);
  assert.deepEqual(out.joined.map(j => [j.from, j.into]), [[40, 20]]);
  assert.ok(out.view.els.every(e => e.split('-')[0] !== e.split('-')[1]), out.view.els.join(' '));
  // 5 would join 3, and S's element 2-5 would become 2-3, which M already has.
  const twice = [['M', [[1, -1000, 0, 0], [2, 0, 0, 0], [3, 0, 100, 0], [4, 0, 1100, 0]]], ['S', [[2, 0, 0, 0], [5, 3, 99, 0]]]];
  const held = run(twice);
  assert.deepEqual([held.joined, held.listed.map(l => [l.node, l.reason])], [[], [[5, 'duplicate-element']]]);
  // 60 joins 10 first (5 mm), so 70's element 60-70 starts at 10 now: 70 -> 40 would make 10-40 only 5 mm long
  // (measured from 60's old place it would be 10 mm).
  const moved = [['M', [[1, -1000, 0, 0], [10, 0, 0, 0], [20, 0, -1000, 0]]],
    ['N', [[20, 0, -1000, 0], [30, 1000, -1000, 0], [40, 5, 0, 0], [50, 5, 0, 1000]]], ['S', [[60, -5, 0, 0], [70, 5, 6, 0]]]];
  const kept = run(moved);
  assert.deepEqual([kept.joined.map(j => [j.from, j.into]), kept.listed.map(l => [l.node, l.reason])],
    [[[60, 10]], [[70, 'short-element']]]);
});

test('an end whose target was already renamed by an earlier join is listed (already-joined)', () => {
  // 2 and 3 (main island) each see only 12 (mid node of a smaller island). The island join renames 12 to 2 first;
  // 3 -> 12 would then point at a number that is gone.
  const b = [['M', [[2, 0, 0, 0], [1, -500, 0, 0], [5, -500, 500, 0], [3, 0, 10, 0]]],
    ['I', [[11, 0, 5, 1000], [12, 0, 5, 0], [13, 1000, 5, 0]]]];
  const plan = planEndJoin(read(xmlOf(b)));
  assert.deepEqual(plan.joins.map(j => [j.from, j.into]), [[12, 2]]);
  assert.deepEqual(plan.listed.map(l => [l.node, l.reason]), [[3, 'already-joined']]);
  assert.deepEqual(run(b).joined.map(j => [j.from, j.into]), [[12, 2]]);
});

test('never the two ends of one element; never across Mode B sources; never a locked node; never a new short element', () => {
  assert.deepEqual(run([['A', [[1, 0, 0, 0], [2, 6.5, 0, 0]]]]).joined, [], 'a 6.5 mm element keeps both its ends');
  const pair = [['A', [[1, -1000, 0, 0], [2, 0, 0, 0]]], ['B', [[300, 3, 0, 0], [400, 1003, 0, 0]]]];
  const modeB = {sources: [{sourceId: 'S1', minNode: 1, maxNode: 99}, {sourceId: 'S2', minNode: 100, maxNode: 999}]};
  assert.deepEqual(run(pair, {modeB}).listed.map(l => l.reason), ['cross-source']);
  assert.equal(run(pair, {modeB: {sources: [{sourceId: 'S1', minNode: 1, maxNode: 999}]}}).joined.length, 1);
  // 2 (end of the smaller island) would move onto 3, leaving element 1-2 at 6.32 mm: <= 7 when shortDropMm is 7.
  const short = [['A', [[1, -8, 0, 0], [2, 0, 0, 0]]], ['B', [[3, -2, 0, 2], [4, -2, 1000, 2], [5, -2, 2000, 2]]]];
  assert.deepEqual(run(short).joined.map(j => [j.from, j.into]), [[2, 3]]);
  const held = run(short, {shortDropMm: 7});
  assert.deepEqual([held.joined, held.listed.map(l => l.reason).sort()], [[], ['ambiguous', 'short-element']]);
});

test('a locked value (a transfer lock) keeps the end as it is and lists it', () => {
  const pair = [['A', [[1, -1000, 0, 0], [2, 0, 0, 0]]], ['B', [[3, 3, 0, 0], [4, 1003, 0, 0]]]];
  const doc = read(xmlOf(pair));
  doc.pipelines[0].components[1].values.NodeNumber.lock = {by: 'transfer'};
  assert.deepEqual(planEndJoin(doc).listed.map(l => l.reason), ['locked']);
});

test('joined supports: every copy of the joined node carries the same merged list (the engine refuses two lists)', () => {
  const b = [['A', [[1, -1000, 0, 0], [2, 0, 0, 0, ['+Y']]]], ['B', [[3, 3, 0, 0, ['X']], [4, 1003, 0, 0]]],
    ['C', [[3, 3, 0, 0, ['X']], [5, 3, -1000, 0]]]];
  const out = run(b);
  assert.deepEqual(out.joined.map(j => [j.from, j.into]), [[2, 3]]);
  const copies = out.uxml.pipelines.flatMap(p => p.components).filter(c => c.values.NodeNumber.v === 3);
  assert.deepEqual(copies.map(c => c.restraints.map(r => r.values.Type.v).join(',')), ['+Y,X', '+Y,X', '+Y,X']);
  assertUndoes(out, read(xmlOf(b)));
  const back = undoDelta(out.uxml, out.deltas[1]).uxml;
  assert.deepEqual(engineView(back).els, engineView(applyDelta(read(xmlOf(b)), out.deltas[0])).els, 'undo restores the end');
  assert.equal(read(out.xml).pipelines[0].components[1].restraints.length, 2, 'written and read back');
});

test('a target list that starts the merged list is kept and added to, not removed and written again', () => {
  const b = [['B', [[3, 3, 0, 0, ['X']], [4, 1003, 0, 0]]], ['A', [[1, -1000, 0, 0], [2, 0, 0, 0, ['+Y']]]]];
  const doc = read(xmlOf(b)), x = doc.pipelines[0].components[0].restraints[0].uid;
  const out = run(b);
  assert.deepEqual(out.joined.map(j => [j.from, j.into]), [[2, 3]]);
  assert.ok(!out.deltas[1].ops.some(o => o.op === 'remove' && o.uid === x), 'X on node 3 stays');
  assert.deepEqual(out.uxml.pipelines[0].components[0].restraints.map(r => [r.uid === x, r.values.Type.v]), [[true, 'X'], [false, '+Y']]);
});

test('two loose ends joining each other: the branch tail takes the head\'s number (PSI116 BRAN tail -> next branch)', () => {
  const b = [['A', [[100, -1000, 0, 0], [200, 0, 0, 0]]], ['B', [[150, 2, 0, 0], [160, 1002, 0, 0]]], ['C', [[160, 1002, 0, 0], [100, -1000, 0, 0]]]];
  assert.deepEqual(run(b).joined.map(j => [j.from, j.into]), [[200, 150]], '200 ends branch A, 150 starts branch B');
});
