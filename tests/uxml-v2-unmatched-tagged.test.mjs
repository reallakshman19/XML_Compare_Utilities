// E5b (30 Nov 2026): under locks the supports stage runs on XML whose nodes carry their document id (<Node uxid="...">).
// The unmatched-support warnings must read those nodes' restraints, so the stage gives the same warnings on the tagged
// XML as on the plain one. Before the fix, GOLDEN-30 with its staged JSON gave a false SUPPORT_NEAR_MISS for =9030/1112
// at node 440, which has its GUIDE. Also: the review page reads a Run record that has no comparison (compare: null).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {sha256Hex} from '../uxml/v2/UxmlV2Kernel.js';
import {readPsi116V2} from '../uxml/v2/UxmlV2Psi116Reader.js';
import {writePsi116FromUxmlV2} from '../uxml/v2/UxmlV2Psi116Writer.js';
import {runRecordFacts} from '../uxml/v2/UxmlV2RunRecord.js';
import {xmlNodeBlocks} from '../uxml/v2/supports/ledger/LedgerXmlNodes.js';
import {tagIds} from '../uxml/v2/supports/SupportsAsChanges.js';
import {runSupportsStage} from '../uxml/v2/supports/SupportsStage.js';
import {unmatchedStagedSupportWarnings} from '../uxml/v2/supports/UnmatchedSupports.js';
import {withoutTransferNote} from '../uxml/v2/transfer/TransferNote.js';

const read = (f) => fs.readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const SOURCE = read('uxml-v2/golden-30.xml');
const stageOn = (xmlText) => runSupportsStage({xmlText, stagedJsonText: read('uxml-v2-supports/bench/golden-30_staged.json'),
  supportConfig: JSON.parse(read('uxml-v2-supports/bench/golden-30-job-config.json')),
  masters: {materialMapRows: JSON.parse(read('uxml-v2-supports/bench/default-material-map-rows.json'))}});
const warnings = (result) => result.diagnostics.filter((d) => d.type === 'staged-support-unmatched').map((d) => [d.code, d.tag]);

test('GOLDEN-30 with staged JSON: the same warnings on the tagged XML as on the plain XML (only the orphan support)', () => {
  const doc = readPsi116V2(SOURCE, {fileSha256: sha256Hex(SOURCE)});
  const plain = withoutTransferNote(writePsi116FromUxmlV2(doc).text);
  const tagged = tagIds(doc, plain);
  assert.match(tagged, /<Node uxid="/);
  const expected = [['SUPPORT_ORPHAN', '/PS-9999']];
  assert.deepEqual(warnings(stageOn(plain)), expected);
  assert.deepEqual(warnings(stageOn(tagged)), expected);
});

test('the review page: a Run record without a comparison says so; one with a comparison reads as before', () => {
  const base = {model: 'G30.xml', createdAt: 't', stage: 's', outcome: 'released-to-engine', parity: {ok: true, comparisons: 1, mismatches: 0}};
  assert.ok(runRecordFacts({...base, compare: null}).includes('not compared with today\'s route (it did not run in this Run)'));
  assert.ok(runRecordFacts({...base, compare: {equal: true, nodesDiffer: 0, fields: {}}}).includes('XML equal to today\'s route'));
  assert.ok(runRecordFacts({...base, compare: {equal: false, nodesDiffer: 2, fields: {ElementLengthMm: 2}}})
    .includes('differs from today\'s route on 2 node(s): ElementLengthMm'));
});

// E5b follow-up (review of PR 325): the warnings read nodes with the ledger's own pattern, and only <Node> elements count:
// a <NodeXxx> element outside a node must not start one (its <Type> would hide a missing restraint).
test('only <Node> elements are nodes: <NodeNumber>, <NodeName>, <Nodes> and <NodeXxx> never are', () => {
  const xml = '<Pipeline><Nodes><Node><NodeNumber>10</NodeNumber><NodeName>A</NodeName></Node>'
    + '<NodeExtra><Type>GUI</Type></NodeExtra>'
    + '<Node uxid="u:2"\n  ><NodeNumber>20</NodeNumber></Node><Node\t><NodeNumber>30</NodeNumber><Type>GUI</Type></Node></Nodes></Pipeline>';
  assert.deepEqual([...xmlNodeBlocks(xml)].map((m) => m[1].match(/<NodeNumber>(\d+)/)[1]), ['10', '20', '30']);
  const ledger = {groups: [{id: 'g', entries: [{type: 'SUPPORT', name: 'PS-1', branchName: '/L'}]}],
    records: [20, 30].map((n, i) => ({groupId: 'g', xmlIndex: i + 2, xmlNodeNumber: n, xmlBranch: '/L', distanceMm: 1.5, derivedSupportTypes: ['GUIDE']}))};
  // Node 20 has no GUIDE written: a near miss. Node 30 has it. The <Type> in <NodeExtra> belongs to no node.
  assert.deepEqual(unmatchedStagedSupportWarnings(ledger, 1, xml).map((d) => [d.code, d.nearestNode]), [['SUPPORT_NEAR_MISS', 20]]);
});
