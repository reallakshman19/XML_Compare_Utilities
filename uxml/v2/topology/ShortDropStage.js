/**
 * Short drop as a UXML stage (Owner 2 Dec 2026, road map "J plan": "another sub routine as a pre to this which should
 * drop any element <=6mm like gasket").
 *
 * The CII engine (3D_Converters xml_to_cii2019.py _drop_short_element_nodes) already drops, while it reads the XML,
 * the arriving node of every element <= 6 mm. Nothing of that is recorded, and the 6 mm is fixed in its code. This
 * stage does the same on the UXML document, so each drop is recorded and the tolerance is a setting:
 *   - per branch, only numbered nodes count (NodeNumber > 0 with a Position), as in the engine;
 *   - an element's length is the straight-line (SRSS) distance from the last kept node to the next numbered node;
 *   - when that length is <= shortDropMm, the arriving node is removed and its supports go to the kept node before
 *     it (a support already there is not added twice);
 *   - every other copy of the kept node number (the same node in another branch) that has supports gets the same
 *     merged list, so one node number never carries two different lists (the engine refuses that; review of PR 329);
 *   - a node with a locked value (a transfer lock), or one whose supports would change a locked support, is kept
 *     and listed ('locked'), never dropped silently;
 *   - a branch that would keep fewer than 2 numbered nodes is left as it is.
 * With the drop done here, the engine's own drop finds nothing left; it stays as it is for today's route.
 * ElementLengthMm is not rewritten (the engine never reads it), as the engine's drop does not rewrite it either.
 *
 *   shortDropStage: settings {shortDropMm} (default 6; null or false = off) -> remove ops + restraint add ops.
 *   planShortDrop(doc, settings, listed?) -> [{comp, into, branch, lengthMm}] in document order (pure; the stage's
 *   plan); locked nodes kept are pushed to `listed` as {node, branch, into, lengthMm, reason: 'locked'}.
 *   supportOps(comps, wanted, ...) -> ops that give every supported comp the same list (shared with the end join).
 */
import {canonicalJson, stageUid} from '../UxmlV2Kernel.js';

export const SHORT_DROP_RULE = 'short-drop';
export const SHORT_DROP_DEFAULT_MM = 6;

/** A positive integer NodeNumber, else null (unnumbered nodes are not CAESAR II nodes). */
export const numberOf = comp => {
  const v = comp?.values?.NodeNumber?.v;
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
};
/** Position "x y z" as 3 numbers, else null. */
export const positionOf = comp => {
  const parts = String(comp?.values?.Position?.v ?? '').trim().split(/\s+/);
  if (parts.length !== 3) return null;
  const xyz = parts.map(Number);
  return xyz.every(Number.isFinite) ? xyz : null;
};
/** Straight-line 3D distance, computed as the engine computes it (sqrt of the sum of squares). */
export const srss = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
export const branchName = p => p?.values?.Branchname?.v ?? p?.uid ?? null;
/** Numbered nodes of a branch, in order: [{comp, number, position}]. */
export const numberedNodes = p => (p.components || [])
  .map(comp => ({comp, number: numberOf(comp), position: positionOf(comp)}))
  .filter(n => n.number != null && n.position != null);

/** A support's identity for "already there": its values and frame (not its uid, text spelling or revision). */
export const restraintKey = r => canonicalJson({frame: r.frame ?? null,
  values: Object.fromEntries(Object.entries(r.values || {}).map(([k, v]) => [k, v?.v ?? null]))});
const plainValue = ({rev, lock, ...rest}) => rest;
/** Add op: a copy of support `r` on component `parentUid`, after support `after` (null = first). */
export function copyRestraintOp(r, parentUid, after, {revisionId, stage, rule, ordinal}) {
  const uid = stageUid(revisionId, stage, rule, [r.uid, parentUid], ordinal);
  return {op: 'add', kind: 'restraint', uid, parent: parentUid, after, rule,
    entity: {kind: 'restraint', fieldOrder: [...(r.fieldOrder || Object.keys(r.values || {}))],
      values: Object.fromEntries(Object.entries(r.values || {}).map(([k, v]) => [k, plainValue(v)])),
      ...(r.frame ? {frame: r.frame} : {}), lineage: {op: 'add', from: [r.uid], stage, rule}}};
}

/** True when a value of the entity carries a lock (a transfer lock). */
export const hasLock = e => Object.values(e?.values || {}).some(v => v?.lock);
const lockedSupports = comp => (comp.restraints || []).some(hasLock);

/**
 * Ops that make the support list of every comp in `comps` equal to `wanted` (in that order). A comp with no supports
 * stays without (the engine ignores an empty list) unless its uid is in `keep`. A list that is the start of `wanted`
 * gets the rest appended; any other list is removed and `wanted` is added in order.
 */
export function supportOps(comps, wanted, {revisionId, stage, rule, ordinal, keep = new Set()}) {
  const ops = [], keys = wanted.map(restraintKey);
  for (const comp of comps) {
    const own = comp.restraints || [], ownKeys = own.map(restraintKey);
    if (!own.length && !keep.has(comp.uid)) continue;
    if (ownKeys.length === keys.length && ownKeys.every((k, i) => k === keys[i])) continue;
    const prefix = ownKeys.length <= keys.length && ownKeys.every((k, i) => k === keys[i]);
    let after = prefix ? own.at(-1)?.uid ?? null : null;
    if (!prefix) for (const r of own) ops.push({op: 'remove', uid: r.uid, rule});
    for (const r of wanted.slice(prefix ? own.length : 0)) {
      const op = copyRestraintOp(r, comp.uid, after, {revisionId, stage, rule, ordinal: ordinal.n++});
      ops.push(op);
      after = op.uid;
    }
  }
  return ops;
}

/** A tolerance setting in mm: a finite number >= 0, or null/false (off). Anything else is refused. */
export function toleranceMm(value, name) {
  if (value === null || value === false) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    const error = new Error(`UXML_TOLERANCE_SETTING_INVALID: ${name} must be a number >= 0 (mm), null or false`);
    error.code = 'UXML_TOLERANCE_SETTING_INVALID';
    throw error;
  }
  return value;
}

/** Every numbered comp of the document by node number, in document order. */
const copiesByNumber = doc => {
  const out = new Map();
  for (const p of doc.pipelines || []) for (const n of numberedNodes(p)) {
    if (!out.has(n.number)) out.set(n.number, []);
    out.get(n.number).push(n.comp);
  }
  return out;
};

/** The drops, in document order: each numbered node within shortDropMm of the kept node before it. */
export function planShortDrop(doc, {shortDropMm = SHORT_DROP_DEFAULT_MM} = {}, listed = []) {
  const mm = toleranceMm(shortDropMm, 'shortDropMm');
  const drops = [];
  if (mm == null) return drops;
  const copies = copiesByNumber(doc);
  for (const p of doc.pipelines || []) {
    const nodes = numberedNodes(p);
    if (nodes.length < 2) continue;
    const kept = [nodes[0]], here = [], held = [];
    for (const node of nodes.slice(1)) {
      const before = kept.at(-1), lengthMm = srss(node.position, before.position);
      if (lengthMm > mm) { kept.push(node); continue; }
      const row = {comp: node.comp, into: before.comp, branch: branchName(p), number: node.number,
        intoNumber: before.number, lengthMm};
      // A lock: on the node itself, or its supports would change a kept node whose supports are locked.
      const locked = hasLock(node.comp) || lockedSupports(node.comp)
        || ((node.comp.restraints || []).length > 0 && copies.get(before.number).some(lockedSupports));
      if (locked) {
        held.push({node: node.number, branch: row.branch, into: before.number, lengthMm: Number(lengthMm.toFixed(3)),
          reason: 'locked'});
        kept.push(node);
        continue;
      }
      here.push(row);
    }
    if (kept.length >= 2) { drops.push(...here); listed.push(...held); } // the engine keeps a branch it would empty
  }
  return drops;
}

/**
 * The writer keeps only the text between kept nodes, so removing a node in a branch whose node gaps hold more than
 * whitespace would lose that content (as for the gasket drop, review of 19 Nov 2026 B2): refused with a UXML_ code.
 */
function refuseLostGaps(doc, drops) {
  const touched = new Set(drops.map(d => d.comp.uid));
  for (const p of doc.pipelines || []) {
    if (!p.components.some(c => touched.has(c.uid))) continue;
    if (p.components.some(c => !/^\s*$/.test(doc.custody?.[c.uid]?.gapAfter ?? ''))) {
      const error = new Error(`UXML_SHORT_DROP_GAP_CONTENT: branch ${branchName(p)} has content between nodes`);
      error.code = 'UXML_SHORT_DROP_GAP_CONTENT';
      throw error;
    }
  }
}

export const shortDropStage = Object.freeze({
  id: 'short-drop', rulesVersion: 'short-drop/1', reads: ['topology', 'names', 'supports'],
  writes: ['topology', 'supports'],
  run: (doc, inputs, settings = {}) => {
    const drops = planShortDrop(doc, settings);
    refuseLostGaps(doc, drops);
    const ops = [], ordinal = {n: 0}, gone = new Set(drops.map(d => d.comp.uid));
    // Supports: the moved ones join the kept node's list; every supported copy of that node number gets the merged list.
    const lists = new Map(), numbers = [];
    for (const d of drops) {
      if (!(d.comp.restraints || []).length) continue;
      if (!lists.has(d.into.uid)) { lists.set(d.into.uid, [...(d.into.restraints || [])]); numbers.push(d.intoNumber); }
      const list = lists.get(d.into.uid), have = new Set(list.map(restraintKey));
      for (const r of d.comp.restraints) if (!have.has(restraintKey(r))) { have.add(restraintKey(r)); list.push(r); }
    }
    const copies = copiesByNumber(doc);
    for (const number of new Set(numbers)) {
      const comps = copies.get(number).filter(c => !gone.has(c.uid)), wanted = [], seen = new Set();
      for (const comp of comps) for (const r of lists.get(comp.uid) || comp.restraints || []) {
        if (!seen.has(restraintKey(r))) { seen.add(restraintKey(r)); wanted.push(r); }
      }
      ops.push(...supportOps(comps, wanted, {revisionId: doc.revision.id, stage: 'short-drop', rule: SHORT_DROP_RULE,
        ordinal, keep: new Set(comps.filter(c => lists.has(c.uid)).map(c => c.uid))}));
    }
    for (const d of drops) ops.push({op: 'remove', uid: d.comp.uid, rule: SHORT_DROP_RULE});
    const diagnostics = drops.length ? [{type: 'short-element-dropped', stage: 'uxml-short-drop', count: drops.length,
      shortDropMm: settings.shortDropMm ?? SHORT_DROP_DEFAULT_MM,
      message: 'Nodes ending an element no longer than the short-drop tolerance were removed; their supports went to the node before.'}] : [];
    return {ops, diagnostics};
  },
});

/** One drop as a plain row for the Run record. */
export const droppedRow = d => ({uid: d.comp.uid, branchName: d.branch, NodeNumber: d.number, into: d.intoNumber,
  lengthMm: Number(d.lengthMm.toFixed(3)), supportsMoved: (d.comp.restraints || []).length});
