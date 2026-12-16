// CIIFR Compare & Transfer, Close M4 (concept note Rev 4.4, §10.5 U3): the transfer screen says what a transfer changes in
// TARGET's structure before Write (the "Structural" line) and lists every structural change after it, in the order the
// transfer makes them. Checked on fake rows, on the mounted screen, and on one BM2 transfer that uses every M4 stage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { makeSyntheticPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/synthetic-pair.js';
import { buildCompareReport, buildCompareContext } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report.js';
import { runTransfer, planTransfer, NOT_TRANSFERRED } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { transferRowKeys, transferTickable, restraintStructure, restraintGroup, RIGID_PRESENCE } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/report-text.js';
import { structuralSummary, structuralResultLines, mountCiifrTransfer } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));
const row = (property, outcome, o = {}) => ({ family: o.family || (property === RIGID_PRESENCE ? 'Rigids' : 'Restraints'), property, outcome,
  sourceKey: o.key || 'k', targetKey: o.key || 'k', mapStatus: o.mapStatus || 'same place' });
const item = (r, ticked = true, removal = false) => ({ row: r, ticked, removal });

// ---- Before Write ----
test('structural line: adds, removals only with the box, rigids, split pieces counted once each; nothing structural said so', () => {
  const items = [
    item(row('Restraint presence', 'only in SOURCE', { key: 'node 240' })), item(row('Restraint presence', 'only in SOURCE', { key: 'node 250' })),
    item(row('Restraint stiffness values', 'only in SOURCE', { key: 'node 240' })),          // a value row of the same restraint
    item(row('Restraint presence', 'only in SOURCE', { key: 'node 260' }), false),            // unticked
    item(row('Restraint presence', 'only in TARGET', { key: 'node 300' }), true, true),
    item(row(RIGID_PRESENCE, 'only in SOURCE', { key: '40->50 rigid' })),
    item(row(RIGID_PRESENCE, 'only in TARGET', { key: '60->70 rigid' }), true, true),
    item(row('T1', 'changed', { family: 'Process', key: '10->90000', mapStatus: 'split · piece 1 of 2 · same place' })),
    item(row('P1', 'changed', { family: 'Process', key: '10->90000', mapStatus: 'split · piece 1 of 2 · same place' })),
    item(row('T1', 'changed', { family: 'Process', key: '90000->30', mapStatus: 'split · piece 2 of 2 · same place' })),
    item(row('T1', 'changed', { family: 'Process', key: '90010->40', mapStatus: 'split · piece 2 of 2 · same place' }), false),
    item(row('T1', 'changed', { family: 'Process', key: '30->39' })),
  ];
  const on = structuralSummary(items, true);
  assert.deepEqual([on.restraintsAdd, on.restraintsRemove, on.rigidsAdd, on.rigidsRemove, on.pieces, on.onlyTarget], [2, 1, 1, 1, 2, 0]);
  assert.equal(on.text, 'Structural: 2 restraints to add (into a free slot, or a new block where the node has none) · 1 restraint to remove '
    + '(a block left empty is taken out) · 1 rigid to add · 1 rigid to remove · 2 split pieces to write');
  const off = structuralSummary(items, false);
  assert.deepEqual([off.restraintsRemove, off.rigidsRemove, off.onlyTarget], [0, 0, 2]);
  assert.match(off.text, / · 2 only in TARGET \(tick the remove box to remove\)$/);
  assert.equal(structuralSummary([item(row('T1', 'changed', { family: 'Process' }))], true).text, 'Structural: none (only values change)');
  assert.equal(structuralSummary([], false).text, 'Structural: none (only values change)');
});

// Review round 1, S1: a restraint is written whole; one unticked row of it holds it, so the line must not count it.
test('structural line: a restraint with an unticked row is held, not counted (fake rows)', () => {
  const items = [
    item(row('Restraint presence', 'only in SOURCE', { key: 'node 90' })), item(row('Restraint code set', 'only in SOURCE', { key: 'node 90' }), false),
    item(row('Restraint presence', 'only in TARGET', { key: 'node 240' }), true, true), item(row('Restraint gap', 'only in TARGET', { key: 'node 240' }), false, true),
    item(row('Restraint presence', 'only in SOURCE', { key: 'node 250' })),
    item(row('Hanger presence', 'only in SOURCE', { family: 'Hangers', key: 'node 250' }), false),   // another family: holds nothing
    item(row(RIGID_PRESENCE, 'only in SOURCE', { key: '40->50 rigid' })), item(row('Rigid weight', 'changed', { family: 'Rigids', key: '40->50 rigid' }), false),
  ];
  const s = structuralSummary(items, true);
  assert.deepEqual([s.restraintsAdd, s.restraintsRemove, s.restraintsHeld, s.rigidsAdd], [1, 0, 2, 1]);
  assert.equal(s.text, 'Structural: 1 restraint to add (into a free slot, or a new block where the node has none) · 2 restraints held '
    + '(a row of it is unticked; a restraint is written whole) · 1 rigid to add');
  const r = { sourceKey: 'node 90', targetKey: 'node 91' };
  assert.equal(restraintGroup(r), r.sourceKey + '|' + r.targetKey);   // the view's group key is report-text.js restraintGroup
});

test('structural line agrees with the engine when a row of a restraint is unticked (EF-05 source -> supports-edits)', async () => {
  const st = text('fixtures/uxml-v2-transfer/EF05/source.cii'), tt = text('fixtures/uxml-v2-transfer/EF05/supports-edits.cii');
  const sb = bytes(st), tb = bytes(tt);
  const S = readCiiForMap({ text: st, name: 's.cii', sha256: sha(sb), side: 'SOURCE' }), T = readCiiForMap({ text: tt, name: 't.cii', sha256: sha(tb), side: 'TARGET' });
  const input = { map: mapCiiPair(S, T, {}, { createdAt: 'T' }), source: { bytes: sb, name: 's.cii', doc: S }, target: { bytes: tb, name: 't.cii', doc: T } };
  const context = await buildCompareContext(input);
  const report = await buildCompareReport(input, { context, createdAt: 'T' });
  const keys = transferRowKeys(report), structure = restraintStructure(report);
  const valueRow = (node) => report.rows.findIndex((r) => r.family === 'Restraints' && r.sourceKey === node && r.property !== 'Restraint presence' && transferTickable(r));
  const off = new Set([valueRow('node 90'), valueRow('node 240')].map((i) => { assert.ok(i >= 0); return keys[i]; }));
  const items = [], tick = [], untick = [];
  report.rows.forEach((r, i) => {
    if (r.family !== 'Restraints' || !transferTickable(r)) return;
    const ticked = !off.has(keys[i]);
    items.push({ row: r, ticked, removal: structure.get(restraintGroup(r)) === 'DELETE' }); (ticked ? tick : untick).push(keys[i]);
  });
  const s = structuralSummary(items, true);
  const planned = planTransfer(context, report, { families: ['Restraints'], tick, untick, removeTargetOnly: true }).rows
    .filter((r) => r.row.property === 'Restraint presence');
  const going = (outcome) => planned.filter((r) => r.state !== 'NOT_TRANSFERRED' && r.row.outcome === outcome).length;
  assert.equal(s.restraintsHeld, 2);
  assert.equal(planned.filter((r) => r.reason === NOT_TRANSFERRED.RESTRAINT_GROUP_UNTICKED).length, 2);
  assert.deepEqual([s.restraintsAdd, s.restraintsRemove], [going('only in SOURCE'), going('only in TARGET')]);
  assert.match(s.text, /2 restraints held \(a row of it is unticked; a restraint is written whole\)/);
});

test('structural line on the screen: it follows the ticks and the remove box', async () => {
  const el = (tag = 'div') => ({ tag, children: [], dataset: {}, attrs: {}, textContent: '', disabled: false, hidden: false, checked: false, value: '',
    append(...c) { this.children.push(...c); }, replaceChildren() { this.children = []; }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {}, closest() { return { querySelector: () => el('span') }; }, matches() { return false; }, remove() {}, click() {} });
  globalThis.document = { createElement: (t) => el(t), body: el('body') };
  const families = ['Process', 'Rigids'].map((v) => { const b = el('input'); b.value = v; b.checked = true; b.dataset.ctFamily = ''; return b; });
  const nodes = {};
  for (const s of ['[data-ct-status]', '[data-ct-names]', '[data-ct-sif]', '[data-ct-sif-source]', '[data-ct-sif-target]', '[data-ct-counts]',
    '[data-ct-structure]', '[data-ct-remove]', '[data-ct-remove-n]', '[data-ct-write]', '[data-ct-rows]', '[data-ct-result]', '[data-ct-proof]',
    '[data-ct-not-n]', '[data-ct-not]']) nodes[s] = el();
  const handlers = {};
  const area = { querySelector: (s) => nodes[s], addEventListener: (t, fn) => { handlers[t] = fn; },
    querySelectorAll: (s) => (s === '[data-ct-family]' ? families : s === '[data-ct-download]' ? [] : s.startsWith('[data-ct-family],') ? families : []) };
  let listener;
  const posted = [], worker = { onmessage: null, onerror: null, postMessage(m) { posted.push(m); }, terminate() {} };
  const pair = { map: { schema: 'x' }, source: { bytes: new Uint8Array(1), name: 's' }, target: { bytes: new Uint8Array(1), name: 't' } };
  mountCiifrTransfer({ querySelector: (s) => (s === '[data-ct]' ? area : null) }, { pair: () => pair }, { onReport: (fn) => { listener = fn; } },
    { createWorker: () => worker, workerSilenceMs: 100000 });
  const rows = [row('T1', 'changed', { family: 'Process', key: '10->90000', mapStatus: 'split · piece 1 of 2 · same place' }),
    row('T1', 'changed', { family: 'Process', key: '90000->30', mapStatus: 'split · piece 2 of 2 · same place' }),
    row(RIGID_PRESENCE, 'only in TARGET', { key: '60->70 rigid' }), row(RIGID_PRESENCE, 'only in SOURCE', { key: '40->50 rigid' })];
  await listener({ rows, map: {} }, pair);
  const line = () => nodes['[data-ct-structure]'].textContent;
  assert.equal(line(), 'Structural: 1 rigid to add · 2 split pieces to write · 1 only in TARGET (tick the remove box to remove)');
  nodes['[data-ct-remove]'].checked = true;
  handlers.change({ target: { dataset: {}, matches: (s) => s.includes('[data-ct-remove]') } });
  assert.equal(line(), 'Structural: 1 rigid to add · 1 rigid to remove · 2 split pieces to write');
  // A piece unticked: one piece left to write.
  const key = transferRowKeys({ rows })[1];
  handlers.change({ target: { dataset: { ctTick: key }, checked: false, matches: () => false } });
  assert.equal(line(), 'Structural: 1 rigid to add · 1 rigid to remove · 1 split piece to write');
  // A family not picked is not counted.
  const familyChanged = () => handlers.change({ target: { dataset: {}, matches: (s) => s.includes('[data-ct-family]') } });
  families[0].checked = false; familyChanged();
  assert.equal(line(), 'Structural: 1 rigid to add · 1 rigid to remove');
  families[0].checked = true; familyChanged();
  // After Write, the structural result lines come between the "Written" line and the proof checks.
  const button = el('button'); button.dataset.ctWrite = '';
  const running = handlers.click({ target: { closest: () => button } });
  await new Promise((r) => setTimeout(r, 0));
  worker.onmessage({ data: { id: posted[0].id, result: { written: true, fileName: 't_from_s.cii', bytes: new Uint8Array(1), newMapJson: '{}',
    audit: { changes: [], rigids: { added: [{ element: '40-50', weight: 250, type: 2, pointer: 9 }], removed: [] } },
    proof: { ok: true, checks: [{ id: 'bytes', ok: true, text: 'Bytes outside the fields equal TARGET' }] }, rows: [] } } });
  await running;
  const shown = nodes['[data-ct-proof]'].textContent.split('\n');
  assert.match(shown[0], /^✔ Written t_from_s\.cii/);
  assert.deepEqual(shown.slice(1), ['Rigid(s) added: element 40-50 (weight 250, type 2, row 9)', '✔ Bytes outside the fields equal TARGET']);
  await listener(null, pair);
  assert.equal(line(), '');
});

// ---- After Write: one BM2 transfer that uses every M4 stage ----
const blocks = (t) => {
  const L = t.split(/\r?\n/), at = L.findIndex((l) => l.trim() === '#$ ELEMENTS') + 1, end = L.findIndex((l, i) => i >= at && l.startsWith('#$'));
  return Array.from({ length: (end - at) / 15 }, (_, e) => L.slice(at + 15 * e, at + 15 * e + 15));
};
const num = (line, f) => Number(line.slice(2 + 13 * f, 15 + 13 * f)) || 0;
const nameOf = (b) => num(b[0], 0) + '-' + num(b[0], 1);
const plain = (b) => [12, 13, 14].every((r) => [0, 1, 2, 3, 4, 5].every((f) => !num(b[r], f)));
// BM2 source -> step10 (8 restraint blocks emptied, a node with no block, a free slot), and on TARGET: a rigid both have
// deleted (an add), a plain element given a rigid (a removal), a plain element split in two (SOURCE's T1/P1 edited there).
function bm2AllStages() {
  const S0 = text('fixtures/uxml-v2-transfer/BM2/source.cii'), T0 = text('fixtures/uxml-v2-transfer/BM2-on/step10.cii');
  const sb = blocks(S0), tb = blocks(T0), sIdx = new Map(sb.map((b, i) => [nameOf(b), i]));
  const both = tb.map((b, i) => ({ b, i, n: nameOf(b) })).filter((x) => sIdx.has(x.n));
  const rigidBoth = both.filter((x) => num(x.b[12], 1) > 0 && num(sb[sIdx.get(x.n)][12], 1) > 0);
  const plainBoth = both.filter((x) => plain(x.b) && plain(sb[sIdx.get(x.n)]));
  const [a, r, s] = [rigidBoth[5], plainBoth[5], plainBoth[40]];
  const S = makeSyntheticPair(S0, [{ kind: 'ELEMENT_FIELD', element: sIdx.get(s.n) + 1, row: 1, field: 3, value: 177 },
    { kind: 'ELEMENT_FIELD', element: sIdx.get(s.n) + 1, row: 3, field: 0, value: 21.5 }]).text;
  const T = makeSyntheticPair(T0, [{ kind: 'AUX_RECORD_DELETE', section: 'RIGID', element: a.i + 1 },
    { kind: 'AUX_RECORD_ADD', section: 'RIGID', element: r.i + 1, rows: [[3, 1]] },
    { kind: 'SPLIT_ELEMENT', element: s.i + 1, at: [0.5], nodes: [90000] }]).text;
  return { S, T, a, r, s };
}

test('BM2, every M4 stage in one transfer: the structural line before Write matches what was written; one line per change, in stage order', async () => {
  const c = bm2AllStages(), sb = bytes(c.S), tb = bytes(c.T);
  const map = mapCiiPair(readCiiForMap({ text: c.S, name: 's.cii', sha256: sha(sb), side: 'SOURCE' }),
    readCiiForMap({ text: c.T, name: 't.cii', sha256: sha(tb), side: 'TARGET' }), {}, { createdAt: 'T' });
  assert.equal(map.counts.elements.split, 1);
  const input = { map, source: { bytes: sb, name: 'bms.cii' }, target: { bytes: tb, name: 'bm10.cii' } };
  const report = await buildCompareReport(input, { createdAt: 'T' });
  const keys = transferRowKeys(report), structure = restraintStructure(report), families = new Set(['Restraints', 'Rigids', 'Process']);
  // As the screen does: the rows of the picked families it offers; every Process row unticked but the split pieces' (BM2's own
  // process differences are left out of this case).
  const untick = [], items = [];
  report.rows.forEach((r, i) => {
    if (!families.has(r.family) || !transferTickable(r)) return;
    const removal = (r.family === 'Restraints' && structure.get(restraintGroup(r)) === 'DELETE') || (r.property === RIGID_PRESENCE && r.outcome === 'only in TARGET');
    const ticked = r.family !== 'Process' || /^split/.test(r.mapStatus || '');
    if (!ticked) untick.push(keys[i]);
    items.push({ row: r, ticked, removal });
  });
  const before = structuralSummary(items, true);
  const result = await runTransfer(input, { families: [...families], removeTargetOnly: true, untick }, { createdAt: 'T' });
  assert.equal(result.written, true);
  assert.equal(result.proof.ok, true);
  const w = result.rows.filter((x) => x.state === 'WRITE'), pres = w.filter((x) => x.property === 'Restraint presence');
  const adds = pres.filter((x) => x.slot === 'CREATE'), dels = pres.filter((x) => x.slot === 'DELETE');
  // Every M4 stage is in this one transfer.
  assert.deepEqual([result.audit.rigids.added.length, result.audit.rigids.removed.length, result.audit.deletedBlocks.blocks.length,
    result.audit.newBlocks.blocks.length, adds.filter((x) => !x.newBlock).length, dels.length], [1, 1, 8, 1, 1, 8]);
  // The line before Write counts what is ticked; the engine decides when writing. Two BM2 removals share a block pointer, so
  // the engine refuses them; they are in the "Not transferred" list with its reason.
  const refused = result.rows.filter((x) => x.property === 'Restraint presence' && x.slot === 'DELETE' && x.state !== 'WRITE');
  assert.equal(refused.length, 2);
  assert.ok(refused.every((x) => /RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED/.test(x.reason)));
  assert.deepEqual([before.restraintsAdd, before.restraintsRemove, before.rigidsAdd, before.rigidsRemove, before.pieces],
    [adds.length, dels.length + refused.length, 1, 1, 2]);
  const lines = structuralResultLines(result);
  const kinds = ['Rigid(s) added: ', 'Rigid(s) removed (later rigids renumbered): ', 'Restraint block(s) taken out (later blocks renumbered): ',
    'New restraint block(s): ', 'Restraint(s) added into a free slot: 1 (', 'Restraint(s) removed: 8 (with its block taken out: 8; slot cleared, block kept: 0)',
    'Split element(s) written per piece: '];
  assert.deepEqual(lines.map((l) => kinds.findIndex((k) => l.startsWith(k))), [0, 1, 2, 3, 4, 5, 6], lines.join('\n'));
  assert.match(lines[0], new RegExp('^Rigid\\(s\\) added: element ' + c.a.n + ' \\(weight [^,]+, type [^,]+, row \\d+\\)$'));
  assert.equal((lines[2].match(/node /g) || []).length, 8);
  const [f, t] = c.s.n.split('-');
  assert.equal(lines[6], 'Split element(s) written per piece: ' + f + '->' + t + ' -> ' + f + '->90000, 90000->' + t + ' (P1, T1)');
});

test('result lines: more than 12 of a kind are cut, kept blocks say why, nothing structural gives no line', () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ element: 'e' + i, pointer: i + 1, weight: 1, type: 0 }));
  const r = { rows: [
    { state: 'WRITE', property: 'Restraint presence', slot: 'DELETE', targetKey: 'node 5', blockKept: 'RESTRAINT_BLOCK_KEPT_FOR_ADD' },
    { state: 'WRITE', property: 'Restraint presence', slot: 'DELETE', targetKey: 'node 6' },
    { state: 'NOT_TRANSFERRED', property: 'Restraint presence', slot: 'CREATE', targetKey: 'node 7' }],
    audit: { rigids: { added: many, removed: [] } } };
  const lines = structuralResultLines(r);
  assert.match(lines[0], /, and 2 more \(in the audit\)$/);
  assert.equal(lines[1], 'Restraint(s) removed: 2 (with its block taken out: 0; slot cleared, block kept: 2, of which 1 would have emptied it)');
  assert.match(lines[2], /^Removed by clearing the slot, block kept: node 5 \(a restraint added in this transfer goes into the same block/);
  assert.equal(lines.length, 3);
  assert.deepEqual(structuralResultLines({ rows: [{ state: 'WRITE', property: 'T1', mapStatus: 'same place' }], audit: { changes: [] } }), []);
});

test('page: the structural line and the remove-box hint; the intro in three parts; the served copy is the same file', () => {
  const page = readFileSync(new URL('docs/cii-fnr-vnext.html', root), 'utf8');
  assert.match(page, /<p class="cm-counts" data-ct-structure><\/p>/);
  assert.match(page, /data-ct-remove-hint>Ticked: restraints and rigids only TARGET has are removed\. A restraint block left empty is taken out, and the later blocks and rigids are renumbered, as CAESAR II does\.</);
  assert.ok(page.indexOf('data-ct-remove>') < page.indexOf('data-ct-remove-hint') && page.indexOf('data-ct-remove-hint') < page.indexOf('data-ct-structure'));
  for (const part of ['<b>Values:</b>', '<b>Structure:</b>', '<b>Split elements:</b>']) assert.ok(page.includes(part), part);
  assert.equal(readFileSync(new URL('docs/tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js', root), 'utf8'),
    readFileSync(new URL('tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer-view.js', root), 'utf8'));
});
