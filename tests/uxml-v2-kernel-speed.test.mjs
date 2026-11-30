// E5a (road map, Owner 28 Nov 2026): the faster kernel gives the same results as the kernel before it, which is kept
// as fixtures/uxml-v2-kernel/UxmlV2Kernel.before-e5a.js (XCU main 6662de08). Every check runs both and compares:
// hashes, canonical text, revisions, deltas, undo, refusals, and what verifyDocument reports for a changed document.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import * as now from '../uxml/v2/UxmlV2Kernel.js';
import * as before from '../fixtures/uxml-v2-kernel/UxmlV2Kernel.before-e5a.js';
import {readPsi116V2} from '../uxml/v2/UxmlV2Psi116Reader.js';

const sha = t => createHash('sha256').update(t).digest('hex');
const SOURCE = readFileSync(new URL('../fixtures/uxml-v2/golden-30.xml', import.meta.url), 'utf8');
const read = () => readPsi116V2(SOURCE, {fileSha256: sha(SOURCE)});
const rng = seed => () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0) >>> 0) / 2 ** 32;
const outcome = fn => {
  try { return {ok: now.canonicalJson(fn())}; } catch (e) { return {code: e.code ?? e.name, details: e.details ?? null}; }
};
/** fn(kernel) with the kernel before E5a and with this one: the same result or the same refusal. */
const same = (fn, label) => {
  const a = outcome(() => fn(before)), b = outcome(() => fn(now));
  assert.deepEqual(b, a, label);
  return a;
};

test('sha256Hex: the same hex as node:crypto, for text, bytes, repeats and long inputs', () => {
  const r = rng(7);
  const pieces = ['a', 'Ø', '∆', '🙂', '\ud800', '\udc00', '"', '\n', '0'];
  const texts = ['', 'abc', 'Ø 8" ∆ 🙂', '\ud800x', 'x\udfff', SOURCE, SOURCE + '🙂', 'z'.repeat(70000), '🙂'.repeat(30000)];
  for (let n = 0; n < 200; n += 1) texts.push('a'.repeat(n));
  for (let n = 0; n < 300; n += 1)
    texts.push(Array.from({length: Math.floor(r() * 9000)}, () => pieces[Math.floor(r() * pieces.length)]).join(''));
  for (const t of [...texts, ...texts]) assert.equal(now.sha256Hex(t), sha(Buffer.from(t, 'utf8')), `length ${t.length}`);
  for (const t of texts.slice(0, 60)) {
    const bytes = new TextEncoder().encode(t);
    assert.equal(now.sha256Hex(bytes), sha(bytes));
    assert.equal(now.sha256Hex(bytes), before.sha256Hex(bytes));
  }
  const big = 'q'.repeat(17 << 20); // larger than the buffer the kernel keeps
  assert.equal(now.sha256Hex(big), sha(big));
  assert.equal(now.sha256Hex('abc'), sha('abc'));
  for (let i = 0; i < 70000; i += 1) now.sha256Hex('n' + i); // more short texts than the kernel remembers
  assert.equal(now.sha256Hex('n5'), sha('n5'));
});

test('canonicalJson: the same text as before, and the same refusals', () => {
  const r = rng(11);
  const leaf = () => [0, -0, 1.5, 1e21, 1e-7, -3, 'x', 'Ø"\\', '', true, false, null, undefined][Math.floor(r() * 13)];
  const value = depth => {
    const k = r();
    if (depth > 3 || k < 0.4) return leaf();
    if (k < 0.7) return Array.from({length: Math.floor(r() * 4)}, () => value(depth + 1) ?? null);
    const o = {};
    for (let i = 0; i < Math.floor(r() * 5); i += 1) o[['b', 'a', 'Z', '10', '2', 'é', 'a b'][Math.floor(r() * 7)] + i] = value(depth + 1);
    return o;
  };
  for (let i = 0; i < 3000; i += 1) {
    const v = value(0);
    same(k => k.canonicalJson(v), `value ${i}`);
  }
  // arrays with holes and undefined items (round 3 builds arrays in a loop): the same text or refusal as before
  for (const v of [[1, , 2], [, ], new Array(3), [undefined], [[, 1], {a: [, ]}]]) same(k => k.canonicalJson(v), 'holes');
  for (const bad of [{a: NaN}, {a: [1, Infinity]}, {a: () => 1}, [undefined], {a: {b: Symbol('s')}}])
    same(k => k.canonicalJson(bad), 'refusal');
});

/** A stage made from a seed: random sets, locks, unlocks, frames, adds and removes over the whole document. */
function randomStage(seed, writes = now.LAYERS) {
  return {id: 'e5a-random', rulesVersion: 'e5a/1', reads: [], writes, run: doc => {
    const r = rng(seed);
    const all = now.walkEntities(doc);
    const pick = list => list[Math.floor(r() * list.length)];
    const ops = [];
    for (let i = 0; i < 1 + Math.floor(r() * 25); i += 1) {
      const e = pick(all), k = r();
      const keys = Object.keys(e.entity.values || {});
      if (k < 0.45) {
        const key = keys.length && r() < 0.7 ? pick(keys) : `Extra.Key${Math.floor(r() * 5)}`;
        ops.push({op: 'set', uid: e.entity.uid, path: 'values.' + key, afterKey: keys.length ? pick(keys) : undefined,
          after: r() < 0.1 ? null : now.makeValue(Math.floor(r() * 1000), pick(['stage', 'owner', 'transfer']), {rule: 'e5a'})});
      } else if (k < 0.55 && keys.length) {
        ops.push({op: r() < 0.7 ? 'lock' : 'unlock', uid: e.entity.uid, path: 'values.' + pick(keys), after: {by: 'owner'}});
      } else if (k < 0.65 && e.kind === 'restraint') {
        ops.push({op: 'set', uid: e.entity.uid, path: 'frame', after: pick([null, 'PSI116_XYZ', 'CII_XYZ'])});
      } else if (k < 0.85) {
        const c = pick(all.filter(x => x.kind === 'component'));
        const after = (c.entity.restraints || []).length && r() < 0.5 ? pick(c.entity.restraints).uid : null;
        ops.push({op: 'add', kind: 'restraint', parent: c.entity.uid, after, uid: `u:e5a${seed}x${i}`,
          entity: {values: {Type: now.makeValue('Y', 'stage')}, lineage: {from: [c.entity.uid], rule: 'e5a'}}});
      } else {
        const x = pick(all.filter(y => y.kind !== 'pipeline'));
        if (!ops.some(o => o.uid === x.entity.uid || o.parent === x.entity.uid)) ops.push({op: 'remove', uid: x.entity.uid});
      }
    }
    return {ops, diagnostics: [{seed}]};
  }};
}

test('runStage, applyDelta and undoDelta: the same revisions, deltas and refusals over 80 random stages', () => {
  let doc = read();
  let changed = 0, refused = 0;
  for (let seed = 1; seed <= 80; seed += 1) {
    const stage = randomStage(seed, seed % 9 === 0 ? ['engineering'] : now.LAYERS);
    const result = same(k => k.runStage(stage, doc, {}, {seed}), `stage ${seed}`);
    if (result.code) { refused += 1; continue; }
    const step = now.runStage(stage, doc, {}, {seed});
    same(k => k.applyDelta(doc, step.delta), `apply ${seed}`);
    same(k => k.undoDelta(step.uxml, step.delta), `undo ${seed}`);
    same(k => k.verifyDocument(step.uxml), `verify ${seed}`);
    doc = step.uxml;
    changed += 1;
  }
  assert.ok(changed > 40 && refused > 5, `${changed} stages changed the document, ${refused} were refused`);
});

test('a stage that is not deterministic, writes an undeclared layer or names an unknown uid is refused the same', () => {
  const doc = read();
  const uid = doc.pipelines[0].components[0].uid;
  let n = 0;
  const stages = [
    {id: 'flip', writes: now.LAYERS, run: () => ({ops: [{op: 'set', uid, path: 'values.X', after: now.makeValue(n++, 'stage')}]})},
    {id: 'layer', writes: ['names'], run: () => ({ops: [{op: 'set', uid, path: 'values.WallThickness', after: now.makeValue(1, 'stage')}]})},
    {id: 'unknown', writes: now.LAYERS, run: () => ({ops: [{op: 'set', uid: 'u:none', path: 'values.X', after: now.makeValue(1, 'stage')}]})},
    {id: 'source', writes: now.LAYERS, run: () => ({ops: [{op: 'set', uid, path: 'values.X', after: {v: 1, src: 'nobody'}}]})},
    {id: 'lineage', writes: now.LAYERS,
      run: () => ({ops: [{op: 'add', kind: 'restraint', parent: uid, after: null, uid: 'u:l', entity: {values: {}}}]})},
    {id: 'op', writes: now.LAYERS, run: () => ({ops: [{op: 'move', uid}]})},
    {id: 'none', writes: now.LAYERS, run: () => ({ops: []})},
  ];
  for (const stage of stages) same(k => { n = 0; return k.runStage(stage, doc); }, stage.id);
});

test('verifyDocument after a change to a sealed or verified document: the same refusals as before', () => {
  const base = read();
  const key = Object.keys(base.pipelines[0].components[1].values)[0];
  const at = d => d.pipelines[0].components[1];
  const changes = {
    value: d => { at(d).values[key].v = 'changed'; },
    h: d => { at(d).h = '0'.repeat(32); },
    id: d => { d.revision.id = 'r:' + '0'.repeat(64); },
    topLevel: d => { d.sources = [...(d.sources || []), {sha256: 'x'}]; },
    retired: d => { d.retiredUids = [d.pipelines[0].uid]; },
    duplicate: d => { d.pipelines[0].components[2].uid = at(d).uid; },
    undefinedValue: d => { at(d).values.Gone = undefined; },
    noSource: d => { at(d).values[key].src = 'nobody'; },
    lineage: d => { delete at(d).xref; },
    nan: d => { at(d).values[key].v = NaN; },
    version: d => { d.schemaVersion = 'other'; },
  };
  for (const [name, change] of Object.entries(changes)) {
    for (const how of ['sealed', 'verified', 'copy']) {
      const run = k => {
        const doc = k.clone(base);
        if (how === 'sealed') k.sealDocument(doc);
        if (how === 'verified') assert.deepEqual(k.verifyDocument(doc), []);
        change(doc);
        return {first: k.verifyDocument(doc), again: k.verifyDocument(doc)};
      };
      const out = same(run, `${name} on a ${how} document`);
      assert.notEqual(out.ok, '{"again":[],"first":[]}', `${name} must be refused`);
    }
  }
  // a change put back: valid again, as before
  same(k => {
    const doc = k.sealDocument(k.clone(base));
    const was = at(doc).values[key].v;
    at(doc).values[key].v = 'changed';
    const broken = k.verifyDocument(doc);
    at(doc).values[key].v = was;
    return {broken, back: k.verifyDocument(doc)};
  }, 'put back');
});

test('the EF-05 and BM2 benchmark files: the same revision, entity hashes and verification', () => {
  for (const f of ['EF05.xml', 'BM2.xml']) {
    const text = readFileSync(new URL('../fixtures/uxml-v2-supports/bench/' + f, import.meta.url), 'utf8');
    const doc = readPsi116V2(text, {fileSha256: sha(text)});
    same(k => {
      const d = k.clone(doc);
      k.sealDocument(d);
      return {id: d.revision.id, h: k.walkEntities(d).map(e => e.entity.h)};
    }, f);
    same(k => k.verifyDocument(doc), f + ' verify');
  }
});

test('ops after an add or remove in the same list, and on the new entity: the same as before', () => {
  const doc = read();
  const comps = doc.pipelines[0].components;
  const c = comps.find(x => (x.restraints || []).length) || comps[1];
  const first = (c.restraints || [])[0]?.uid ?? null;
  const entity = {values: {Type: now.makeValue('Y', 'stage')}, lineage: {from: [c.uid], rule: 'e5a'}};
  const stage = {id: 'e5a-structure', rulesVersion: 'e5a/1', writes: now.LAYERS, run: () => ({ops: [
    {op: 'add', kind: 'restraint', parent: c.uid, after: null, uid: 'u:new1', entity},
    {op: 'set', uid: 'u:new1', path: 'values.Gap', after: now.makeValue(5, 'stage')},
    {op: 'add', kind: 'restraint', parent: c.uid, after: 'u:new1', uid: 'u:new2', entity},
    ...(first ? [{op: 'remove', uid: first}] : []),
    {op: 'remove', uid: comps[3].uid},
    {op: 'set', uid: comps[4].uid, path: 'values.NodeName', after: now.makeValue('after-remove', 'stage')},
    {op: 'remove', uid: 'u:new1'},
    {op: 'lock', uid: 'u:new2', path: 'values.Type', after: {by: 'owner'}},
  ]})};
  const out = same(k => k.runStage(stage, doc), 'structure');
  assert.ok(out.ok, 'the stage applies');
  const step = now.runStage(stage, doc);
  same(k => k.undoDelta(step.uxml, step.delta), 'undo structure');
});

test('a stage, apply or undo on a document changed after it was sealed: refused the same as before', () => {
  const sealed = read();
  const stage = randomStage(3);
  const good = now.runStage(stage, sealed);
  const changed = d => { d.pipelines[0].components[1].values[Object.keys(d.pipelines[0].components[1].values)[0]].v = 'x'; return d; };
  same(k => k.runStage(stage, changed(k.clone(sealed))), 'runStage on a changed clone');
  same(k => { const d = k.sealDocument(k.clone(sealed)); return k.runStage(stage, changed(d)); }, 'runStage on a changed sealed doc');
  same(k => { const d = k.sealDocument(k.clone(sealed)); return k.applyDelta(changed(d), good.delta); }, 'apply on changed');
  same(k => { const d = k.sealDocument(k.clone(good.uxml)); return k.undoDelta(changed(d), good.delta); }, 'undo on changed');
  same(k => k.applyDelta(sealed, {...good.delta, result: 'r:' + '0'.repeat(64)}), 'apply to a wrong result');
  same(k => k.applyDelta(sealed, {...good.delta, ops: good.delta.ops.slice(1)}), 'apply with an op missing');
});

// Review of PR 324: a long text of 3-byte characters was cut short when the kernel's buffer had to grow to it. The
// buffer's history matters, so each text is hashed first thing in a fresh process.
test('sha256Hex: long texts of 3-byte characters, each in a fresh process, give node:crypto hex', () => {
  const kernel = new URL('../uxml/v2/UxmlV2Kernel.js', import.meta.url).href;
  const texts = [['中', 50000], ['…', 100000], ['中', 6000000], ['中', 21846], ['中a', 30000], ['ab中', 40000]];
  for (const [unit, n] of texts) {
    const script = `import {sha256Hex} from ${JSON.stringify(kernel)}; process.stdout.write(sha256Hex(${JSON.stringify(unit)}.repeat(${n})));`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {encoding: 'utf8'});
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, sha(unit.repeat(n)), `${JSON.stringify(unit)} x ${n}`);
  }
  for (let n = 21800; n < 21900; n += 7) assert.equal(now.sha256Hex('中'.repeat(n)), sha('中'.repeat(n)), `中 x ${n}`);
});

// Review of PR 324: a verify that finds a problem must not let the next verify skip the hash checks.
test('an entity hash that is wrong while the revision id matches the body: refused on every verify, as before', () => {
  const base = read();
  same(k => {
    const doc = k.sealDocument(k.clone(base));
    doc.pipelines[0].components[1].h = '0'.repeat(32);
    const body = {...doc, revision: {...doc.revision}};
    delete body.revision.id;
    doc.revision.id = 'r:' + k.sha256Hex(k.canonicalJson(body));
    return {first: k.verifyDocument(doc), again: k.verifyDocument(doc), third: k.verifyDocument(doc)};
  }, 'wrong h, matching id');
});

// Review of PR 324: one entity object in two places gets its `h` written twice when sealed; verify reports the same
// problems, in the same order, as before.
test('one entity object in two places: sealing and verifying give the same problems in the same order', () => {
  const base = read();
  const shapes = {
    'component also a restraint': d => { const c = d.pipelines[0].components; c[1].restraints = [...(c[1].restraints || []), c[2]]; },
    'component twice in its list': d => { const c = d.pipelines[0].components; c.push(c[1]); },
  };
  for (const [name, share] of Object.entries(shapes)) {
    same(k => {
      const doc = k.clone(base);
      share(doc);
      k.sealDocument(doc);
      return {first: k.verifyDocument(doc), again: k.verifyDocument(doc)};
    }, name);
  }
});

// Review of PR 324, round 2: inputs that are neither text nor bytes are refused as before, not given a hash.
test('sha256Hex on inputs that are not text: the same hash or the same refusal as before', () => {
  const inputs = {
    arrayBuffer: () => new ArrayBuffer(8), dataView: () => new DataView(new ArrayBuffer(8)), number: () => 5,
    object: () => ({}), boolean: () => true, null: () => null, array: () => [1, 2, 300], uint8: () => new Uint8Array([1, 2]),
    buffer: () => Buffer.from('abc'), uint16: () => new Uint16Array([1, 513]), empty: () => new Uint8Array(0),
  };
  for (const [name, make] of Object.entries(inputs)) same(k => k.sha256Hex(make()), name);
});

// Review of PR 324, round 2: an object an entity's own fields share with another entity can change the first one
// after its `h` was written; sealing then verifying must report what it reported before.
test('objects shared through an entity\'s own fields: sealing, verifying and assertValid as before', () => {
  const base = read();
  const shapes = {
    'pipeline field holds its components': d => { d.pipelines[0].extra = d.pipelines[0].components; },
    'pipeline field holds a component': d => { d.pipelines[0].extra = [d.pipelines[0].components[1]]; },
    'component value holds a restraint': d => {
      const c = d.pipelines[0].components.find(x => (x.restraints || []).length);
      c.values.x = c.restraints[0];
    },
    'component lineage holds the next component': d => { const c = d.pipelines[0].components; c[1].lineage = {...c[1].lineage, next: c[2]}; },
  };
  for (const [name, share] of Object.entries(shapes)) {
    same(k => {
      const doc = k.clone(base);
      for (const {entity} of k.walkEntities(doc)) delete entity.h; // a new document: no hash written yet
      share(doc);
      k.sealDocument(doc);
      const first = k.verifyDocument(doc);
      let valid;
      try { k.assertValid(doc); valid = 'accepted'; } catch (e) { valid = e.code; }
      return {first, again: k.verifyDocument(doc), valid};
    }, name);
  }
});

// Review of PR 324, round 3: a value nested thousands deep. Wherever the kernel before E5a sealed and verified it, this
// one does too, with the same id and result; it goes at least as deep for arrays and for objects. Fresh processes, so
// the test runner's own stack does not count.
// The kernel before E5a reaches about 2270 levels of objects (2970 of arrays) on Node 22 with its default stack: compared
// up to 2000, so the old kernel's own limit never decides the test (E5b follow-up, 30 Nov 2026).
test('values nested thousands deep: the same id and result as before, and at least as deep', () => {
  const urls = {before: new URL('../fixtures/uxml-v2-kernel/UxmlV2Kernel.before-e5a.js', import.meta.url).href,
    now: new URL('../uxml/v2/UxmlV2Kernel.js', import.meta.url).href};
  const run = (kernel, depth, arrays) => {
    const script = `const k = await import(${JSON.stringify(kernel)}); let t = '1';
      for (let i = 0; i < ${depth}; i++) t = ${arrays} ? '[' + t + ']' : '{"a":' + t + '}';
      const d = JSON.parse('{"schemaVersion":"uxml-topology-v2","revision":{"seq":0},"retiredUids":[],"pipelines":[{"uid":"u:p","lineage":{},"values":{"X":{"src":"stage","v":' + t + '}}}]}');
      let out; try { k.sealDocument(d); out = d.revision.id + ' ' + JSON.stringify(k.verifyDocument(d)); } catch (e) { out = e.name; }
      process.stdout.write(out);`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  for (const arrays of [true, false]) {
    for (const depth of [100, 1000, 1500, 2000]) {
      const was = run(urls.before, depth, arrays);
      assert.match(was, /^r:/, `the kernel before E5a handles ${depth} deep`);
      assert.equal(run(urls.now, depth, arrays), was, `${arrays ? 'arrays' : 'objects'} ${depth} deep`);
    }
    assert.match(run(urls.now, 3000, arrays), /^r:/, `${arrays ? 'arrays' : 'objects'} 3000 deep`);
  }
});
