/* CIIFR Compare & Transfer, step M1: the node map between two CII files.
 * Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.0, section 5. Read-only: never writes CII bytes.
 * The Method C engine files are used unchanged; this wrapper adds the SRSS cut, rules (a)/(b),
 * the pass-1 repeats, pass 2, element only rows, anchors, the element map and the map file. */
import { buildOriginalGraph, sectionLines } from '../../../cii-workspace-method-c-original-geometry.js';
import { findMethodCCandidates } from '../../../cii-workspace-method-c-candidates.js';
import { registerMethodC, registeredMethodCPoint } from '../../../cii-workspace-method-c-registration.js';

export const NODE_MAP_SCHEMA = 'CIIFR.NodeMap.v1';
export const DEFAULT_MAP_SETTINGS = Object.freeze({ samePlaceMm: 7, movedMm: 100, clearGapMm: 1 });
export const MAP_SETTING_RANGES = Object.freeze({
  samePlaceMm: [0.1, 50], movedMm: [0.1, 1000], clearGapMm: [0, 10] });
export const STATUS = Object.freeze({
  SAME: 'same place', MOVED: 'moved', PICK: 'your pick', ELEMENT_ONLY: 'element only',
  ONLY_SOURCE: 'only in SOURCE', ONLY_TARGET: 'only in TARGET', ANCHOR: 'anchor' });
export const ELEMENT_STATUS = Object.freeze({
  MAPPED: 'mapped', REVERSED: 'reversed', SPLIT: 'split', MERGED: 'merged',
  AMBIGUOUS: 'ambiguous', NOT_MAPPED: 'not mapped' });
// The same section order as every CII neutral file read so far (v11 and v14).
export const CII_SECTION_ORDER = Object.freeze(['VERSION', 'CONTROL', 'ELEMENTS', 'AUX_DATA', 'NODENAME',
  'BEND', 'RIGID', 'EXPJT', 'RESTRANT', 'DISPLMNT', 'FORCMNT', 'UNIFORM', 'WIND', 'OFFSETS', 'ALLOWBLS',
  'SIF&TEES', 'REDUCERS', 'FLANGES', 'EQUIPMNT', 'MISCEL_1', 'UNITS', 'COORDS']);
const EDGE_MM = 1e-6;   // absorbs rounding at plant coordinates of about 1.4e6 mm (note 5.3)
const TIE_MM = 1e-9;    // the engine's numeric tolerance: equal distances are a tie
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function refuse(code, detail) {
  const error = new Error(detail === undefined ? code : code + ':' + detail);
  error.code = code;
  throw error;
}
const byId = (a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b));
const byDistance = (a, b) => a.distance - b.distance || byId(a.target, b.target);
const elementKey = (from, to) => from + '->' + to;

/** §5.1: read one CII file for the map; refuse anything the map cannot read safely. */
export function readCiiForMap({ text, name = '', sha256, side = 'SOURCE' } = {}) {
  if (typeof text !== 'string') refuse('CIIFR_CII_TEXT_REQUIRED');
  if (!/^[a-f0-9]{64}$/i.test(String(sha256 || ''))) refuse('CIIFR_SHA256_REQUIRED');
  const lines = text.split(/\r?\n/);
  const first = lines.find((line) => line.trim());
  if (!first || !/^\s*#\$\s+VERSION\b/i.test(first)) refuse('CIIFR_NOT_CII');
  const headers = lines.map((line) => line.match(/^\s*#\$\s+(\S+)/)?.[1]?.toUpperCase()).filter(Boolean);
  if (!headers.includes('CONTROL') || !headers.includes('ELEMENTS')) refuse('CIIFR_NOT_CII');
  let last = -1;
  for (const header of headers) {
    const at = CII_SECTION_ORDER.indexOf(header);
    if (at < 0) continue;
    if (at <= last) refuse('CIIFR_CII_SECTION_OUT_OF_ORDER', header);
    last = at;
  }
  const versionRow = sectionLines(text, 'VERSION').find((row) => row.trim()) || '';
  const version = Number((versionRow.trim().split(/\s+/)[1] || '').replace(/[dD]/g, 'E'));
  if (version !== 11 && version !== 14) refuse('CIIFR_CII_VERSION_UNSUPPORTED', String(version));
  let graph;
  try { graph = buildOriginalGraph({ text, member: side, sha256: sha256.toLowerCase() }); }
  catch (error) { refuse(String(error.message).split(':')[0], String(error.message).split(':').slice(1).join(':') || undefined); }
  return { side, name, sha256: sha256.toLowerCase(), version, graph,
    units: sectionLines(text, 'UNITS'), nodes: graph.nodes.length, elements: graph.edges.length };
}

/** The UNITS sections must say the same thing; v11 and v14 print the same factor differently. */
export function unitsEqual(a = [], b = []) {
  const rows = (list) => list.map((row) => row.replace(/\s+$/, '')).filter((row) => row.trim());
  const left = rows(a), right = rows(b);
  if (left.length !== right.length) return false;
  const numeric = (row) => /^[\s0-9.+\-EeDd]+$/.test(row);
  const fields = (row) => {
    const out = [];
    for (let at = 2; at < row.length; at += 13) out.push(Number(row.slice(at, at + 13).trim().replace(/[dD]/g, 'E')));
    return out;
  };
  return left.every((row, i) => {
    const other = right[i];
    if (numeric(row) !== numeric(other)) return false;
    if (!numeric(row)) return row.trim() === other.trim();
    const x = fields(row), y = fields(other);
    return x.length === y.length && x.every((v, k) => Number.isFinite(v) && Number.isFinite(y[k]) &&
      Math.abs(v - y[k]) <= 1e-6 * Math.max(1, Math.abs(v), Math.abs(y[k])));
  });
}

/** §5.3/§5.4 ranges: samePlaceMm 0.1-50, movedMm > samePlaceMm and at most 1000, clearGapMm 0-10. */
export function checkMapSettings(settings = {}) {
  const out = { ...DEFAULT_MAP_SETTINGS };
  for (const key of Object.keys(DEFAULT_MAP_SETTINGS)) {
    if (settings[key] === undefined) continue;
    const raw = settings[key];
    // A blank or non-decimal text ('', '0x10', '1e1') is refused, never read as 0 or 16.
    if (typeof raw === 'string' && !/^\s*(?:\d+(?:\.\d*)?|\.\d+)\s*$/.test(raw)) refuse('CIIFR_MAP_SETTING_OUT_OF_RANGE', key);
    const value = Number(raw);
    const [low, high] = MAP_SETTING_RANGES[key];
    if (!Number.isFinite(value) || value < low || value > high) refuse('CIIFR_MAP_SETTING_OUT_OF_RANGE', key);
    out[key] = value;
  }
  if (!(out.movedMm > out.samePlaceMm)) refuse('CIIFR_MAP_SETTING_OUT_OF_RANGE', 'movedMm');
  return out;
}

const placed = (graph, piece) => graph.coordinateFrames[piece]?.coordinateFrame === 'ORIGINAL_CII_COORDS_SEED';

/** §5.2: one pose per typed anchor set; each pose lies in one SOURCE piece and one TARGET piece. */
function buildPoses(S, T, poseInputs = []) {
  const poses = [], seenSource = new Set(), seenTarget = new Set();
  for (const input of poseInputs) {
    const anchors = (input?.anchors || []).map((a) => ({ source: String(a.source), target: String(a.target) }));
    if (!anchors.length) continue;
    for (const a of anchors) {
      // One-to-one across every pose, not only inside one (registerMethodC checks one pose).
      if (seenSource.has(a.source) || seenTarget.has(a.target)) refuse('CIIFR_ANCHOR_REPEATED', a.source + '->' + a.target);
      seenSource.add(a.source); seenTarget.add(a.target);
    }
    if (anchors.length === 2) refuse('CIIFR_TWO_ANCHORS_TWIST_UNDETERMINED');
    const fit = registerMethodC(S, T, anchors);   // throws ANCHORS_CROSS_DISCONNECTED_COMPONENTS
    if (fit.status === 'DEGENERATE_NONCOLLINEAR_BASIS') refuse('CIIFR_ANCHORS_COLLINEAR');
    if (poses.some((p) => p.sourcePiece === fit.sourceComponent)) refuse('CIIFR_POSE_PIECE_REPEATED', String(fit.sourceComponent));
    poses.push({ sourcePiece: fit.sourceComponent, targetPiece: fit.targetComponent, anchors,
      rotation: fit.rotation, translation: fit.translation, status: fit.status,
      anchorResiduals: fit.residuals.map((r) => ({ source: r.source, target: r.target, distance: r.distance })) });
  }
  return poses;
}

/** The (SOURCE piece, TARGET piece, pose) calls of §5.2. */
function pieceCalls(S, T, poses) {
  const placedTargets = T.components.map((_, i) => i).filter((i) => placed(T, i));
  const calls = [];
  S.components.forEach((_, sp) => {
    const pose = poses.find((p) => p.sourcePiece === sp);
    if (pose) {
      const targets = new Set([pose.targetPiece, ...(placed(T, pose.targetPiece) ? placedTargets : [])]);
      for (const tp of targets) calls.push({ sp, tp, pose });
    } else if (placed(S, sp)) {
      for (const tp of placedTargets) calls.push({ sp, tp, pose: null });
    }
  });
  return calls;
}

function engineRows(S, T, call, tolerance) {
  const anchors = call.pose ? call.pose.anchors.filter((a) => S.nodeIndex.get(a.source)?.component === call.sp &&
      T.nodeIndex.get(a.target)?.component === call.tp) : [];
  // Placeholder anchor (§5.2): it only satisfies the engine call; its status is ignored.
  const pose = { anchors: anchors.length ? anchors : [{ source: S.components[call.sp][0], target: T.components[call.tp][0] }],
    sourceComponent: call.sp, targetComponent: call.tp,
    rotation: call.pose?.rotation || I3, translation: call.pose?.translation || [0, 0, 0], status: 'CIIFR_MAP' };
  return findMethodCCandidates(S, T, pose, { x: tolerance, y: tolerance, z: tolerance }).rows;
}

/** Candidates within the SRSS tolerance, merged over every piece call, nearest first. */
function candidatesWithin(S, T, calls, tolerance) {
  const out = new Map();
  for (const call of calls) {
    for (const row of engineRows(S, T, call, tolerance)) {
      if (!out.has(row.source)) out.set(row.source, { sourceWitness: row.originalElements, list: [] });
      for (const alt of row.alternatives) {
        if (alt.distance > tolerance + EDGE_MM) continue;   // the box holds the sphere; cut to the sphere
        out.get(row.source).list.push({ target: alt.target, distance: alt.distance, residual: alt.residual,
          targetWitness: alt.originalElements });
      }
    }
  }
  for (const entry of out.values()) entry.list.sort(byDistance);
  return out;
}

/** Rule (a): one candidate, and no other SOURCE node still in play claims it. */
export function ruleA(cands, claimants) {
  return cands.length === 1 && claimants.get(cands[0].target).length === 1;
}
/** Rule (b): mutual nearest (no ties) and the runner-up at least clearGapMm farther. */
export function ruleB(source, cands, claimants, clearGapMm) {
  const [best, second] = cands;
  if (!best) return false;
  if (second && second.distance - best.distance <= TIE_MM) return false;
  const rivals = claimants.get(best.target);
  if (rivals[0].source !== source) return false;
  const rival = rivals[1];
  if (rival && rival.distance - best.distance <= TIE_MM) return false;
  const runnerUp = Math.min(second ? second.distance : Infinity, rival ? rival.distance : Infinity);
  return runnerUp - best.distance >= clearGapMm - EDGE_MM;
}

const neighbours = (graph, id) => [...new Set((graph.adjacency.get(id) || []).map((l) => l.to))];
/** Rule (c), for exact ties only (two TARGET nodes at the same place, e.g. BM2 10 / 40): the candidate whose
 * TARGET element neighbours are exactly the mapped SOURCE element neighbours wins, when it is the only one
 * on both sides and the next candidate that is not tied is at least clearGapMm farther. */
export function ruleC(source, cands, claimants, clearGapMm, rows, ctx) {
  const [best] = cands;
  if (!best) return null;
  const same = (x, y) => Math.abs(x - y) <= EDGE_MM;
  const tied = cands.filter((c) => same(c.distance, best.distance));
  const next = cands.find((c) => c.distance - best.distance > EDGE_MM);
  if (tied.length < 2 && (claimants.get(best.target) || []).filter((r) => same(r.distance, best.distance)).length < 2) return null;
  if (next && next.distance - best.distance < clearGapMm - EDGE_MM) return null;
  const fits = (s, t) => {
    const mine = neighbours(ctx.S, s);
    if (!mine.length || mine.some((n) => !ctx.mappedOf(n))) return false;
    const want = new Set(mine.map((n) => ctx.mappedOf(n))), have = neighbours(ctx.T, t);
    return have.length === want.size && have.every((n) => want.has(n));
  };
  const winners = tied.filter((c) => fits(source, c.target));
  if (winners.length !== 1) return null;
  const t = winners[0].target;
  // Nobody may be nearer to t; the claimants at the same distance must not fit t.
  if ((claimants.get(t) || []).some((r) => winners[0].distance - r.distance > EDGE_MM)) return null;
  const rivals = (claimants.get(t) || []).filter((r) => r.source !== source && same(r.distance, winners[0].distance));
  if (rivals.some((r) => fits(r.source, t))) return null;
  const otherRival = (claimants.get(t) || []).find((r) => r.source !== source && r.distance - winners[0].distance > EDGE_MM);
  if (otherRival && otherRival.distance - winners[0].distance < clearGapMm - EDGE_MM) return null;
  return winners[0];
}

/** One pass: repeat rounds on the nodes still left until a round maps nothing new. */
function runPass(candidates, sources, targets, settings, ctx) {
  const mapped = new Map();
  ctx = { ...ctx, mappedOf: (n) => mapped.get(n)?.target || ctx.prior.get(n) || null };
  const live = () => {
    const rows = new Map();
    for (const s of sources) {
      if (mapped.has(s)) continue;
      rows.set(s, (candidates.get(s)?.list || []).filter((c) => targets.has(c.target)));
    }
    return rows;
  };
  let rounds = 0;
  for (;;) {
    const rows = live();
    const claimants = new Map();
    for (const [s, cands] of rows) for (const c of cands) {
      if (!claimants.has(c.target)) claimants.set(c.target, []);
      claimants.get(c.target).push({ source: s, distance: c.distance });
    }
    for (const list of claimants.values()) list.sort((a, b) => a.distance - b.distance || byId(a.source, b.source));
    rounds += 1;
    const found = [];
    for (const [s, cands] of rows) {
      if (!cands.length) continue;
      const a = ruleA(cands, claimants);
      if (a || ruleB(s, cands, claimants, settings.clearGapMm)) found.push([s, cands[0], a ? 'a' : 'b']);
    }
    if (!found.length) {
      // Rule (c) runs only when (a) and (b) map nothing more, so it sees the most mapped neighbours.
      for (const [s, cands] of rows) {
        const c = ruleC(s, cands, claimants, settings.clearGapMm, rows, ctx);
        if (c) found.push([s, c, 'c']);
      }
      const seen = new Map();
      for (const [, c] of found) seen.set(c.target, (seen.get(c.target) || 0) + 1);
      for (let i = found.length - 1; i >= 0; i--) if (seen.get(found[i][1].target) > 1) found.splice(i, 1);
    }
    for (const [s, c, rule] of found) {
      mapped.set(s, { ...c, rule, round: rounds });
      targets.delete(c.target);
    }
    if (!found.length) return { mapped, rounds, left: live() };
  }
}

/** §5.5 element only: the engine's projection onto a TARGET element (a call with a zero box). */
function elementOnly(S, T, calls, ids, samePlaceMm) {
  const best = new Map();
  if (!ids.size) return best;
  for (const call of calls) {
    for (const row of engineRows(S, T, call, 0)) {
      if (!ids.has(row.source) || !row.segment) continue;
      const cur = best.get(row.source);
      if (!cur || row.segment.distance < cur.distance - TIE_MM) best.set(row.source, row.segment);
    }
  }
  for (const [id, seg] of best) {
    // The engine clamps the projection to the element ends: a station at (or near) an end is a TARGET node, not an element.
    const inside = seg.stationMm > samePlaceMm + EDGE_MM && seg.lengthMm - seg.stationMm > samePlaceMm + EDGE_MM;
    if (seg.distance > samePlaceMm + EDGE_MM || !inside) best.delete(id);
  }
  return best;
}

const pickList = (picks) => picks instanceof Map ? picks : new Map(Object.entries(picks || {}));

/** §5: the node map, the element map and the counts, as the map file (§5.8) holds them. */
export function mapCiiPair(source, target, settingsInput = {}, options = {}) {
  const settings = checkMapSettings(settingsInput);
  if (!unitsEqual(source.units, target.units)) refuse('CIIFR_UNITS_DIFFER');
  const S = source.graph, T = target.graph;
  const poses = buildPoses(S, T, options.poses);
  const calls = pieceCalls(S, T, poses);
  const rows = new Map();
  const anchored = new Map();
  for (const pose of poses) for (const a of pose.anchors) {
    const xyz = registeredMethodCPoint(pose, S.nodeIndex.get(a.source).xyz);
    const residual = T.nodeIndex.get(a.target).xyz.map((v, i) => v - xyz[i]);
    anchored.set(a.source, a.target);
    rows.set(a.source, { source: a.source, target: a.target, status: STATUS.ANCHOR, residual,
      distance: Math.hypot(...residual), candidates: [], decidedBy: 'USER' });
  }
  const targetsLeft = new Set(T.nodes.map((n) => n.id).filter((id) => ![...anchored.values()].includes(id)));
  const sourceIds = S.nodes.map((n) => n.id).filter((id) => !anchored.has(id));

  // Pass 1: same place.
  const near = candidatesWithin(S, T, calls, settings.samePlaceMm);
  const pass1 = runPass(near, sourceIds, targetsLeft, settings, { S, T, prior: anchored });
  const reserved = new Set();
  const pass2Sources = [];
  for (const [s, cands] of pass1.left) {
    if (cands.length) { cands.forEach((c) => reserved.add(c.target)); continue; }
    pass2Sources.push(s);
  }
  // Pass 2: moved, on the SOURCE nodes with no pass-1 candidate, never offered a reserved TARGET node.
  const pass2Targets = new Set([...targetsLeft].filter((t) => !reserved.has(t)));
  const far = candidatesWithin(S, T, calls, settings.movedMm);
  const prior2 = new Map([...anchored, ...[...pass1.mapped].map(([s, c]) => [s, c.target])]);
  const pass2 = runPass(far, pass2Sources, pass2Targets, settings, { S, T, prior: prior2 });
  for (const t of pass2.mapped.values()) targetsLeft.delete(t.target);

  const witness = (map, s) => map.get(s)?.sourceWitness || S.nodeIndex.get(s)?.incident?.map((i) => S.edges[i]?.witness) || [];
  const autoRow = (s, c, kind) => ({ source: s, target: c.target, status: kind, residual: c.residual,
    distance: c.distance, candidates: [], sourceWitness: witness(near, s), targetWitness: c.targetWitness,
    decidedBy: 'AUTO', rule: c.rule, pass: kind === STATUS.SAME ? 1 : 2, round: c.round });
  for (const [s, c] of pass1.mapped) rows.set(s, autoRow(s, c, STATUS.SAME));
  for (const [s, c] of pass2.mapped) rows.set(s, autoRow(s, c, STATUS.MOVED));
  const pickRow = (s, cands, pass) => ({ source: s, target: null, status: STATUS.PICK, residual: null, distance: null,
    candidates: cands.map((c) => ({ target: c.target, distance: c.distance })), sourceWitness: witness(near, s),
    targetWitness: [], decidedBy: 'AUTO', pass });
  for (const [s, cands] of pass1.left) if (cands.length) rows.set(s, pickRow(s, cands, 1));
  const leftovers = new Set();
  for (const [s, cands] of pass2.left) {
    if (cands.length) rows.set(s, pickRow(s, cands, 2));
    else leftovers.add(s);
  }
  const onElement = elementOnly(S, T, calls, leftovers, settings.samePlaceMm);
  const placedSource = new Set(calls.map((c) => c.sp));
  for (const s of leftovers) {
    const seg = onElement.get(s);
    rows.set(s, { source: s, target: null, status: seg ? STATUS.ELEMENT_ONLY : STATUS.ONLY_SOURCE,
      residual: seg ? seg.residual : null, distance: seg ? seg.distance : null, candidates: [],
      sourceWitness: witness(near, s), targetWitness: seg ? [seg.witness] : [], decidedBy: 'AUTO',
      onTargetElement: seg ? elementKey(seg.between[0], seg.between[1]) : null,
      targetElement: seg ? seg.element + 1 : null, stationMm: seg ? seg.stationMm : null,
      note: placedSource.has(S.nodeIndex.get(s).component) ? undefined : 'RELATIVE_PIECE_NEEDS_ANCHORS' });
  }

  // The user's picks (only among the row's candidates, never a TARGET node already mapped).
  const rejected = [];
  const usedTargets = new Set([...rows.values()].map((r) => r.target).filter(Boolean));
  for (const [s, t] of pickList(options.picks)) {
    const row = rows.get(String(s)), pick = String(t);
    const cand = row?.status === STATUS.PICK && row.candidates.find((c) => c.target === pick);
    if (!cand || usedTargets.has(pick)) { rejected.push({ source: String(s), target: pick, reason: 'CIIFR_PICK_NOT_A_FREE_CANDIDATE' }); continue; }
    const xyz = registeredMethodCPoint(poses.find((p) => p.sourcePiece === S.nodeIndex.get(row.source).component) ||
      { rotation: I3, translation: [0, 0, 0] }, S.nodeIndex.get(row.source).xyz);
    const residual = T.nodeIndex.get(pick).xyz.map((v, i) => v - xyz[i]);
    Object.assign(row, { target: pick, status: cand.distance <= settings.samePlaceMm + EDGE_MM ? STATUS.SAME : STATUS.MOVED,
      residual, distance: cand.distance, decidedBy: 'USER',
      targetWitness: T.nodeIndex.get(pick).incident.map((i) => T.edges[i]?.witness) });
    usedTargets.add(pick);
  }
  for (const s of options.unticks || []) {
    const row = rows.get(String(s));
    if (row && row.target && (row.status === STATUS.SAME || row.status === STATUS.MOVED)) row.decidedBy = 'UNTICKED';
    else rejected.push({ source: String(s), reason: 'CIIFR_UNTICK_NOT_A_MAPPED_PAIR' });
  }

  const openPickTargets = new Set([...rows.values()].filter((r) => r.status === STATUS.PICK && !r.target)
    .flatMap((r) => r.candidates.map((c) => c.target)));
  const nodes = [...rows.values()].sort((a, b) => byId(a.source, b.source));
  const mappedTargets = new Set(nodes.map((r) => r.target).filter(Boolean));
  for (const n of [...T.nodes].sort((a, b) => byId(a.id, b.id))) {
    if (mappedTargets.has(n.id) || openPickTargets.has(n.id)) continue;
    nodes.push({ source: null, target: n.id, status: STATUS.ONLY_TARGET, residual: null, distance: null,
      candidates: [], sourceWitness: [], targetWitness: n.incident.map((i) => T.edges[i]?.witness), decidedBy: 'AUTO' });
  }
  const used = nodeCorrespondence({ nodes });
  const elements = elementMap(S, T, used);
  const pass1Mapped = [...pass1.mapped.keys()].length;
  const count = (status, unticked = false) => nodes.filter((r) => r.status === status &&
    (r.decidedBy === 'UNTICKED') === unticked && (status !== STATUS.PICK || !r.target)).length;
  const elementCount = (status) => elements.filter((e) => e.status === status).length;
  return {
    schema: NODE_MAP_SCHEMA,
    createdAt: options.createdAt || new Date().toISOString(),
    tool: options.tool || 'XCU CIIFR Compare & Transfer M1',
    source: { name: source.name, sha256: source.sha256, version: source.version, nodes: source.nodes, elements: source.elements },
    target: { name: target.name, sha256: target.sha256, version: target.version, nodes: target.nodes, elements: target.elements },
    settings: { ...settings, frame: poses.length ? 'ANCHORS' : 'PLANT', poses },
    anchorRequest: pass1Mapped < 0.5 * S.nodes.length,
    passRounds: { pass1: pass1.rounds, pass2: pass2.rounds },
    nodes, elements,
    rejected,
    counts: {
      samePlace: count(STATUS.SAME), moved: count(STATUS.MOVED), yourPick: count(STATUS.PICK),
      elementOnly: count(STATUS.ELEMENT_ONLY), onlyInSource: count(STATUS.ONLY_SOURCE),
      onlyInTarget: count(STATUS.ONLY_TARGET), anchor: count(STATUS.ANCHOR),
      unticked: count(STATUS.SAME, true) + count(STATUS.MOVED, true),
      elements: { mapped: elementCount(ELEMENT_STATUS.MAPPED), reversed: elementCount(ELEMENT_STATUS.REVERSED),
        split: elementCount(ELEMENT_STATUS.SPLIT), merged: elementCount(ELEMENT_STATUS.MERGED),
        ambiguous: elementCount(ELEMENT_STATUS.AMBIGUOUS), notMapped: elementCount(ELEMENT_STATUS.NOT_MAPPED) } },
  };
}

/** SOURCE node -> TARGET node for the pairs the report and transfer may use (never unticked or open picks). */
export function nodeCorrespondence(map) {
  const out = new Map();
  for (const row of map.nodes) {
    if (!row.source || !row.target || row.decidedBy === 'UNTICKED') continue;
    if (![STATUS.SAME, STATUS.MOVED, STATUS.ANCHOR].includes(row.status)) continue;
    out.set(String(row.source), String(row.target));
  }
  return out;
}

function groups(edges) {
  const out = new Map();
  for (const edge of edges) {
    const key = elementKey(edge.from, edge.to);
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(edge);
  }
  return out;
}

/** TARGET path from a to b through TARGET nodes nobody maps to (an element split in TARGET). */
function splitPath(T, a, b, mappedTargets) {
  const previous = new Map([[a, null]]), queue = [a];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    if (node === b) break;
    if (node !== a && mappedTargets.has(node)) continue;
    for (const { to, edge } of T.adjacency.get(node) || []) {
      if (previous.has(to) || (to !== b && mappedTargets.has(to))) continue;
      previous.set(to, { node, edge });
      queue.push(to);
    }
  }
  if (!previous.has(b)) return null;
  const path = [];
  for (let at = b; at !== a; at = previous.get(at).node) path.unshift(previous.get(at).edge);
  return path.length >= 2 ? path : null;
}

/** From a SOURCE edge, walk through SOURCE-only nodes of degree 2 to the mapped node at that end. */
function walkToMapped(S, edge, start, used) {
  let node = start, via = edge;
  const seen = new Set();
  while (!used.has(node)) {
    const links = S.adjacency.get(node) || [];
    if (links.length !== 2 || seen.has(node)) return null;
    seen.add(node);
    const next = links.find((l) => l.edge !== via) || null;
    if (!next) return null;
    via = next.edge; node = next.to;
  }
  return node;
}

/** §5.6: the element map, derived from the node map; never typed in. */
export function elementMap(S, T, used) {
  const sGroups = groups(S.edges), tGroups = groups(T.edges);
  const mappedTargets = new Set(used.values());
  const ordinal = (edge) => sGroups.get(elementKey(edge.from, edge.to)).indexOf(edge);
  const row = (edge, status, targetEdge = null, extra = {}) => ({ source: elementKey(edge.from, edge.to),
    sourceElement: edge.index + 1, target: targetEdge ? elementKey(targetEdge.from, targetEdge.to) : null,
    targetElement: targetEdge ? targetEdge.index + 1 : null, status, ...extra });
  return S.edges.map((edge) => {
    const f = used.get(edge.from), t = used.get(edge.to);
    const sameKey = sGroups.get(elementKey(edge.from, edge.to));
    if (f && t) {
      const direct = tGroups.get(elementKey(f, t)) || [];
      if (direct.length) return direct.length === sameKey.length ?
        row(edge, ELEMENT_STATUS.MAPPED, direct[ordinal(edge)]) : row(edge, ELEMENT_STATUS.AMBIGUOUS);
      const reversed = tGroups.get(elementKey(t, f)) || [];
      if (reversed.length) return reversed.length === sameKey.length ?
        row(edge, ELEMENT_STATUS.REVERSED, reversed[ordinal(edge)]) : row(edge, ELEMENT_STATUS.AMBIGUOUS);
      const path = splitPath(T, f, t, mappedTargets);
      if (path) return row(edge, ELEMENT_STATUS.SPLIT, null,
        { targetPath: path.map((e) => elementKey(e.from, e.to)), targetElements: path.map((e) => e.index + 1) });
      return row(edge, ELEMENT_STATUS.NOT_MAPPED, null, { reason: 'NO_TARGET_ELEMENT_BETWEEN_MAPPED_ENDS' });
    }
    const a = walkToMapped(S, edge, edge.from, used), b = walkToMapped(S, edge, edge.to, used);
    if (a && b && a !== b) {
      const ta = used.get(a), tb = used.get(b);
      const one = [...(tGroups.get(elementKey(ta, tb)) || []), ...(tGroups.get(elementKey(tb, ta)) || [])];
      if (one.length === 1) return row(edge, ELEMENT_STATUS.MERGED, one[0], { mergedBetween: [a, b] });
    }
    return row(edge, ELEMENT_STATUS.NOT_MAPPED, null, { reason: 'AN_END_NOT_MAPPED' });
  });
}

const mm = (v) => (Number.isFinite(v) ? Number(v.toFixed(4)).toString() : '—');
/** The "Selected pair" text (§10.3), in the layout of CIIFR_GEO's readableSelection. */
export function selectedPairText(map, row) {
  if (!row) return 'Select a row of the map.';
  const lines = [(row.source ? 'SOURCE NODE ' + row.source : 'SOURCE NODE —') + ' → TARGET NODE ' + (row.target || '—') +
    '   ' + row.status + (row.decidedBy === 'UNTICKED' ? ' (unticked, not used)' : row.decidedBy === 'USER' ? ' (your choice)' : '') +
    (row.rule ? ' · rule (' + row.rule + ')' : '')];
  if (row.residual) lines.push('ΔX ' + mm(row.residual[0]) + ' · ΔY ' + mm(row.residual[1]) + ' · ΔZ ' + mm(row.residual[2]) +
    ' mm · distance ' + mm(row.distance) + ' mm');
  const others = row.candidates.filter((c) => c.target !== row.target).map((c) => c.target + ' (' + mm(c.distance) + ')');
  lines.push('Other NODE candidates: ' + (others.join(', ') || 'none'));
  if (row.onTargetElement) lines.push('Lies on TARGET ELEMENT ' + row.onTargetElement + ' (element ' + row.targetElement +
    ') at station ' + mm(row.stationMm) + ' mm; it does not create a TARGET NODE.');
  if (row.note) lines.push('Note: ' + row.note);
  if (row.sourceWitness?.length) lines.push('SOURCE ELEMENT witnesses: ' + row.sourceWitness.join(' · '));
  if (row.targetWitness?.length) lines.push('TARGET ELEMENT witnesses: ' + row.targetWitness.join(' · '));
  return lines.join('\n');
}

/** §5.8: the map file text. */
export function nodeMapJsonText(map) {
  return JSON.stringify(map, null, 1) + '\n';
}

/** §5.8: load a saved map with the same two files; keep picks and unticks whose candidates did not change. */
export function loadNodeMap(saved, source, target, overrides = {}) {
  const json = typeof saved === 'string' ? JSON.parse(saved) : saved;
  if (json?.schema !== NODE_MAP_SCHEMA) refuse('CIIFR_MAP_SCHEMA_UNSUPPORTED');
  if (json.source?.sha256 !== source.sha256 || json.target?.sha256 !== target.sha256) refuse('CIIFR_MAP_SHA_MISMATCH');
  const { frame, poses: savedPoses, ...savedSettings } = json.settings || {};
  const settings = { ...savedSettings, ...(overrides.settings || {}) };
  const poses = overrides.poses ?? (savedPoses || []).map((p) => ({ anchors: p.anchors }));
  const base = mapCiiPair(source, target, settings, { poses, createdAt: overrides.createdAt, tool: overrides.tool });
  const baseRows = new Map(base.nodes.filter((r) => r.source).map((r) => [r.source, r]));
  const ids = (list) => list.map((c) => c.target).sort(byId).join(',');
  const picks = new Map(), unticks = [], changed = [];
  for (const row of json.nodes || []) {
    if (!row.source) continue;
    const now = baseRows.get(row.source);
    if (row.decidedBy === 'USER' && row.status !== STATUS.ANCHOR) {
      if (now?.status === STATUS.PICK && ids(now.candidates) === ids(row.candidates)) picks.set(row.source, row.target);
      else changed.push({ source: row.source, kind: 'pick', target: row.target, reason: 'CIIFR_CANDIDATES_CHANGED' });
    } else if (row.decidedBy === 'UNTICKED') {
      if (now?.decidedBy === 'AUTO' && now.target === row.target) unticks.push(row.source);
      else if (now?.status === STATUS.PICK && row.candidates?.length && ids(now.candidates) === ids(row.candidates)) {
        picks.set(row.source, row.target); unticks.push(row.source);   // a user pick, then unticked
      }
      else changed.push({ source: row.source, kind: 'untick', target: row.target, reason: 'CIIFR_PAIR_CHANGED' });
    }
  }
  // (S1) With no pick and no untick carried, the second call is the first one again (same inputs, nothing random; only
  // createdAt, when the caller gives none, would be a moment later): reuse it.
  const map = picks.size || unticks.length
    ? mapCiiPair(source, target, settings, { poses, picks, unticks, createdAt: overrides.createdAt, tool: overrides.tool }) : base;
  const settingsChanged = ['samePlaceMm', 'movedMm', 'clearGapMm'].some((k) => map.settings[k] !== Number(savedSettings[k]))
    || JSON.stringify(poses.map((p) => p.anchors)) !== JSON.stringify((savedPoses || []).map((p) => p.anchors));
  return { map, changed, settingsChanged };
}
