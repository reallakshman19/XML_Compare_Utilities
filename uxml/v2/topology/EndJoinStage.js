/**
 * End join as a UXML stage (Owner 2 Dec 2026, road map "J plan": "a simple sub routine ... <-7mm (configurable
 * again)" after the short drop).
 *
 * Why: EF-05 branch B4 ends 10070 (FLAN) -> 3 mm RIGID tail -> 3150, the first node of another branch. The short drop
 * removes the 3 mm tail, so 10070 is left as a loose end 3 mm from 3150. The engine's island join
 * (_merge_coincident_orphan_nodes) only joins a separate island, never two loose ends of the main model, so the CII
 * kept 6 such joints cut and step 10 put an openEnd anchor on all 12 ends.
 *
 * The rule (numbered nodes only; one node number = one node, as in the engine):
 *   - a loose end is a node on exactly one element;
 *   - its candidates are the other nodes within endJoinMm, measured as the straight-line (SRSS) 3D distance, never
 *     per axis; the node at the other end of its own element is never a candidate;
 *   - it joins its candidate when that candidate is the only one ('unique'), or when the nearest candidate is at least
 *     gapMm nearer than the next one and this loose end is that node's nearest loose end ('mutual-nearest'); when the
 *     candidate is itself a loose end, the same must hold from its side (no second node within gapMm of it);
 *   - anything else is listed ('ambiguous'), never guessed;
 *   - joining: every copy of the loose end takes the target's NodeNumber and Position (the engine's Owner 18 Nov
 *     rule), and all copies of the joined node carry the same merged supports (the engine refuses one node number
 *     with two different support lists);
 *   - also listed, not joined: two Mode B sources ('cross-source', RCA-03), a locked value ('locked'), an end already
 *     used by an earlier join ('already-joined'), a move that would make an element of zero length ('zero-length'),
 *     repeat an element that is already there ('duplicate-element') or make one <= shortDropMm ('short-element');
 *     these are measured on the graph as the joins before it left it (review of PR 329);
 *   - dropAndJoin repeats the end join until no join is left, so a second run changes nothing (a join can clear an
 *     end that was ambiguous before it); each round is its own recorded delta;
 *   - which of the two takes the other's number: the node of the smaller island, as the engine's island join does (so
 *     the joins the engine makes today come out the same, EF-05 3080 -> 10060); within one island the loose end, and
 *     when two loose ends join each other the branch tail takes the branch head's number (a PSI116 tail with
 *     ConnectionType BRAN points at the next branch's node: EF-05 10070 -> 3150).
 * ElementLengthMm is not rewritten (the engine never reads it).
 *
 *   endJoinStage: settings {endJoinMm (default 7; null/false = off), gapMm (1), shortDropMm (6), modeB}.
 *   planEndJoin(doc, settings) -> {joins, listed} (pure; the stage's plan).
 *   dropAndJoin(doc, settings, {inputHashes}) -> {uxml, deltas, dropped, joined, listed, diagnostics}: both stages;
 *   deltas = [short drop, end join round 1, round 2 ...]; listed = the short drop's locked nodes and the ends left.
 */
import {runStage} from '../UxmlV2Kernel.js';
import {
  branchName, droppedRow, hasLock, numberedNodes, planShortDrop, restraintKey, SHORT_DROP_DEFAULT_MM, shortDropStage,
  srss, supportOps, toleranceMm,
} from './ShortDropStage.js';

export const END_JOIN_RULE = 'end-join';
export const END_JOIN_DEFAULT_MM = 7;
export const END_JOIN_GAP_MM = 1;
const EPS = 1e-9;
const MAX_ROUNDS = 100;

/** Mode B source ranges ({sources: [{sourceId, minNode, maxNode}]}, as step 10's support config) -> number -> id. */
function sourceLookup(modeB) {
  const sources = Array.isArray(modeB?.sources) ? modeB.sources : [];
  if (!sources.length) return null;
  return n => sources.find(s => Number(s.minNode) <= n && n <= Number(s.maxNode))?.sourceId ?? null;
}

/** The document's numbered-node graph: number -> {number, position, order, copies: [{comp, pipeline, prev, next}]}. */
function graphOf(doc) {
  const nodes = new Map(), adjacent = new Map(), degree = new Map();
  let order = 0;
  for (const p of doc.pipelines || []) {
    const list = numberedNodes(p);
    list.forEach((n, i) => {
      if (!nodes.has(n.number)) nodes.set(n.number, {number: n.number, position: n.position, order: order++, copies: []});
      nodes.get(n.number).copies.push({comp: n.comp, pipeline: p, prev: list[i - 1] ?? null, next: list[i + 1] ?? null,
        head: i === 0, tail: i === list.length - 1});
    });
    for (let i = 0; i + 1 < list.length; i += 1) {
      const a = list[i].number, b = list[i + 1].number;
      if (a === b) continue;
      for (const [x, y] of [[a, b], [b, a]]) {
        if (!adjacent.has(x)) adjacent.set(x, new Set());
        adjacent.get(x).add(y);
        degree.set(x, (degree.get(x) || 0) + 1);
      }
    }
  }
  // Islands (connected parts) and their node counts, as the engine's island join counts them.
  const island = new Map(), islandSize = new Map();
  for (const start of nodes.keys()) {
    if (island.has(start)) continue;
    const stack = [start];
    island.set(start, start);
    let count = 0;
    while (stack.length) {
      const n = stack.pop();
      count += 1;
      for (const m of adjacent.get(n) || []) if (!island.has(m)) { island.set(m, start); stack.push(m); }
    }
    islandSize.set(start, count);
  }
  return {nodes, adjacent, degree, island, islandSize};
}

/** Every node within mm (SRSS) of each loose end, nearest first: Map end -> [{number, d}]. */
function candidatesOf(graph, ends, mm) {
  const cell = Math.max(mm, 1e-6), key = xyz => xyz.map(v => Math.floor(v / cell)).join(',');
  const grid = new Map();
  for (const node of graph.nodes.values()) {
    const k = key(node.position);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(node);
  }
  const out = new Map();
  for (const end of ends) {
    const e = graph.nodes.get(end), base = e.position.map(v => Math.floor(v / cell)), found = [];
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (let dz = -1; dz <= 1; dz += 1) {
      for (const other of grid.get([base[0] + dx, base[1] + dy, base[2] + dz].join(',')) || []) {
        if (other.number === end || graph.adjacent.get(end)?.has(other.number)) continue;
        const d = srss(e.position, other.position);
        if (d <= mm + EPS) found.push({number: other.number, d});
      }
    }
    out.set(end, found.sort((a, b) => a.d - b.d || a.number - b.number));
  }
  return out;
}

/** The joins and the listed ends of a document (pure). */
export function planEndJoin(doc, {endJoinMm = END_JOIN_DEFAULT_MM, gapMm = END_JOIN_GAP_MM,
  shortDropMm = SHORT_DROP_DEFAULT_MM, modeB = null} = {}) {
  const mm = toleranceMm(endJoinMm, 'endJoinMm'), gap = toleranceMm(gapMm, 'gapMm') ?? 0;
  const shortMm = toleranceMm(shortDropMm, 'shortDropMm');
  const joins = [], listed = [];
  if (mm == null) return {joins, listed};
  const graph = graphOf(doc);
  const ends = [...graph.nodes.values()].filter(n => graph.degree.get(n.number) === 1).map(n => n.number);
  const cands = candidatesOf(graph, ends, mm);
  // Each node's nearest loose end among the loose ends that see it (a tie = no nearest).
  const nearestEnd = new Map();
  for (const end of ends) for (const c of cands.get(end)) {
    const seen = nearestEnd.get(c.number);
    if (!seen || c.d < seen.d - EPS) nearestEnd.set(c.number, {end, d: c.d, tie: false});
    else if (Math.abs(c.d - seen.d) <= EPS) seen.tie = true;
  }
  const row = (end, c) => ({number: c.number, distanceMm: Number(c.d.toFixed(3))});
  const clear = c => c.length === 1 || (c.length > 1 && c[1].d - c[0].d >= gap - EPS);
  const decided = [];
  for (const end of ends) {
    const c = cands.get(end);
    if (!c.length) continue;
    const near = nearestEnd.get(c[0].number), target = cands.get(c[0].number); // target: its own list when it is loose
    let rule = c.length === 1 ? 'unique'
      : (clear(c) && near && !near.tie && near.end === end ? 'mutual-nearest' : null);
    // A loose target must see this end the same way: its nearest, with no other node within gapMm of it.
    if (rule && target && !(clear(target) && target[0].number === end)) rule = null;
    const where = {node: end, branch: branchName(graph.nodes.get(end).copies[0].pipeline), candidates: c.map(x => row(end, x))};
    if (!rule) listed.push({...where, reason: 'ambiguous'});
    else decided.push({from: end, into: c[0].number, d: c[0].d, rule, where});
  }
  // Two loose ends that chose each other: one join; the branch tail takes the head's number.
  const byPair = new Map();
  for (const j of decided) {
    const pair = [j.from, j.into].sort((a, b) => a - b).join('|');
    const other = byPair.get(pair);
    if (!other) { byPair.set(pair, j); continue; }
    const tail = j => graph.nodes.get(j.from).copies.some(c => c.tail);
    const keep = tail(j) !== tail(other) ? (tail(j) ? j : other)
      : (graph.nodes.get(j.from).order > graph.nodes.get(other.from).order ? j : other);
    byPair.set(pair, keep);
  }
  const source = sourceLookup(modeB);
  const renamed = new Set(), targets = new Set();
  // The graph as the accepted joins leave it: a renamed number -> its target; each number's neighbours.
  const renamedTo = new Map(), current = n => renamedTo.get(n) ?? n;
  const adjacent = new Map([...graph.adjacent].map(([n, set]) => [n, new Set(set)]));
  // Islands as the joins merge them (union-find over the island roots, with node counts).
  const root = new Map(), count = new Map(graph.islandSize);
  const find = n => { let r = graph.island.get(n); while (root.has(r)) r = root.get(r); return r; };
  const pending = decided.filter(x => byPair.get([x.from, x.into].sort((a, b) => a - b).join('|')) === x);
  const order = n => graph.nodes.get(n).order;
  // The engine's island join, step by step: the main model is the largest island; the first node (file order) outside
  // it with a join takes the other node's number; the islands are formed again. So the joins it makes today come out
  // the same (EF-05: 3080 -> 10060). The joins left inside one island (the loops it leaves cut) follow in file order,
  // with the direction chosen above.
  const next = () => {
    const across = pending.filter(j => find(j.from) !== find(j.into));
    if (!across.length) return pending.shift();
    let main = null;
    for (const n of graph.nodes.keys()) { const r = find(n); if (main == null || count.get(r) > count.get(main)) main = r; }
    let best = null;
    for (const j of across) for (const [from, into] of [[j.from, j.into], [j.into, j.from]]) {
      if (find(from) === main) continue;
      if (!best || order(from) < order(best.from)) best = {...j, from, into, picked: j};
    }
    pending.splice(pending.indexOf(best.picked), 1);
    return best;
  };
  for (let j = next(); j; j = next()) {
    const a = find(j.from), b = find(j.into);
    const from = graph.nodes.get(j.from), into = graph.nodes.get(j.into);
    let reason = null;
    // The neighbours `from` brings along, by their number now (an earlier join may have renamed one).
    const brought = from.copies.flatMap(c => [c.prev, c.next]).filter(Boolean).map(n => current(n.number));
    if (source && (source(j.from) == null || source(j.from) !== source(j.into))) reason = 'cross-source';
    else if ([...from.copies, ...into.copies].some(c => hasLock(c.comp) || (c.comp.restraints || []).some(hasLock))) reason = 'locked';
    else if (renamed.has(j.into) || targets.has(j.from) || renamed.has(j.from)) reason = 'already-joined';
    else if (brought.includes(j.into)) reason = 'zero-length';
    else if (brought.some(n => adjacent.get(j.into)?.has(n))) reason = 'duplicate-element';
    else if (shortMm != null && brought.some(n => srss(graph.nodes.get(n).position, into.position) <= shortMm)) reason = 'short-element';
    if (reason) { listed.push({...j.where, reason}); continue; }
    renamed.add(j.from);
    targets.add(j.into);
    renamedTo.set(j.from, j.into);
    if (!adjacent.has(j.into)) adjacent.set(j.into, new Set());
    for (const m of adjacent.get(j.from) || []) {
      adjacent.get(m).delete(j.from);
      adjacent.get(m).add(j.into);
      adjacent.get(j.into).add(m);
    }
    adjacent.delete(j.from);
    if (a !== b) { root.set(a, b); count.set(b, count.get(a) + count.get(b)); }
    joins.push({from: j.from, into: j.into, rule: j.rule, distanceMm: Number(j.d.toFixed(3)), branch: branchName(from.copies[0].pipeline),
      copies: from.copies.map(c => c.comp), targetCopies: into.copies.map(c => c.comp), target: into.copies[0].comp});
  }
  return {joins, listed};
}

export const endJoinStage = Object.freeze({
  id: 'end-join', rulesVersion: 'end-join/1', reads: ['topology', 'names', 'supports'],
  writes: ['topology', 'names', 'supports'],
  run: (doc, inputs, settings = {}) => {
    const {joins} = planEndJoin(doc, settings);
    const ops = [], groups = new Map(), ordinal = {n: 0};
    for (const j of joins) {
      const number = j.target.values.NodeNumber, position = j.target.values.Position;
      for (const comp of j.copies) {
        ops.push({op: 'set', uid: comp.uid, path: 'values.NodeNumber', rule: END_JOIN_RULE,
          after: {v: number.v, ...(number.text != null ? {text: number.text} : {}), src: 'stage', rule: END_JOIN_RULE}});
        if (comp.values.Position?.v !== position.v) ops.push({op: 'set', uid: comp.uid, path: 'values.Position', rule: END_JOIN_RULE,
          after: {v: position.v, ...(position.text != null ? {text: position.text} : {}), src: 'stage', rule: END_JOIN_RULE}});
      }
      const group = groups.get(j.into) || new Set(j.targetCopies.map(c => c.uid));
      for (const comp of j.copies) group.add(comp.uid);
      groups.set(j.into, group);
    }
    // Supports: one merged list per joined node, in document order (as the engine's island join merges them).
    for (const uids of groups.values()) {
      const comps = (doc.pipelines || []).flatMap(p => p.components).filter(c => uids.has(c.uid));
      const wanted = [], seen = new Set();
      for (const comp of comps) for (const r of comp.restraints || []) {
        const key = restraintKey(r);
        if (!seen.has(key)) { seen.add(key); wanted.push(r); }
      }
      ops.push(...supportOps(comps, wanted, {revisionId: doc.revision.id, stage: 'end-join', rule: END_JOIN_RULE, ordinal}));
    }
    const diagnostics = joins.length ? [{type: 'loose-end-joined', stage: 'uxml-end-join', count: joins.length,
      endJoinMm: settings.endJoinMm ?? END_JOIN_DEFAULT_MM,
      message: 'Loose ends within the end-join tolerance of one node took that node\'s number and position.'}] : [];
    return {ops, diagnostics};
  },
});

/** One join / listed end as plain rows for the Run record. */
const joinedRow = j => ({from: j.from, into: j.into, rule: j.rule, distanceMm: j.distanceMm, branchName: j.branch});

/**
 * Short drop, then end join, each a recorded stage. Settings: {shortDropMm, endJoinMm, gapMm, modeB}.
 * The end join runs again while its last round joined something and the graph it left has more joins (each round
 * renames at least one number away, so this ends); the rounds after the first are separate deltas.
 */
export function dropAndJoin(doc, {shortDropMm = SHORT_DROP_DEFAULT_MM, endJoinMm = END_JOIN_DEFAULT_MM,
  gapMm = END_JOIN_GAP_MM, modeB = null} = {}, {inputHashes = []} = {}) {
  const held = [];
  const dropped = planShortDrop(doc, {shortDropMm}, held).map(droppedRow);
  const drop = runStage(shortDropStage, doc, {}, {shortDropMm}, {inputHashes});
  const joinSettings = {endJoinMm, gapMm, shortDropMm, modeB};
  const deltas = [drop.delta], joined = [], diagnostics = [...drop.diagnostics], refusals = [...drop.refusals];
  let uxml = drop.uxml, plan = planEndJoin(uxml, joinSettings);
  for (let round = 1; ; round += 1) {
    const join = runStage(endJoinStage, uxml, {}, joinSettings, {inputHashes});
    deltas.push(join.delta);
    joined.push(...plan.joins.map(j => ({...joinedRow(j), round})));
    diagnostics.push(...join.diagnostics);
    refusals.push(...join.refusals);
    uxml = join.uxml;
    plan = planEndJoin(uxml, joinSettings);
    if (!join.delta.ops.length || !plan.joins.length) break;
    if (round >= MAX_ROUNDS) {
      const error = new Error(`UXML_END_JOIN_NOT_SETTLED: still joining after ${MAX_ROUNDS} rounds`);
      error.code = 'UXML_END_JOIN_NOT_SETTLED';
      throw error;
    }
  }
  return {uxml, deltas, dropped, joined, listed: [...held, ...plan.listed], diagnostics, refusals};
}
