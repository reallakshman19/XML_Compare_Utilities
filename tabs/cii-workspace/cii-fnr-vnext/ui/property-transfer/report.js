/* CIIFR Compare & Transfer, step M2: the compare report between two CII files.
 * Concept note CIIFR-PROPERTY-MAP-CN-01 Rev 2.2, section 6. Read-only: never writes CII bytes.
 * The node map (map.js) is handed to the existing CII Workspace engine as its node and element
 * correspondence; the engine's own custody, component, identity, delta and restraint-pairing steps run
 * unchanged. Only the engine's correspondence search (Method A/B propagation from every seed, about
 * 37 s on EF-05) is replaced, because the map already is that correspondence.
 * M2b-1 (note Rev 2.4): the Bends family is read exactly by element pointer (aux-records.js) and compared by aux-compare.js;
 * the engine and the shared parser are not changed.
 * M2b-2 (note Rev 2.5): reducers, flanges and allowables are read and compared the same way (version-keyed layouts);
 * expansion joints, uniform loads, wind and offsets have no measured layout, so a file that has any is named, not compared.
 * M2b-3 (note Rev 2.6): displacements and forces are read exactly (node vector records) and compared per mapped node by
 * vector-compare.js.
 * M2b-4 (note Rev 2.7): the engine's hanger rows (presence, count at node) are shown as the Hangers family; the hanger record
 * fields and the nozzles are read exactly from MISCEL_1 (miscel-records.js) and equipment by element pointer (aux-records.js),
 * and all three are compared per mapped node by vector-compare.js. */
import { intakeCiiWorkspaceDocument } from '../../../cii-workspace-intake.js';
import { adaptCiiDocumentToTopologyGraph } from '../../../cii-workspace-topology-adapter.js';
import { applyCiiNodeCustodyGates } from '../../../cii-workspace-node-custody.js';
import { attachCiiComponentCorrespondence } from '../../../cii-workspace-components.js';
import { bindCiiCorrespondenceIdentity } from '../../../cii-workspace-identity.js';
import { buildCiiEngineeringDeltas } from '../../../cii-workspace-engineering-delta.js';
import { augmentCiiEngineeringDeltasWithWriter1BFields } from '../../../cii-workspace-writer1b-deltas.js';
import { augmentCiiEngineeringDeltasWithRestraintPairing } from '../../../cii-workspace-restraint-transfer.js';
import { augmentCiiEngineeringDeltasWithRestraintSlots } from '../../../cii-workspace-restraint-slot-transfer.js';
import { augmentCiiEngineeringDeltasWithWriter1CSifFields } from '../../../cii-workspace-writer1c-sif-deltas.js';
import { NODE_MAP_SCHEMA, STATUS, ELEMENT_STATUS, nodeCorrespondence, readCiiForMap } from './map.js';
import { latin1Text } from './report-text.js';
import { readAuxRecords, presentUnmeasuredFamilies } from './aux-records.js';
import { compareAuxFamily } from './aux-compare.js';
import { compareNodeVectors, compareNodeRecords, LABEL, NODE_VALUES } from './vector-compare.js';
import { planRecordField, RECORD_FAMILIES } from './record-writer.js';
import { readMiscelRecords } from './miscel-records.js';
import { nodeLikeEquipmentNodes } from './equipment-rule.js';
export { CSV_COLUMNS, latin1Text, elementRecordLines, reportCsvText, reportJsonText } from './report-text.js';

export const COMPARE_REPORT_SCHEMA = 'CIIFR.CompareReport.v1';
export const GEOMETRY_TOLERANCE_MM = 0.01;   // note 6.3, the engine's geometry tolerance
export const OUTCOME = Object.freeze({
  SAME: 'same', CHANGED: 'changed', ONLY_SOURCE: 'only in SOURCE', ONLY_TARGET: 'only in TARGET',
  NOT_MAPPED: 'not mapped', HELD: 'held' });
// Note 6.2 rows 1-6 and 12 (M2). Engine category -> report family. Row 7 (Bends, M2b-1) is read by aux-records.js.
export const FAMILY = Object.freeze({
  PROCESS: 'Process', PIPE_SIZE: 'Pipe size and wall', WALL: 'Pipe size and wall', RESTRAINT: 'Restraints',
  WEIGHT_RIGID: 'Rigids', SIF_TEE: 'SIF & tees', NODE_NAME: 'Node names', GEOMETRY: 'Geometry', HANGER: 'Hangers' });
export const FAMILY_ORDER = Object.freeze(['Process', 'Pipe size and wall', 'Restraints', 'Rigids', 'SIF & tees',
  'Node names', 'Bends', 'Reducers', 'Flanges', 'Allowables', 'Displacements', 'Forces', 'Hangers', 'Nozzles', 'Equipment', 'Geometry', 'Not compared']);
// The exact-record families of note 6.2 rows 7, 8 and 11 (aux-records.js key -> report family), in report order.
const AUX_FAMILIES = Object.freeze([['BEND', 'Bends'], ['REDUCER', 'Reducers'], ['FLANGE', 'Flanges'], ['ALLOWABLE', 'Allowables']]);
// The node-owned exact-record families of note 6.2 rows 9 and 10 (M2b-3, M2b-4), compared per mapped node.
const VECTOR_FAMILIES = Object.freeze([['DISPLMNT', 'Displacements'], ['FORCMNT', 'Forces'], ['EQUIPMNT', 'Equipment']]);
// The engine hanger layouts whose IHGRNODE row is the one miscel-records.js reads (cii-workspace-hanger.js HANGER_LAYOUTS).
const HANGER_FIELD_LAYOUTS = new Set(['CAESAR_SYNCHRONIZER_IHGRNODE_FIRST', 'MULTIPLE_LAYOUTS_SAME_IHGRNODE']);
const RESTRAINT_RECORD_SET = 'Qualified restraint numeric record set';
const RESTRAINT_PAIRING = 'Qualified restraint record pairing';
// The restraint data rows of note 6.2 row 3 (the engine's other RESTRAINT rows are Writer plan state, not data).
const RESTRAINT_PROPERTIES = new Set(['Restraint presence', 'Restraint code set', 'Restraint stiffness values', 'Restraint gap values',
  'Restraint friction values', 'Restraint direction-cosine set', RESTRAINT_RECORD_SET, RESTRAINT_PAIRING]);
const ENGINE_NODE_LOCATION = 'Node location (native basis)';
// Engine capability families (cii-workspace-engineering-delta.js capabilityLimitations) that feed an M2 family.
const ENGINE_LIMIT_FAMILY = Object.freeze({ restraints: 'Restraints', sifTee: 'SIF & tees', hangers: 'Hangers' });
const AUTHORITY = 'CIIFR_NODE_MAP';
// The limits this report states with every download (note 6.4: "the limitations list").
export const REPORT_LIMITS = Object.freeze([
  'Hanger presence and count at a node come from the engine; the fields of each hanger (HGRDAT 11 values, TAG, GUID, IHGRFREE 1-4, IHGRNUM, IHGRTABLE, IHGRSHORT, IHGRCN) are compared per mapped node as stored, TAG and GUID as text. A node with more than one hanger, nozzle or equipment record on one side is held: records are never paired by order.',
  'Hanger fields are compared only when the engine reads the hangers in the CAESAR layout (IHGRNODE first) with the same nodes; any other layout leaves them not compared (named). The MISCEL_1 run-option rows are not per record and are not compared.',
  'Nozzle and equipment values are labelled by place in the record (row and field), because no writer names them. Hangers, nozzles and equipment are measured on v11 only: a v14 file with any of them is BLOCKED (named).',
  'Displacements and forces are compared per mapped node, vector by vector (9 vectors of 6 values), as stored; 9999.99 is shown as "not set" and differs from 0. A node with more than one displacement or force record on one side is held: records are never paired by order.',
  'Displacement values are named DX, DY, DZ, RX, RY, RZ (as the 3DC writer stores them); force values are labelled by position (value 1-6), because no writer confirms their order. The second node slot of a record, never filled in a public file, is compared like the first.',
  'Expansion joints, uniform loads, wind and offsets are never compared: no public file has a record of them, so their layout is not measured. A file that has any is named under the limitations.',
  'Reducers and allowables have a different record layout in v11 and v14; a v11 against v14 pair does not compare them (BLOCKED, named). Flanges are measured on v14 only.',
  'Reducer, flange and allowables fields without a known name are compared as stored and labelled by row and field.',
  'The fields of a reducer or flange on a reversed element are held: the far end changes with the direction; whether the record exists is compared. Allowables do not depend on the direction.',
  'Bend node fields (node 1-3) are compared as an offset from the TO node of their element: they are not element nodes, so the node map cannot translate them.',
  'The fields of a bend on a reversed element are held: the bend belongs to the TO end, so its fields do not line up; whether the bend exists is compared.',
  'Bend type codes and angle codes (e.g. -2.0202) are compared as stored; their meaning is not mapped.',
  'Only elements the map marks mapped, reversed or split are compared; merged, ambiguous and not-mapped elements are listed under "Not compared".',
  'A split element (TARGET broke it into pieces, M4e) is compared piece by piece for its element-wide values (temperatures, pressures, densities, insulation, corrosion, OD and wall: every piece holds its own copy); OD is not written to a piece. Two geometry rows check its pieces (0.01 mm): they add up to it, and every break point lies on it, in order; a piece that does not shows as a geometry difference. Its pieces must be of one OD, keep its direction and belong to no other split element, or it is listed under "Not compared" (SPLIT_PIECES_SIZE_DIFFERS, SPLIT_PIECE_REVERSED, SPLIT_PIECE_SHARED). Its rigids, SIF & tees, bends, reducers, flanges and allowables are held (SPLIT_ELEMENT_END_DATA_HELD): they belong to one end or are carried by a pointer, so they are not compared per piece. Restraints and node names are compared per node, as for every element.',
  'Restraint type codes are compared as codes; their meaning is not mapped.',
  'Node position is compared in the map frame (plant COORDS, or the anchor pose); element vectors are compared as stored, without the pose rotation.',
  '"same" rows are counted per family, not listed.',
]);

function refuse(code, detail) {
  const error = new Error(detail === undefined ? code : code + ':' + detail);
  error.code = code;
  throw error;
}
const stripElementId = (id) => String(id || '').replace(/^E\d+:/, '');
const round4 = (v) => (finite(v) ? Number(v.toFixed(4)) : v);
const xyzText = (xyz) => (Array.isArray(xyz) ? '(' + xyz.map(round4).join(', ') + ')' : '');
const finite = (v) => (typeof v === 'number' && Number.isFinite(v));

/** Map statuses ranked for an element's two ends: the weaker end names the element. */
const STATUS_RANK = { [STATUS.SAME]: 0, [STATUS.ANCHOR]: 1, [STATUS.MOVED]: 2 };

/** Build the engine correspondence (CIIWorkspaceCorrespondence.v1) from a node map. */
// M4e (note §5.6): the families compared on each piece of a split element (element-wide values, every piece holds its copy).
const SPLIT_PIECE_FAMILIES = new Set(['Process', 'Pipe size and wall']);
// The element-keyed families held on a split element: tied to one end or carried by a pointer (note §5.6).
const SPLIT_HELD_FAMILIES = Object.freeze(['Rigids', 'SIF & tees', 'Bends', 'Reducers', 'Flanges', 'Allowables']);
export const SPLIT_CODES = Object.freeze({ END_DATA_HELD: 'SPLIT_ELEMENT_END_DATA_HELD', SIZE_DIFFERS: 'SPLIT_PIECES_SIZE_DIFFERS',
  REVERSED: 'SPLIT_PIECE_REVERSED', SHARED: 'SPLIT_PIECE_SHARED' });
const SPLIT_HELD_WHY = Object.freeze({ [SPLIT_CODES.SIZE_DIFFERS]: 'the pieces differ in OD',
  [SPLIT_CODES.REVERSED]: 'a piece is stored against the element', [SPLIT_CODES.SHARED]: 'a piece is also a piece of another split element' });
export const SPLIT_SUM_PROPERTY = 'Split pieces add up to the element';
// (Review round 1, S1) The break points must lie on the SOURCE element, in order: pieces that add up but turn off the line
// (a dog-leg) or run past an end and back are a geometry difference, never "same".
export const SPLIT_LINE_PROPERTY = 'Split break points on the element';

/** (Review round 1, S2) TARGET elements that are a piece of more than one split element (e.g. a tee moved to a new node). */
export function sharedSplitPieces(map) {
  const uses = new Map();
  for (const e of map.elements) {
    if (e.status === ELEMENT_STATUS.SPLIT) for (const n of e.targetElements || []) uses.set(n, (uses.get(n) || 0) + 1);
  }
  return new Set([...uses].filter(([, k]) => k > 1).map(([n]) => n));
}
const edgesByNumber = (graph) => new Map((graph.edges || []).map((edge) => [Number(edge.parsedElementIndex) + 1, edge]));

/**
 * M4e: the TARGET pieces of a split map element, in path order (SOURCE FROM to SOURCE TO), and why it is held if it is.
 * A piece stored against the path is a reversed piece; pieces of more than one OD are a size change (a reducer TARGET put in).
 * output: { source (SOURCE edge), pieces (TARGET edges), held: null | SPLIT_CODES value }.
 */
export function splitPieces(e, pairs, sEdges, tEdges, shared = new Set()) {
  const s = sEdges.get(e.sourceElement);
  if (!s || `${s.from}->${s.to}` !== e.source) refuse('CIIFR_REPORT_ELEMENT_ORDER_MISMATCH', 'SOURCE ' + e.sourceElement);
  const pieces = (e.targetElements || []).map((n, i) => {
    const t = tEdges.get(n);
    if (!t || `${t.from}->${t.to}` !== e.targetPath?.[i]) refuse('CIIFR_REPORT_ELEMENT_ORDER_MISMATCH', 'TARGET ' + n);
    return t;
  });
  let at = String(pairs.get(String(s.from))), reversed = false;
  for (const t of pieces) {
    if (String(t.from) === at) at = String(t.to);
    else { reversed = true; at = String(t.from); }
  }
  const od = pieces.map((t) => Number(t.diameter));
  const differs = od.some((d) => !(Math.abs(d - od[0]) <= GEOMETRY_TOLERANCE_MM));
  const sharing = (e.targetElements || []).some((n) => shared.has(n));
  return { source: s, pieces, held: sharing ? SPLIT_CODES.SHARED : reversed ? SPLIT_CODES.REVERSED : differs ? SPLIT_CODES.SIZE_DIFFERS : null };
}

export function mapToCorrespondence(map, sourceGraph, targetGraph) {
  const pairs = nodeCorrespondence(map);
  const nodeRowOf = new Map(map.nodes.filter((r) => r.source).map((r) => [String(r.source), r]));
  const nodeRows = [...pairs].map(([s, t]) => {
    const row = nodeRowOf.get(s);
    return { correspondenceId: `ciifr-node:${s}:${t}`, kind: 'NODE', sourceNodeId: s, targetNodeId: t,
      status: 'LOCKED', authority: AUTHORITY, basisMethod: AUTHORITY,
      evidence: { mapStatus: row.status, decidedBy: row.decidedBy, rule: row.rule || null } };
  });
  const sEdges = edgesByNumber(sourceGraph), tEdges = edgesByNumber(targetGraph), shared = sharedSplitPieces(map);
  const elementRows = [];
  for (const e of map.elements) {
    // M4e: a split element is one 1:1 row per piece (the engine compares each piece against the SOURCE element); a held
    // split gives none (listed under "Not compared").
    if (e.status === ELEMENT_STATUS.SPLIT) {
      const split = splitPieces(e, pairs, sEdges, tEdges, shared);
      if (split.held) continue;
      split.pieces.forEach((t, i) => elementRows.push({ correspondenceId: `ciifr-element:${split.source.elementId}:${t.elementId}`,
        kind: 'ELEMENT', sourceElementId: split.source.elementId, targetElementIds: [t.elementId], status: 'HIGH', authority: AUTHORITY,
        basisMethod: AUTHORITY, evidence: { mapElementStatus: e.status, sourceElement: e.sourceElement, targetElement: e.targetElements[i],
          piece: i + 1, pieces: split.pieces.length } }));
      continue;
    }
    if (![ELEMENT_STATUS.MAPPED, ELEMENT_STATUS.REVERSED].includes(e.status)) continue;
    const s = sEdges.get(e.sourceElement), t = tEdges.get(e.targetElement);
    // The engine's parser and the map's reader must agree on the element record order (G1).
    if (!s || `${s.from}->${s.to}` !== e.source) refuse('CIIFR_REPORT_ELEMENT_ORDER_MISMATCH', 'SOURCE ' + e.sourceElement);
    if (!t || `${t.from}->${t.to}` !== e.target) refuse('CIIFR_REPORT_ELEMENT_ORDER_MISMATCH', 'TARGET ' + e.targetElement);
    elementRows.push({ correspondenceId: `ciifr-element:${s.elementId}:${t.elementId}`, kind: 'ELEMENT',
      sourceElementId: s.elementId, targetElementIds: [t.elementId], status: 'HIGH', authority: AUTHORITY,
      basisMethod: AUTHORITY, evidence: { mapElementStatus: e.status, sourceElement: e.sourceElement, targetElement: e.targetElement } });
  }
  return { schema: 'CIIWorkspaceCorrespondence.v1', status: 'READY', combination: AUTHORITY, blockers: [],
    ambiguityRetained: false, conflicts: [], targetCustodyConflicts: [], nodeRows, elementRows };
}

/** Run the engine's compare steps on a correspondence (core.js createCiiWorkspaceCommonAnalysis + projection, minus the search). */
function engineDeltas(sourceDocument, targetDocument, sourceGraph, targetGraph, mapCorrespondence) {
  const gated = applyCiiNodeCustodyGates(mapCorrespondence, sourceGraph);
  const withComponents = attachCiiComponentCorrespondence(gated, sourceGraph, targetGraph);
  const correspondence = bindCiiCorrespondenceIdentity(withComponents, sourceDocument, targetDocument, []);
  const options = { geometryTransform: null };
  const base = buildCiiEngineeringDeltas(sourceDocument, targetDocument, sourceGraph, targetGraph, correspondence, options);
  const fields = augmentCiiEngineeringDeltasWithWriter1BFields(base, sourceGraph, targetGraph, correspondence, options);
  const paired = augmentCiiEngineeringDeltasWithRestraintPairing(fields, sourceDocument, targetDocument, correspondence, options);
  const slots = augmentCiiEngineeringDeltasWithRestraintSlots(paired, sourceDocument, targetDocument, correspondence,
    sourceDocument.physicalFile.text, targetDocument.physicalFile.text, options);
  const sif = augmentCiiEngineeringDeltasWithWriter1CSifFields(slots, sourceDocument, targetDocument, sourceGraph, targetGraph, correspondence);
  return { correspondence, deltas: sif };
}

/** Plain text for one value (CSV and screen). */
export function valueText(value) {
  if (value === null || value === undefined) return '';
  if (finite(value)) return String(value);
  if (typeof value === 'string' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(valueText).join(' | ');
  if (typeof value === 'object') {
    if ('x' in value && 'y' in value && 'z' in value && Object.keys(value).length === 3) return `(${value.x}, ${value.y}, ${value.z})`;
    if ('dx' in value && 'dy' in value && 'dz' in value && Object.keys(value).length === 3) return `(${value.dx}, ${value.dy}, ${value.dz})`;
    return JSON.stringify(value);
  }
  return String(value);
}
function deltaText(delta) {
  if (finite(delta)) return String(delta);
  if (delta && finite(delta.distanceMm)) return String(delta.distanceMm);
  return '';
}
function presenceOutcome(row) {
  const s = row.sourceValue, t = row.targetValue;
  const has = (v) => v === true || (Array.isArray(v) && v.length > 0) || (finite(v) && v > 0) || v === 'PRESENT';
  if (has(s) && !has(t)) return OUTCOME.ONLY_SOURCE;
  if (!has(s) && has(t)) return OUTCOME.ONLY_TARGET;
  return OUTCOME.CHANGED;
}

/** One "Restraint CNode" item per paired record (note 6.1 lists CNode; the engine's numeric record set leaves it out).
 * The SOURCE CNode is translated through the map before it is compared, so a renumbered CNode is "same". */
function connectingNodeItems(pairing, base) {
  return (pairing.pairs || []).map((pair) => {
    const sourceCNode = Number(pair.source?.connectingNode), targetCNode = Number(pair.before?.connectingNode);
    const mapped = Number(pair.proposed?.connectingNode);
    const changed = mapped !== targetCNode;
    return { ...base, property: 'Restraint CNode', outcome: changed ? OUTCOME.CHANGED : OUTCOME.SAME,
      sourceValue: String(sourceCNode) + (sourceCNode !== mapped ? ' (TARGET node ' + mapped + ')' : ''),
      targetValue: String(targetCNode), delta: '',
      sourceWitness: 'record slot ' + pair.source?.slot, targetWitness: 'record slot ' + pair.target?.slot,
      deltaId: base.deltaId + ':cnode:' + pair.target?.slot };
  });
}

function nodeMapStatus(row) {
  if (!row) return '';
  return row.status + (row.decidedBy === 'USER' ? ' · your choice' : '');
}

/**
 * Build the compare report (note section 6).
 * input: { map (CIIFR.NodeMap.v1 object from mapCiiPair or loadNodeMap), source: { bytes, name, doc? },
 *          target: { bytes, name, doc? } }; doc is the readCiiForMap result of the same bytes (read again when absent).
 * options: { createdAt, tool, progress(stage), context (a buildCompareContext result of the same map and bytes) }
 */
export async function buildCompareReport(input, options = {}) {
  const { map, source, target } = input || {};
  const progress = typeof options.progress === 'function' ? options.progress : () => {};
  // M3a: the transfer (transfer.js) reuses the same engine run; a given context must be of these bytes and this map.
  const context = options.context || await buildCompareContext(input, progress);
  if (context.map !== map || context.source.bytes !== source?.bytes || context.target.bytes !== target?.bytes) refuse('CIIFR_REPORT_CONTEXT_MISMATCH');
  progress('writing the report');
  return reportFromContext(context, options);
}

/**
 * The engine run the report and the transfer share (M3a): both files read with the engine's intake (sha checked against
 * the map), their graphs, the map as the engine correspondence, and the engineering deltas with the writer fields.
 * input as buildCompareReport. Output: { map, source, target, sourceDoc, targetDoc, sourceText, targetText, sourceDocument,
 * targetDocument, sourceGraph, targetGraph, correspondence, deltas }.
 */
export async function buildCompareContext(input, progress = () => {}) {
  const { map, source, target } = input || {};
  if (map?.schema !== NODE_MAP_SCHEMA) refuse('CIIFR_REPORT_MAP_REQUIRED');
  if (!(source?.bytes instanceof Uint8Array) || !(target?.bytes instanceof Uint8Array)) refuse('CIIFR_REPORT_BYTES_REQUIRED');
  progress('reading the two files');
  // In the Worker only bytes travel; read them for the map frame again (the sha is checked against the engine's below).
  const docOf = (side, sideMap, given) => given?.doc || readCiiForMap({ text: latin1Text(given.bytes), name: given.name || side,
    sha256: sideMap.sha256, side: side.toUpperCase() });
  const sourceDoc = docOf('source', map.source, source), targetDoc = docOf('target', map.target, target);
  // The transfer proof re-reads only the new TARGET: it hands back the SOURCE intake of the same bytes (sha checked below).
  const sourceDocument = source.document || await intakeCiiWorkspaceDocument(source.bytes, source.name || 'source.cii', { side: 'SOURCE' });
  const targetDocument = await intakeCiiWorkspaceDocument(target.bytes, target.name || 'target.cii', { side: 'TARGET' });
  // The report must describe the same two files the map was made from (note 5.1 custody).
  if (sourceDocument.contentSha256 !== map.source.sha256) refuse('CIIFR_REPORT_SHA_MISMATCH', 'SOURCE');
  if (targetDocument.contentSha256 !== map.target.sha256) refuse('CIIFR_REPORT_SHA_MISMATCH', 'TARGET');
  const sourceGraph = source.document && source.graph ? source.graph : adaptCiiDocumentToTopologyGraph(sourceDocument);
  const targetGraph = adaptCiiDocumentToTopologyGraph(targetDocument);
  progress('comparing mapped nodes and elements');
  const { correspondence, deltas } = engineDeltas(sourceDocument, targetDocument, sourceGraph, targetGraph,
    mapToCorrespondence(map, sourceGraph, targetGraph));
  return { map, source, target, sourceDoc, targetDoc, sourceDocument, targetDocument, sourceGraph, targetGraph, correspondence, deltas };
}

function reportFromContext(context, options) {
  const { map, source, target, sourceDoc, targetDoc, sourceDocument, targetDocument, sourceGraph, targetGraph, correspondence, deltas } = context;
  const nodeRowBySource = new Map(map.nodes.filter((r) => r.source).map((r) => [String(r.source), r]));
  const elementRowByIds = new Map(correspondence.elementRows.map((r) => [r.correspondenceId, r]));
  const componentById = new Map((correspondence.componentRows || []).map((r) => [r.correspondenceId, r]));
  const mapElementBySource = new Map(map.elements.map((e) => [e.sourceElement, e]));
  const sNode = new Map(sourceDoc.graph.nodes.map((n) => [String(n.id), n]));
  const tNode = new Map(targetDoc.graph.nodes.map((n) => [String(n.id), n]));

  const elementNumbers = (corrRow) => (corrRow ? { sourceElement: corrRow.evidence?.sourceElement ?? null,
    targetElement: corrRow.evidence?.targetElement ?? null } : {});
  const elementStatus = (corrRow) => {
    const ev = corrRow?.evidence;
    return (ev?.mapElementStatus === ELEMENT_STATUS.SPLIT ? 'split · piece ' + ev.piece + ' of ' + ev.pieces + ' · ' : '')
      + mapElementStatus(mapElementBySource.get(ev?.sourceElement));
  };
  // M4e: the split elements of the map, their pieces, and whether each is held.
  const pairsOfMap = nodeCorrespondence(map);
  const sEdgesByNumber = edgesByNumber(sourceGraph), tEdgesByNumber = edgesByNumber(targetGraph), sharedPieces = sharedSplitPieces(map);
  const splitOf = new Map(map.elements.filter((e) => e.status === ELEMENT_STATUS.SPLIT)
    .map((e) => [e, splitPieces(e, pairsOfMap, sEdgesByNumber, tEdgesByNumber, sharedPieces)]));
  const isSplitRow = (corrRow) => corrRow?.evidence?.mapElementStatus === ELEMENT_STATUS.SPLIT;
  let splitEngineRowsLeftOut = 0, splitSumRows = 0;
  const mapElementStatus = (mapEl) => {
    if (!mapEl) return '';
    const [from, to] = mapEl.source.split('->');
    const ends = [nodeRowBySource.get(from), nodeRowBySource.get(to)];
    const worst = ends.reduce((a, r) => (STATUS_RANK[r?.status] > STATUS_RANK[a?.status] ? r : a), ends[0]);
    const picked = ends.some((r) => r?.decidedBy === 'USER');
    return (mapEl.status === ELEMENT_STATUS.REVERSED ? 'reversed · ' : '') + (worst?.status || '') + (picked ? ' · your choice' : '');
  };

  const counts = Object.fromEntries(FAMILY_ORDER.map((f) => [f, { compared: 0, same: 0, changed: 0,
    onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0 }]));
  const bump = (family, outcome, compared = family !== 'Not compared') => {
    const c = counts[family];
    c.compared += compared ? 1 : 0;
    if (outcome === OUTCOME.SAME) c.same += 1;
    else if (outcome === OUTCOME.CHANGED) c.changed += 1;
    else if (outcome === OUTCOME.ONLY_SOURCE) c.onlyInSource += 1;
    else if (outcome === OUTCOME.ONLY_TARGET) c.onlyInTarget += 1;
    else if (outcome === OUTCOME.HELD) c.held += 1;
    else if (outcome === OUTCOME.NOT_MAPPED) c.notMapped += 1;
  };

  const rows = [];
  const restraintItems = [];                  // decided per node after the loop (held, record-set fallback)
  const heldNodes = new Map();                // restraint key -> reason the records cannot be paired (note 6.1)
  const blockedPairings = new Map();          // restraint key -> { reason, changed }: equal counts, pairing not qualified
  const recordSets = new Map();
  const restraintCount = (value) => (Array.isArray(value) ? value.length : null);
  for (const d of deltas.rows) {
    const family = FAMILY[d.category];
    // M4e: on a piece of a split element only the element-wide values are compared; its geometry (one sum row below) and its
    // end data (held below) are not, so they leave the compared count too.
    if (d.identityKind !== 'NODE') {
      const own = d.identityKind === 'COMPONENT'
        ? elementRowByIds.get(componentById.get(d.correspondenceId)?.parentElementCorrespondenceId) : elementRowByIds.get(d.correspondenceId);
      if (isSplitRow(own) && !SPLIT_PIECE_FAMILIES.has(family)) { splitEngineRowsLeftOut += 1; continue; }
    }
    if (!family) continue;                       // not an M2 family
    if (d.property === ENGINE_NODE_LOCATION) continue;   // replaced by the map-frame position below
    if (family === 'Restraints' && !RESTRAINT_PROPERTIES.has(d.property)) continue;   // writer-plan rows, not data
    let keys, mapStatus, sourceWitness = '', targetWitness = '';
    if (d.identityKind === 'NODE') {
      keys = { sourceKey: 'node ' + d.sourceIdentity, targetKey: 'node ' + d.targetIdentity,
        sourceNode: String(d.sourceIdentity), targetNode: String(d.targetIdentity) };
      mapStatus = nodeMapStatus(nodeRowBySource.get(String(d.sourceIdentity)));
    } else if (d.identityKind === 'COMPONENT') {
      const comp = componentById.get(d.correspondenceId);
      const parent = elementRowByIds.get(comp?.parentElementCorrespondenceId);
      keys = { sourceKey: stripElementId(comp?.sourceElementId) + ' rigid', targetKey: stripElementId(comp?.targetElementIds?.[0]) + ' rigid',
        ...elementNumbers(parent) };
      mapStatus = elementStatus(parent);
      sourceWitness = d.sourceIdentity || ''; targetWitness = d.targetIdentity || '';
    } else {
      const own = elementRowByIds.get(d.correspondenceId);
      keys = { sourceKey: stripElementId(d.sourceIdentity), targetKey: stripElementId(d.targetIdentity), ...elementNumbers(own) };
      mapStatus = elementStatus(own);
    }
    const outcome = !d.changed ? OUTCOME.SAME : /presence$/i.test(d.property) ? presenceOutcome(d) : OUTCOME.CHANGED;
    const item = { family, property: d.property, ...keys, mapStatus, outcome,
      ...(d.category === 'HANGER' && typeof d.sourceValue === 'boolean'   // engine hanger presence: words, as other presence rows
        ? { sourceValue: d.sourceValue ? 'hanger' : 'no hanger', targetValue: d.targetValue ? 'hanger' : 'no hanger', delta: '' }
        : { sourceValue: valueText(d.sourceValue), targetValue: valueText(d.targetValue), delta: deltaText(d.delta) }),
      sourceWitness, targetWitness, deltaId: d.deltaId,
      ...(d.evidenceStatus === 'PARTIAL' ? { partial: true } : {}) };
    if (family === 'Restraints') {
      if (d.property === RESTRAINT_PAIRING) {
        const pairing = d.sourceValue || {};
        if (pairing.status === 'QUALIFIED') restraintItems.push(...connectingNodeItems(pairing, item));
        else if (pairing.status) blockedPairings.set(keys.sourceKey, { changed: Boolean(d.changed),
          reason: (pairing.blockers || []).join(', ') || pairing.status });
        continue;
      }
      if (d.property === RESTRAINT_RECORD_SET) {
        const a = restraintCount(d.sourceValue), b = restraintCount(d.targetValue);
        if (a > 0 && b > 0 && a !== b) heldNodes.set(keys.sourceKey, 'RESTRAINT_RECORD_CARDINALITY_CHANGE (' + a + ' → ' + b + ')');
        if (d.changed) recordSets.set(keys.sourceKey, item);
        continue;
      }
      restraintItems.push(item);
      continue;
    }
    bump(family, outcome);
    if (outcome !== OUTCOME.SAME) rows.push(item);
  }
  // Restraints: a node whose records cannot be paired one to one is held (all its changed restraint rows), with one row
  // naming why. Records that cannot be paired but are unchanged (e.g. three identical records on a node) are not listed.
  const restraintFieldChanged = new Set(restraintItems.filter((r) => r.outcome !== OUTCOME.SAME).map((r) => r.sourceKey));
  for (const [key, blocked] of blockedPairings) {
    if (blocked.changed || restraintFieldChanged.has(key) || recordSets.has(key)) heldNodes.set(key, blocked.reason);
  }
  for (const item of restraintItems) {
    const held = heldNodes.has(item.sourceKey) && item.outcome !== OUTCOME.SAME;
    const outcome = held ? OUTCOME.HELD : item.outcome;
    bump('Restraints', outcome);
    if (outcome !== OUTCOME.SAME) rows.push({ ...item, outcome });
  }
  for (const [key, reason] of heldNodes) {
    const any = restraintItems.find((r) => r.sourceKey === key) || recordSets.get(key);
    bump('Restraints', OUTCOME.HELD, false);   // the reason row is not a compared property
    rows.push({ family: 'Restraints', property: 'Restraint record pairing', sourceKey: key, targetKey: any?.targetKey || '',
      sourceNode: any?.sourceNode ?? null, targetNode: any?.targetNode ?? null, mapStatus: any?.mapStatus || '',
      outcome: OUTCOME.HELD, sourceValue: recordSets.get(key)?.sourceValue || '', targetValue: recordSets.get(key)?.targetValue || '',
      delta: '', sourceWitness: reason, targetWitness: '' });
  }
  // The whole record set, listed only when no single restraint field explains the change.
  for (const [key, item] of recordSets) {
    if (restraintFieldChanged.has(key) || heldNodes.has(key)) continue;
    bump('Restraints', OUTCOME.CHANGED);
    rows.push({ ...item, property: 'Restraint records (CNode or record content)', outcome: OUTCOME.CHANGED });
  }

  // Rigids: presence per mapped element (the engine compares rigid data only when both sides are rigid), and rigids
  // whose RIGID record pointer cannot be bound are held rather than shown as "same".
  const sEdgeById = new Map(sourceGraph.edges.map((e) => [e.elementId, e])), tEdgeById = new Map(targetGraph.edges.map((e) => [e.elementId, e]));
  const componentByParent = new Map((correspondence.componentRows || []).map((c) => [c.parentElementCorrespondenceId, c]));
  for (const row of correspondence.elementRows) {
    if (isSplitRow(row)) continue;              // M4e: held per split element below
    const s = sEdgeById.get(row.sourceElementId), t = tEdgeById.get(row.targetElementIds?.[0]);
    if (!s || !t) continue;
    const sRigid = s.componentKind === 'RIGID', tRigid = t.componentKind === 'RIGID';
    if (!sRigid && !tRigid) continue;
    const comp = componentByParent.get(row.correspondenceId);
    const held = sRigid && tRigid && comp?.status === 'CONFLICT';
    const outcome = held ? OUTCOME.HELD : sRigid && !tRigid ? OUTCOME.ONLY_SOURCE : !sRigid && tRigid ? OUTCOME.ONLY_TARGET : OUTCOME.SAME;
    bump('Rigids', outcome);
    if (outcome === OUTCOME.SAME) continue;
    rows.push({ family: 'Rigids', property: held ? 'Rigid record pairing' : 'Rigid presence',
      sourceKey: stripElementId(s.elementId) + ' rigid', targetKey: stripElementId(t.elementId) + ' rigid', ...elementNumbers(row),
      mapStatus: elementStatus(row), outcome, sourceValue: sRigid ? 'rigid' : 'no rigid', targetValue: tRigid ? 'rigid' : 'no rigid',
      delta: '', sourceWitness: held ? (comp.evidence?.blockers || []).join(', ') : '', targetWitness: '' });
  }

  // Bends, reducers, flanges, allowables (note 6.2 rows 7, 8, 11; M2b-1, M2b-2): the record each mapped element points
  // to, read exactly on both sides.
  const sourceText = latin1Text(source.bytes), targetText = latin1Text(target.bytes);
  const auxBlocked = [];
  const auxReads = new Map(AUX_FAMILIES.map(([kind]) => [kind, [readAuxRecords(sourceText, kind), readAuxRecords(targetText, kind)]]));
  for (const [kind, family] of AUX_FAMILIES) {
    const result = compareAuxFamily(kind, family, map, ...auxReads.get(kind), mapElementStatus);
    for (const item of result.items) {
      bump(family, item.outcome, item.outcome !== OUTCOME.HELD); // a held record is not a compared property (as Restraints)
      if (item.outcome !== OUTCOME.SAME) rows.push(item);
    }
    if (result.blocked) auxBlocked.push(result.blocked);
  }
  // M4e (note §5.6): each split element compared per piece gets one geometry row (its pieces add up to it) and one held row
  // per end-data family that either side has on it (SOURCE's element, or any piece).
  const pointersOf = (doc) => new Map(Object.values(doc?.auxiliaryEvidence?.elements || {}).map((x) => [Number(x.parsedElementIndex) + 1, x.pointers || {}]));
  const sPointers = pointersOf(sourceDocument), tPointers = pointersOf(targetDocument);
  const auxFamilyKind = new Map(AUX_FAMILIES.map(([kind, family]) => [family, kind]));
  const hasRecord = (family, side, n) => {
    if (family === 'Rigids') return Number((side ? tPointers : sPointers).get(n)?.rigid || 0) > 0;
    if (family === 'SIF & tees') return Number((side ? tPointers : sPointers).get(n)?.sifTee || 0) > 0;
    const read = auxReads.get(auxFamilyKind.get(family))[side];
    return read.state === 'READ' && read.byElement.has(n);
  };
  for (const [e, split] of splitOf) {
    if (split.held) continue;
    const base = { sourceKey: e.source, targetKey: e.targetPath.join(' + '), sourceElement: e.sourceElement, targetElement: null,
      mapStatus: 'split · ' + split.pieces.length + ' pieces · ' + mapElementStatus(e) };
    const sv = [split.source.dx, split.source.dy, split.source.dz].map(Number);
    const sum = [0, 1, 2].map((k) => split.pieces.reduce((a, t) => a + Number([t.dx, t.dy, t.dz][k]), 0));
    const residual = sv.map((v, k) => v - sum[k]), distance = Math.hypot(...residual);
    const outcome = distance > GEOMETRY_TOLERANCE_MM ? OUTCOME.CHANGED : OUTCOME.SAME;
    bump('Geometry', outcome);
    splitSumRows += 1;
    if (outcome !== OUTCOME.SAME) {
      rows.push({ family: 'Geometry', property: SPLIT_SUM_PROPERTY, ...base, outcome, sourceValue: xyzText(sv), targetValue: xyzText(sum),
        delta: String(round4(distance)), sourceWitness: 'ΔX ' + round4(residual[0]) + ' ΔY ' + round4(residual[1]) + ' ΔZ ' + round4(residual[2]),
        targetWitness: '' });
    }
    // (Review round 1, S1) Each break point (the end of piece k, from the element's FROM node) on the SOURCE line, in order:
    // its distance from the segment, and its place along it rising.
    const length2 = sv.reduce((a, v) => a + v * v, 0), length = Math.sqrt(length2);
    const at = [0, 0, 0], offsets = [];
    let before = 0, outOfOrder = false;
    split.pieces.slice(0, -1).forEach((t) => {
      [t.dx, t.dy, t.dz].forEach((v, k) => { at[k] += Number(v); });
      const along = length2 > 0 ? at.reduce((a, v, k) => a + v * sv[k], 0) / length2 : 0;
      const on = Math.min(1, Math.max(0, along));
      offsets.push({ node: String(t.to), off: Math.hypot(...at.map((v, k) => v - on * sv[k])) });
      if (!(along > before) || along >= 1) outOfOrder = true;
      before = along;
    });
    const worst = Math.max(0, ...offsets.map((o) => o.off));
    const lineOutcome = worst > GEOMETRY_TOLERANCE_MM || outOfOrder ? OUTCOME.CHANGED : OUTCOME.SAME;
    bump('Geometry', lineOutcome);
    splitSumRows += 1;
    if (lineOutcome !== OUTCOME.SAME) {
      rows.push({ family: 'Geometry', property: SPLIT_LINE_PROPERTY, ...base, outcome: lineOutcome, sourceValue: 'on the element, in order',
        targetValue: offsets.map((o) => 'node ' + o.node + ' ' + round4(o.off) + ' mm off').join(', ') + (outOfOrder ? ', not in order' : ''),
        delta: String(round4(worst)), sourceWitness: 'length ' + round4(length) + ' mm', targetWitness: '' });
    }
    for (const family of SPLIT_HELD_FAMILIES) {
      const inSource = hasRecord(family, 0, e.sourceElement);
      const withRecord = e.targetElements.map((n, i) => (hasRecord(family, 1, n) ? i + 1 : 0)).filter(Boolean);
      if (!inSource && !withRecord.length) continue;
      bump(family, OUTCOME.HELD, false);          // held, not a compared property (as other held rows)
      rows.push({ family, property: family + ' on a split element', ...base, outcome: OUTCOME.HELD,
        sourceValue: inSource ? 'record' : 'no record',
        targetValue: withRecord.length ? 'record on piece ' + withRecord.join(', ') : 'no record', delta: '',
        sourceWitness: SPLIT_CODES.END_DATA_HELD + ' (tied to an end or carried by a pointer; not compared per piece)', targetWitness: '' });
    }
  }
  // Displacements and forces (note 6.2 row 9; M2b-3): node-owned records, compared per node pair of the map.
  const nodePairs = nodeCorrespondence(map);
  const nodeStatus = (sourceNode) => nodeMapStatus(nodeRowBySource.get(String(sourceNode)));
  for (const [kind, family] of VECTOR_FAMILIES) {
    const sRead = readAuxRecords(sourceText, kind), tRead = readAuxRecords(targetText, kind);
    const result = compareNodeVectors(kind, family, nodePairs, sRead, tRead, nodeStatus);
    // Equipment write (Rev 4.12): a record holding a node-like value on either side marks all its rows; none is written.
    // A SOURCE value is checked against both files' nodes, so the written file passes the rule again (review round 1, N1).
    const nodeLike = kind === 'EQUIPMNT' ? [nodeLikeEquipmentNodes(sRead, new Set([...sNode.keys(), ...tNode.keys()])),
      nodeLikeEquipmentNodes(tRead, tNode)] : null;
    for (const item of result.items) {
      if (nodeLike && (nodeLike[0].has(String(item.sourceNode)) || nodeLike[1].has(String(item.targetNode)))) item.nodeLikeRecord = true;
      // Held and not-mapped records are named, not compared properties.
      bump(family, item.outcome, item.outcome !== OUTCOME.HELD && item.outcome !== OUTCOME.NOT_MAPPED);
      if (item.outcome !== OUTCOME.SAME) rows.push(item);
    }
    if (result.blocked) auxBlocked.push(result.blocked);
  }
  // Nozzles and hanger fields (note 6.2 row 10; M2b-4): MISCEL_1 records owned by node, compared per node pair of the map.
  // Hanger presence and count are the engine's rows (above); the field rows are counted apart so no hanger row counts twice.
  let hangerFieldsCompared = 0;
  const sourceMiscel = readMiscelRecords(sourceText), targetMiscel = readMiscelRecords(targetText);
  // A file with no nozzle and no hanger is READ without reading MISCEL_1 further; a BLOCKED read has records, or a CONTROL row
  // whose counts cannot be read (then nothing shows there are none, so both families are named BLOCKED).
  const nozzleBlock = sourceMiscel.state !== 'READ' ? 'SOURCE ' + sourceMiscel.code
    : targetMiscel.state !== 'READ' ? 'TARGET ' + targetMiscel.code : null;
  const takeNodeItems = (family, items, counted) => {
    for (const item of items) {
      const compared = item.outcome !== OUTCOME.HELD && item.outcome !== OUTCOME.NOT_MAPPED;
      bump(family, item.outcome, compared);
      if (compared && counted) hangerFieldsCompared += 1;
      if (item.outcome !== OUTCOME.SAME) rows.push(item);
    }
  };
  if (nozzleBlock) auxBlocked.push({ family: 'Nozzles', state: 'BLOCKED', reason: nozzleBlock });
  else {
    takeNodeItems('Nozzles', compareNodeRecords({ family: 'Nozzles', noun: 'Nozzle', section: 'MISCEL_1', label: LABEL.NOZZLE,
      nodeValues: NODE_VALUES.NOZZLE },
      nodePairs, sourceMiscel.nozzles, targetMiscel.nozzles, nodeStatus).items, false);
  }
  // Hanger fields: only where the engine's hanger custody read the same IHGRNODE row (layout and nodes), so the field rows
  // and the engine's presence rows speak of the same hangers.
  const hangerFieldBlock = (() => {
    if (nozzleBlock) return nozzleBlock;
    if (!sourceMiscel.hangerCount && !targetMiscel.hangerCount) return null;
    for (const [side, doc, read] of [['SOURCE', sourceDocument, sourceMiscel], ['TARGET', targetDocument, targetMiscel]]) {
      if (!read.hangerCount) continue;
      const ev = doc.hangerEvidence || {};
      if (ev.status !== 'QUALIFIED') return side + ' HANGER_FIELDS_ENGINE_NOT_QUALIFIED (' + (ev.status || 'no hanger evidence') + ')';
      if (!HANGER_FIELD_LAYOUTS.has(ev.layout)) return side + ' HANGER_FIELDS_ENGINE_LAYOUT_DIFFERS (' + ev.layout + ')';
      // Defensive last check: with the layout check above, no measured or probed file reaches it (review round 1 S2).
      if ((ev.nodes || []).map(String).join('|') !== read.hangerNodes.join('|')) return side + ' HANGER_FIELDS_ENGINE_NODES_DIFFER';
    }
    return null;
  })();
  if (hangerFieldBlock) auxBlocked.push({ family: 'Hangers', state: 'BLOCKED', reason: 'hanger fields: ' + hangerFieldBlock });
  else {
    takeNodeItems('Hangers', compareNodeRecords({ family: 'Hangers', noun: 'Hanger', section: 'MISCEL_1', label: LABEL.HANGER,
      presence: false, nodeValues: NODE_VALUES.HANGER }, nodePairs, sourceMiscel.hangers, targetMiscel.hangers, nodeStatus).items, true);
  }
  // Families without a measured layout: a file that has any record of them is named, never "0 differences".
  const unmeasured = new Map();
  for (const [side, text] of [['SOURCE', sourceText], ['TARGET', targetText]]) {
    for (const f of presentUnmeasuredFamilies(text)) {
      const found = side + ' ' + f.section + ' (' + f.rows + ' rows, ' + f.pointers + ' element pointers, '
        + (f.unreadable ? f.unreadable + ' unreadable pointers, ' : '') + 'CONTROL ' + (Number.isFinite(f.control) ? f.control : 'unreadable') + ')';
      unmeasured.set(f.family, [...(unmeasured.get(f.family) || []), found]);
    }
  }

  // Node position in the map frame (note 6.2 row 12; the engine's native basis starts every file at 0,0,0).
  for (const r of map.nodes) {
    if (!r.source || !r.target || r.decidedBy === 'UNTICKED') continue;
    if (![STATUS.SAME, STATUS.MOVED, STATUS.ANCHOR].includes(r.status)) continue;
    const distance = Number(r.distance);
    const outcome = distance > GEOMETRY_TOLERANCE_MM ? OUTCOME.CHANGED : OUTCOME.SAME;
    bump('Geometry', outcome);
    if (outcome === OUTCOME.SAME) continue;
    rows.push({ family: 'Geometry', property: 'Node position (map frame)', sourceKey: 'node ' + r.source, targetKey: 'node ' + r.target,
      sourceNode: String(r.source), targetNode: String(r.target),
      mapStatus: nodeMapStatus(r), outcome, sourceValue: xyzText(sNode.get(String(r.source))?.xyz),
      targetValue: xyzText(tNode.get(String(r.target))?.xyz), delta: String(round4(distance)),
      sourceWitness: 'ΔX ' + round4(r.residual[0]) + ' ΔY ' + round4(r.residual[1]) + ' ΔZ ' + round4(r.residual[2]), targetWitness: '' });
  }

  // Owners without a pair: nothing of theirs is compared (note 6.3 "not mapped").
  for (const r of map.nodes) {
    const unpaired = !r.target || !r.source || r.decidedBy === 'UNTICKED' || r.status === STATUS.PICK || r.status === STATUS.ELEMENT_ONLY;
    if (!unpaired) continue;
    const outcome = r.status === STATUS.ONLY_SOURCE ? OUTCOME.ONLY_SOURCE : r.status === STATUS.ONLY_TARGET ? OUTCOME.ONLY_TARGET : OUTCOME.NOT_MAPPED;
    bump('Not compared', outcome);
    rows.push({ family: 'Not compared', property: 'Node', sourceKey: r.source ? 'node ' + r.source : '',
      sourceNode: r.source ? String(r.source) : null, targetNode: r.target && r.status !== STATUS.PICK ? String(r.target) : null,
      targetKey: r.target && r.status !== STATUS.PICK ? 'node ' + r.target : '', mapStatus: nodeMapStatus(r) + (r.decidedBy === 'UNTICKED' ? ' · unticked' : ''),
      outcome, sourceValue: '', targetValue: '', delta: '', sourceWitness: r.onTargetElement ? 'on TARGET element ' + r.onTargetElement : '', targetWitness: '' });
  }
  for (const e of map.elements) {
    if ([ELEMENT_STATUS.MAPPED, ELEMENT_STATUS.REVERSED].includes(e.status)) continue;
    const split = splitOf.get(e);
    if (split && !split.held) continue;           // M4e: compared per piece
    bump('Not compared', OUTCOME.NOT_MAPPED);
    rows.push({ family: 'Not compared', property: 'Element', sourceKey: e.source, targetKey: e.target || (e.targetPath || []).join(' + '),
      sourceElement: e.sourceElement, targetElement: e.targetElement ?? null,
      mapStatus: e.status, outcome: OUTCOME.NOT_MAPPED, sourceValue: '', targetValue: '', delta: '',
      sourceWitness: split ? split.held + ' (' + SPLIT_HELD_WHY[split.held] + ')' : e.reason || '', targetWitness: '',
      ...(split ? { splitHeld: split.held } : {}) });
  }
  const targetOnlyElements = new Set(map.elements.filter((e) => e.targetElement).map((e) => e.targetElement));
  for (const edge of targetDoc.graph.edges) {
    if (targetOnlyElements.has(edge.index + 1)) continue;
    if (map.elements.some((e) => (e.targetElements || []).includes(edge.index + 1))) continue;
    bump('Not compared', OUTCOME.ONLY_TARGET);
    rows.push({ family: 'Not compared', property: 'Element', sourceKey: '', targetKey: edge.from + '->' + edge.to,
      sourceElement: null, targetElement: edge.index + 1,
      mapStatus: '', outcome: OUTCOME.ONLY_TARGET, sourceValue: '', targetValue: '', delta: '', sourceWitness: '', targetWitness: '' });
  }

  rows.sort(compareRows);
  // M3b (review round 1, S3 and N2): a changed record row the record writer would not write carries its reason, so the
  // transfer screen offers no tick for it and lists it with that reason.
  for (const r of rows) {
    if (!RECORD_FAMILIES.includes(r.family) || r.outcome !== OUTCOME.CHANGED || /presence$/i.test(r.property)) continue;
    const planned = planRecordField(r, target.bytes);
    if (planned.reason) r.recordReason = planned.reason;
  }
  // Families the engine could not compare for these two files (e.g. restraint data not qualified on one side):
  // "0 differences" there would be a false "same", so the report names them (review round 1, S2).
  const familyLimits = (deltas.limitations || []).filter((l) => ENGINE_LIMIT_FAMILY[l.family] && ['BLOCKED', 'LIMITED'].includes(l.comparisonState))
    .map((l) => ({ family: ENGINE_LIMIT_FAMILY[l.family], state: l.comparisonState, sourceState: l.sourceState, targetState: l.targetState,
      reason: l.reason || '' }));
  familyLimits.push(...auxBlocked);
  for (const [family, found] of unmeasured) {
    familyLimits.push({ family, state: 'NOT MEASURED', reason: 'CIIFR_AUX_LAYOUT_NOT_MEASURED ' + found.join('; ') });
    counts[family] = { compared: 0, same: 0, changed: 0, onlyInSource: 0, onlyInTarget: 0, held: 0, notMapped: 0 };
  }
  // Every limit of a family is kept (M3a, review N4 of PR #336: a second limit no longer hides the first).
  for (const l of familyLimits) {
    const text = l.state + (l.reason ? ': ' + l.reason : '');
    counts[l.family].notCompared = counts[l.family].notCompared ? counts[l.family].notCompared + '; ' + text : text;
  }
  return {
    schema: COMPARE_REPORT_SCHEMA,
    createdAt: options.createdAt || new Date().toISOString(),
    tool: options.tool || 'XCU CIIFR Compare & Transfer M2',
    map: { schema: map.schema, createdAt: map.createdAt, source: map.source, target: map.target, settings: map.settings, counts: map.counts },
    engine: { schema: deltas.schema, comparedPropertyCount: deltas.summary?.comparedPropertyCount ?? null,
      correspondenceIdentity: correspondence.correspondenceIdentity },
    // The engine's count plus the properties this report compares itself from the exact records (bends, reducers,
    // flanges, allowables, displacements, forces, equipment, nozzles, hanger fields; held and not-mapped records are not counted;
    // the engine's own hanger rows are already in its count); null (never a plausible-looking total) when the engine gives no count.
    comparedPropertyCount: Number.isFinite(deltas.summary?.comparedPropertyCount)
      ? deltas.summary.comparedPropertyCount - splitEngineRowsLeftOut + splitSumRows
        + [...AUX_FAMILIES, ...VECTOR_FAMILIES].reduce((n, [, family]) => n + counts[family].compared, 0)
        + counts.Nozzles.compared + hangerFieldsCompared : null,
    counts, rows, limitations: [...familyLimits.map((l) => l.family + ' not compared for these files (' + l.state +
      (l.reason ? ': ' + l.reason : '') + ').'), ...REPORT_LIMITS],
  };
}

// Sorted by family, then TARGET To node (note 6.1), then property.
const lastNode = (key) => { const m = String(key || '').match(/(\d+)(?!.*\d)/); return m ? Number(m[1]) : Infinity; };
function compareRows(a, b) {
  return FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family)
    || lastNode(a.targetKey || a.sourceKey) - lastNode(b.targetKey || b.sourceKey)
    || String(a.targetKey || a.sourceKey).localeCompare(String(b.targetKey || b.sourceKey), undefined, { numeric: true })
    || String(a.property).localeCompare(String(b.property), undefined, { numeric: true });
}

