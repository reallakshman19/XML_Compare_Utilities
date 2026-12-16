/* CIIFR Compare & Transfer, steps M3a, M3b and M4a (concept note CIIFR-PROPERTY-MAP-CN-01 Rev 3.0, §7): writes the picked
 * SOURCE values into the EXISTING fields of a new TARGET copy, then proves the result (§7.4). Engine fields go through the CII
 * Workspace's own writer chain (M3a); the number fields of records TARGET already has are patched by record-writer.js (M3b);
 * a restraint TARGET lacks is added into a free slot of the node's existing restraint block, and (only when the user chooses
 * to remove) a restraint only TARGET has is cleared, by the same chain's Writer 1B (M4a, rule
 * CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT: the file keeps its length; no block is added or removed). When TARGET has no
 * restraint block at the node, the engine's Writer 2 rule CII_WRITER_2_RESTRAINT_BLOCK_APPEND (change E2) first appends an
 * empty block for it, as CAESAR II does, and the same Writer 1B adds the restraint into it (M4c, planNewBlocks). When the
 * removals empty a whole block, the engine's own Writer 2 delete (CII_WRITER_2_RESTRAINT_BLOCK_DELETE_COMPACTION_PLAN, as it
 * is: no engine change) first takes that block out of a copy of TARGET, renumbers the later blocks and lowers CONTROL, so no
 * empty block is left, as in every file CAESAR II writes (M4b, planBlockDeletes; then M4c on that copy, then the values).
 * A rigid only SOURCE has (or, when the user chooses to remove, only TARGET has) is added (removed) first of all, into a copy
 * of TARGET, by the engine's Writer 2 rule CII_WRITER_2_RIGID_ADD_DELETE (change E3): a RIGID row appended with SOURCE's weight
 * and type and the element's pointer set (or the row taken out, the element's pointer to 0, later rigid pointers down by one),
 * and CONTROL's rigid count moved (M4d, planRigids); every later stage reads that copy.
 * SOURCE and TARGET bytes are never modified. Pure (no DOM): runs in transfer-worker.js or on the page.
 *
 * Chain (survey D:/t/m3a-measure/SURVEY.md §1-2; engine unchanged):
 *   picks -> review ledger (G4: the correspondence rows that own the picked engine deltas; the map's node rows are LOCKED)
 *   -> createCiiTransferPreview (writer 1C = composite of 1A, 1B, 1C) -> transfer scope (APPLY the picked operations,
 *   EXCLUDE every other) -> applyCiiWorkspaceTargetWriter1C (stale-TARGET sha check, write, round-trip validators).
 * M3a writes only COPY operations under an existing-field authority (an existing field gets a new value). M4a adds the
 * restraint slot CREATE and CLEAR, each only from its restraint presence row; every other structural operation (a new
 * restraint block, Writer 2) is held for later M4 steps, and every row without a writer path is listed in "Not transferred"
 * with its reason (§7.5).
 *
 * Proof (§7.4): (0) SOURCE and TARGET unchanged; the new file's sha256 hashed by the proof itself; (1) the new TARGET
 * re-reads with the same intake (version, element count, record counts as before, except the restraint node and record
 * counts, which move by exactly the restraints added less those removed, node by node); (2) the saved map re-loads on the new
 * TARGET with the same node pairs, and the compare report shows every written row "same" and no row that was "same" before
 * is now different; (3) every changed byte lies inside a span the audit reports, and every audited change belongs to a
 * ticked row (a record change: the planned change of its one row, same bytes and text); (4) the engine's round-trip
 * validation passed (or, with record fields only, the engine wrote nothing). */
import { createCiiWorkspaceReviewLedger } from '../../../cii-workspace-review.js';
import { createCiiTransferPreview } from '../../../cii-workspace-transfer-plan.js';
import { applyCiiTransferScope, createCiiTransferScopeSelection } from '../../../cii-workspace-transfer-scope.js';
import { applyCiiWorkspaceTargetWriter1C } from '../../../cii-workspace-core.js';
import { readCiiForMap, loadNodeMap, nodeCorrespondence, nodeMapJsonText } from './map.js';
import { buildCompareContext, buildCompareReport, OUTCOME } from './report.js';
import { latin1Text, transferRowKeys, TRANSFER_FAMILIES, restraintGroup, restraintStructure } from './report-text.js';
import { planRecordField, applyRecordFields, RECORD_FAMILIES, RECORD_RULE } from './record-writer.js';
import { buildCiiWriter2RestraintBlockAppendPlan, CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY } from '../../../cii-workspace-writer2-restraint-block-append-plan.js';
import { applyCiiWriter2RestraintBlockAppend } from '../../../cii-workspace-writer2-restraint-block-append-write.js';
import { validateCiiWriter2RestraintBlockAppend } from '../../../cii-workspace-writer2-restraint-block-append-validation.js';
import { intakeCiiWorkspaceDocument } from '../../../cii-workspace-intake.js';
import { buildCiiWriter2RestraintDeleteCompactionPlan, CII_WRITER_2_RESTRAINT_DELETE_COMPACTION_POLICY } from '../../../cii-workspace-writer2-restraint-delete-compaction-plan.js';
import { applyCiiWriter2RestraintDeleteCompaction } from '../../../cii-workspace-writer2-restraint-delete-write.js';
import { validateCiiWriter2RestraintDeleteCompaction } from '../../../cii-workspace-writer2-restraint-delete-validation.js';
import { buildCiiWriter2RigidPlan, CII_WRITER_2_RIGID_POLICY } from '../../../cii-workspace-writer2-rigid-plan.js';
import { applyCiiWriter2Rigid, RIGID_E3_CHANGES } from '../../../cii-workspace-writer2-rigid-write.js';
import { validateCiiWriter2Rigid } from '../../../cii-workspace-writer2-rigid-validation.js';

// The families M3a can write (note §7.2, existing fields) and the row keys live in report-text.js (loaded on the page too).
export { transferRowKeys, TRANSFER_FAMILIES };

export const TRANSFER_AUDIT_SCHEMA = 'CIIFR.TransferAudit.v1';
export const TRANSFER_RESULT_SCHEMA = 'CIIFR.TransferResult.v1';
/** Why a row is not written (§7.5). Engine refusals keep the engine's own code (operation blockers). */
export const NOT_TRANSFERRED = Object.freeze({
  UNTICKED: 'UNTICKED',
  RESTRAINT_GROUP_UNTICKED: 'RESTRAINT_GROUP_UNTICKED',     // a restraint record pair is written whole or not at all
  NO_WRITER_FAMILY: 'NO_WRITER_FAMILY',                     // a family no writer covers (after M3b: nozzles, equipment)
  GEOMETRY_NEVER_WRITTEN: 'GEOMETRY_NEVER_WRITTEN',         // node numbers, coordinates and deltas are never written (§7.2)
  ONLY_IN_TARGET_M4: 'ONLY_IN_TARGET_M4',                   // removing what is only in TARGET is M4 (§7.1); restraints: M4a
  REMOVAL_NOT_CHOSEN: 'REMOVAL_NOT_CHOSEN',                 // M4a: a restraint only TARGET has, and "remove" was not chosen
  // M4a review round 1: S1 another add of this transfer takes the same free slot; S2 the slot the engine would clear
  // holds another node's restraint (TARGET keeps this node's record in another element's block).
  RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER: 'RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER',
  RESTRAINT_RECORD_NOT_IN_NODE_BLOCK: 'RESTRAINT_RECORD_NOT_IN_NODE_BLOCK',
  // M4c: a new block would make another restraint of this transfer ambiguous (write, compare again, then add it); or the
  // new blocks could not be planned again on the copy (the map, the validator or the re-plan disagreed): nothing appended.
  // The engine's own E2 refusals (RESTRAINT_BLOCK_APPEND_...) keep their codes.
  RESTRAINT_NEW_BLOCK_NEXT_ROUND: 'RESTRAINT_NEW_BLOCK_NEXT_ROUND',
  RESTRAINT_NEW_BLOCK_NOT_PLANNED: 'RESTRAINT_NEW_BLOCK_NOT_PLANNED',
  // M4b: why a removal that empties its block still only clears its slot (the block stays): an add of this transfer goes
  // into that block; or the removal could not be confirmed on a copy of TARGET (the map, the validator or the re-plan
  // disagreed); or the rounds ran out (review round 1, N2: write, compare the new file again, then remove). The engine's own
  // Writer 2 delete refusals (WRITER_2_RESTRAINT_...) keep their codes.
  RESTRAINT_BLOCK_KEPT_FOR_ADD: 'RESTRAINT_BLOCK_KEPT_FOR_ADD',
  RESTRAINT_BLOCK_DELETE_NOT_PLANNED: 'RESTRAINT_BLOCK_DELETE_NOT_PLANNED',
  RESTRAINT_BLOCK_DELETE_NEXT_ROUND: 'RESTRAINT_BLOCK_DELETE_NEXT_ROUND',
  // M4d: a rigid added or removed (its presence row) waits for the rigid stage; it stays so when the stage could not confirm
  // it on a copy of TARGET (the map, the validator or the re-plan disagreed), or the TARGET element is not one element. The
  // engine's own E3 refusals (RIGID_E3_...) keep their codes.
  RIGID_NOT_PLANNED: 'RIGID_NOT_PLANNED',
  RIGID_ELEMENT_NOT_UNIQUE: 'RIGID_ELEMENT_NOT_UNIQUE',
  RIGID_SOURCE_ROW_REQUIRED: 'RIGID_SOURCE_ROW_REQUIRED',
  STRUCTURAL_M4: 'STRUCTURAL_M4',                           // presence rows and structural operations (new/removed records)
  HELD_PAIRING: 'HELD_PAIRING',                             // the report held the row (§6.1, §6.2.3)
  SPLIT_ELEMENT_END_DATA_HELD: 'SPLIT_ELEMENT_END_DATA_HELD', // M4e: end data of a split element is held (§5.6)
  SPLIT_PIECE_OD_NOT_WRITTEN: 'SPLIT_PIECE_OD_NOT_WRITTEN',   // M4e: OD is compared on each piece, not written there (§5.6)
  SPLIT_PIECES_SIZE_DIFFERS: 'SPLIT_PIECES_SIZE_DIFFERS',     // M4e: a split held whole: its pieces differ in OD
  SPLIT_PIECE_REVERSED: 'SPLIT_PIECE_REVERSED',               // M4e: a split held whole: a piece is stored against it
  SPLIT_PIECE_SHARED: 'SPLIT_PIECE_SHARED',                   // M4e (review round 1, S2): a piece of two split elements
  NOT_MAPPED: 'NOT_MAPPED',
  OWNER_REVERSED_NOT_TICKED: 'OWNER_REVERSED_NOT_TICKED',   // an element stored reversed needs its own tick (§7.2)
  NOT_PICKED: 'NOT_PICKED',                                 // its family was not picked (listed in the CSV only)
  NO_TRANSFER_OPERATION: 'NO_TRANSFER_OPERATION',           // the engine offers no operation for this row
});
const WRITABLE_OUTCOMES = new Set([OUTCOME.CHANGED, OUTCOME.ONLY_SOURCE]);
/** The engine authorities that write an EXISTING field (Writers 1A, 1B, 1C). Writer 2 (records added or removed) is M4. */
// The 8 the engine uses for a COPY into an existing field today (cii-workspace-transfer-policy.js), listed one by one so a
// future authority is never applied unseen (review round 1, N8).
export const EXISTING_FIELD_AUTHORITY = /^CII_WRITER_(1A_CARDINALITY_PRESERVING_(ELEMENT_FIELD|RESTRAINT_SLOT|RIGID_RECORD)|1B_CARDINALITY_PRESERVING_ELEMENT_FIELD|1B_CONDITIONAL_OD_FIXED_FIELD|1C_NODENAME_EXISTING_ROW_FIELD|1C_SIF_(IN|OUT)_PLANE_EXISTING_BLOCK)$/;
/** M4a: the engine rule that adds a restraint into a free slot of TARGET's existing 24-row block, or clears one (Writer 1B,
 * cii-workspace-restraint-slot-transfer.js). The operation's own plan says which (mode CREATE or CLEAR). */
export const RESTRAINT_SLOT_RULE = 'CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT';
const SLOT_PROPERTY = 'Qualified restraint slot mutation';
const PAIRING_PROPERTY = 'Qualified restraint record pairing';
const SLOT_MODE = Object.freeze({ CREATE: 'CREATE', DELETE: 'CLEAR' });
/** M4c: the engine's Writer 1B code for a restraint add when TARGET has no single restraint block at the node, and the
 * engine rule (E2) that appends a new, empty block for it. */
export const NO_SINGLE_BLOCK = 'RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED';
export const NEW_BLOCK_RULE = CII_WRITER_2_RESTRAINT_BLOCK_APPEND_POLICY;
const NEW_BLOCK_FIELDS = Object.freeze(['CONTROL_RESTRAINT_BLOCK_COUNT', 'ELEMENT_RESTRAINT_POINTER', 'RESTRAINT_BLOCKS_APPENDED']);
/** M4b: the engine rule that takes whole restraint blocks out (Writer 2 delete, used as it is), and the audit's names for its
 * changes: the CONTROL count, each element pointer it moves (an emptied block's owner to 0, a later block's down), and each
 * block it takes out (24 rows). A removal done this way carries `blockDeleted`; its operation id gets BLOCK_DELETE_ID first
 * (it is an operation of the plan made on TARGET, not of the plan made on the copy). */
export const BLOCK_DELETE_RULE = CII_WRITER_2_RESTRAINT_DELETE_COMPACTION_POLICY;
const BLOCK_DELETE_FIELDS = Object.freeze(['CONTROL_RESTRAINT_BLOCK_COUNT', 'ELEMENT_RESTRAINT_POINTER', 'RESTRAINT_BLOCK_REMOVED']);
export const BLOCK_DELETE_ID = 'block-delete:';
/** M4d: the engine rule (E3) that adds and removes rigids, and the operation id of a rigid row it writes (RIGID_ID + row key). */
export const RIGID_RULE = CII_WRITER_2_RIGID_POLICY;
export const RIGID_ID = 'rigid:';
const RIGID_PRESENCE = 'Rigid presence';
const stripElementId = (id) => String(id || '').replace(/^E\d+:/, '');
// The engine words that refusal with its policy's code too (no slot authority for a blocked slot plan).
const SLOT_AUTHORITY_REQUIRED = 'RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED';
const ENGINE_CLEAR_NOT_IN_NODE_BLOCK = 'RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK';
export const noSingleBlock = (reason) => {
  const codes = String(reason || '').split(', ');
  return codes.includes(NO_SINGLE_BLOCK) && codes.every((c) => c === NO_SINGLE_BLOCK || c === SLOT_AUTHORITY_REQUIRED);
};
const nodeOfRow = (row) => String(row?.targetKey || '').replace(/^node /, '');
/** The engine's plan of a restraint slot operation (pointer, slot, targetNode, beforeSlot, mode). */
export const slotPlanOf = (op) => op?.proposed ?? op?.sourceEvidence?.value ?? null;
/** Why an engine operation is not applied, or null when it is: the engine's own refusal first (its codes say why); then
 * M3a writes an existing field only, a COPY under an existing-field authority. `slot` (M4a: 'CREATE' or 'DELETE', given only
 * for the rows of a restraint added or removed) accepts exactly that slot operation instead. Any other ready operation is M4. */
export function operationVerdict(op, slot = null) {
  if (op.status !== 'PREVIEW_READY') {
    // (engine fix F2) The engine now refuses a clear whose record TARGET keeps in another element's block; the row keeps
    // CIIFR's own reason, in words on the screen.
    if ((op.blockers || []).some((b) => String(b).split(':')[0] === ENGINE_CLEAR_NOT_IN_NODE_BLOCK)) return NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK;
    return (op.blockers || []).join(', ') || String(op.status);
  }
  if (slot) {
    const plan = slotPlanOf(op);
    if (op.action !== slot || op.property !== SLOT_PROPERTY || op.policyAuthority !== RESTRAINT_SLOT_RULE
      || plan?.mode !== SLOT_MODE[slot]) return NOT_TRANSFERRED.STRUCTURAL_M4;
    // (review round 1, S2) The engine clears the slot number of TARGET's record in the block of the node's own element. When
    // TARGET keeps that record in another element's block, that slot may hold another node's restraint: a removal is
    // applied only when the slot it clears holds the node being removed. (Engine fix F2: the engine now refuses such a
    // clear itself, above; this check stays as a second guard.)
    if (slot === 'DELETE' && Math.round(Number(plan.beforeSlot?.line1?.[0])) !== Number(plan.targetNode)) {
      return NOT_TRANSFERRED.RESTRAINT_RECORD_NOT_IN_NODE_BLOCK;
    }
    return null;
  }
  if (op.action !== 'COPY' || !EXISTING_FIELD_AUTHORITY.test(op.policyAuthority || '')) return NOT_TRANSFERRED.STRUCTURAL_M4;
  return null;
}

function refuse(code, detail) {
  const error = new Error(detail === undefined ? code : code + ':' + detail);
  error.code = code;
  throw error;
}
const baseDeltaId = (row) => String(row.deltaId || '').replace(/:cnode:.*$/, '');


/**
 * Plan the transfer (no bytes written).
 * input: context (buildCompareContext of the report's map and bytes), report (buildCompareReport of the same context),
 *        picks { families: [family names] (default: none), tick: [row keys] (optional: when given, ONLY these rows may
 *                be written; the screen always sends it, review round 1 N9), untick: [row keys], tickReversed: [row keys],
 *                allowNodeNameOverwrite: bool, sifEngineeringContext: object | null (the user's same-code attestation),
 *                heldAdds: Map(row key -> reason) (M4c internal: adds of the first plan that get no new block now) }.
 * output: { rows: [{ key, row, state: 'WRITE' | 'NOT_TRANSFERRED' | 'NOT_PICKED', reason, operationId }],
 *           operations (APPLY ids), plan, scoped, writable: bool, blockers }.
 */
export function planTransfer(context, report, picks = {}) {
  if (!context?.deltas || !report?.rows) refuse('CIIFR_TRANSFER_CONTEXT_REQUIRED');
  // The report must be of this map: the two files, and the map's time, settings and counts (review round 1, N4).
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  if (report.map?.target?.sha256 !== context.map?.target?.sha256 || report.map?.source?.sha256 !== context.map?.source?.sha256
    || report.map?.createdAt !== context.map?.createdAt || !same(report.map?.settings, context.map?.settings)
    || !same(report.map?.counts, context.map?.counts)) {
    refuse('CIIFR_TRANSFER_REPORT_MISMATCH');
  }
  const families = new Set(picks.families || []);
  const untick = new Set(picks.untick || []), tickReversed = new Set(picks.tickReversed || []);
  const tick = Array.isArray(picks.tick) ? new Set(picks.tick) : null;
  const keys = transferRowKeys(report);
  const deltaById = new Map(context.deltas.rows.map((d) => [d.deltaId, d]));
  // M4a: the restraint nodes whose presence differs (group -> 'CREATE' or 'DELETE'); removing needs the user's own choice.
  const structure = restraintStructure(report);
  const removeTargetOnly = picks.removeTargetOnly === true;
  // M4c (review round 1, S1): on E2's copy, an add TARGET could not take and that gets no new block now stays as it was, so it
  // cannot take the free slot of a neighbour's new block.
  const heldAdds = picks.heldAdds instanceof Map ? picks.heldAdds : null;

  // First pass: the rows that may be written (the engine needs their owners as the review input, G4).
  const rows = report.rows.map((row, i) => {
    const key = keys[i];
    const listed = (reason) => ({ key, row, state: 'NOT_TRANSFERRED', reason, operationId: null });
    if (row.outcome === OUTCOME.SAME) return { key, row, state: 'SAME', reason: null, operationId: null };
    // M4e (review round 1, N1): a split held whole names its own code.
    if (row.family === 'Not compared') return listed(NOT_TRANSFERRED[row.splitHeld] || NOT_TRANSFERRED.NOT_MAPPED);
    if (!families.has(row.family) && TRANSFER_FAMILIES.includes(row.family)) return { key, row, state: 'NOT_PICKED', reason: null, operationId: null };
    if (row.family === 'Geometry') return listed(NOT_TRANSFERRED.GEOMETRY_NEVER_WRITTEN);
    if (!TRANSFER_FAMILIES.includes(row.family)) return listed(NOT_TRANSFERRED.NO_WRITER_FAMILY);
    // M4e (note §5.6): on a split element (map status "split ..."), the held end data says so, and OD is not written to a piece.
    const split = /^split/.test(row.mapStatus || '');
    if (row.outcome === OUTCOME.HELD) return listed(split ? NOT_TRANSFERRED.SPLIT_ELEMENT_END_DATA_HELD : NOT_TRANSFERRED.HELD_PAIRING);
    if (split && row.property === 'OD') return listed(NOT_TRANSFERRED.SPLIT_PIECE_OD_NOT_WRITTEN);
    if (row.outcome === OUTCOME.NOT_MAPPED) return listed(NOT_TRANSFERRED.NOT_MAPPED);
    // M4d: a rigid added (only in SOURCE) or removed (only in TARGET) is written by the rigid stage (planRigids, E3) before any
    // other write; here it is only ticked or not, and waits for that stage.
    const rigid = row.family === 'Rigids' && row.property === RIGID_PRESENCE
      ? ({ [OUTCOME.ONLY_SOURCE]: 'ADD', [OUTCOME.ONLY_TARGET]: 'REMOVE' })[row.outcome] || null : null;
    if (rigid) {
      if (rigid === 'REMOVE' && !removeTargetOnly) return { ...listed(NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN), rigid };
      if (/^reversed/.test(row.mapStatus || '') && !tickReversed.has(key)) return listed(NOT_TRANSFERRED.OWNER_REVERSED_NOT_TICKED);
      if (untick.has(key) || (tick && !tick.has(key))) return listed(NOT_TRANSFERRED.UNTICKED);
      return { ...listed(NOT_TRANSFERRED.RIGID_NOT_PLANNED), rigid };
    }
    // M4a: a row of a restraint added (only in SOURCE) or removed (only in TARGET): its presence row or one of its value rows.
    const slot = row.family === 'Restraints' ? structure.get(restraintGroup(row)) || null : null;
    if (slot === 'DELETE' && !removeTargetOnly) return listed(NOT_TRANSFERRED.REMOVAL_NOT_CHOSEN);
    if (!slot && row.outcome === OUTCOME.ONLY_TARGET) return listed(NOT_TRANSFERRED.ONLY_IN_TARGET_M4);
    if (!slot && !WRITABLE_OUTCOMES.has(row.outcome)) return listed(NOT_TRANSFERRED.NO_TRANSFER_OPERATION);
    if (!slot && /presence$/i.test(row.property)) return listed(NOT_TRANSFERRED.STRUCTURAL_M4);
    // M3b: a record field is written by record-writer.js, not by the engine (its change is planned here, from TARGET's bytes).
    // Its own reason (node, text, no span, not exact, touching) comes before the tick: the screen never offers such a row
    // (review round 1, S3).
    const record = RECORD_FAMILIES.includes(row.family) ? planRecordField(row, context.target.bytes) : null;
    if (record?.reason) return listed(record.reason);
    if (/^reversed/.test(row.mapStatus || '') && !tickReversed.has(key)) return listed(NOT_TRANSFERRED.OWNER_REVERSED_NOT_TICKED);
    if (untick.has(key) || (tick && !tick.has(key))) return listed(NOT_TRANSFERRED.UNTICKED);
    if (record) return { key, row, state: 'WRITE', reason: null, operationId: null, record };
    const delta = deltaById.get(baseDeltaId(row));
    if (!delta) return listed(NOT_TRANSFERRED.NO_TRANSFER_OPERATION);
    return { key, row, state: 'CANDIDATE', reason: null, operationId: null, delta, ...(slot ? { slot } : {}) };
  });

  // The restraint records of one node pair are one engine operation: one unticked row of a node unticks the whole group
  // (the rows of a node share their keys, "node N"). A restraint added or removed (M4a) is written whole: any of its rows
  // not written unticks the group.
  const group = (r) => restraintGroup(r.row);
  const untickedGroups = new Set(rows.filter((r) => r.row.family === 'Restraints' && (r.reason === NOT_TRANSFERRED.UNTICKED
    || (r.state === 'NOT_TRANSFERRED' && structure.has(group(r))))).map(group));
  for (const r of rows) {
    if (r.state === 'CANDIDATE' && r.row.family === 'Restraints' && untickedGroups.has(group(r))) {
      Object.assign(r, { state: 'NOT_TRANSFERRED', reason: NOT_TRANSFERRED.RESTRAINT_GROUP_UNTICKED, delta: undefined });
    }
  }

  const candidates = rows.filter((r) => r.state === 'CANDIDATE');
  const reviewed = [...new Set(candidates.map((r) => r.delta.correspondenceId))];
  const { sourceDocument, targetDocument, sourceGraph, targetGraph, correspondence, deltas } = context;
  const review = createCiiWorkspaceReviewLedger(sourceDocument, targetDocument, [], correspondence, { reviewedCorrespondenceIds: reviewed });
  const options = { writerVersion: '1C' };
  if (picks.allowNodeNameOverwrite) options.allowNodeNameOverwrite = true;
  if (picks.sifEngineeringContext) options.sifEngineeringContext = picks.sifEngineeringContext;
  const plan = createCiiTransferPreview(sourceDocument, targetDocument, sourceGraph, targetGraph, correspondence, review, deltas, options);

  // Each candidate row -> its operation: the exact engineering delta, or (restraint rows) the operation of its node: the slot
  // operation for the rows of a restraint added or removed (M4a), the record pairing for every other restraint row. (M3a took
  // the node's first restraint operation, which could be a slot operation: M4 plan §4.)
  const opFor = (r) => (r.row.family === 'Restraints'
    ? plan.operations.find((op) => op.matchAuthority?.correspondenceId === r.delta.correspondenceId && op.family === 'RESTRAINT'
      && op.property === (r.slot ? SLOT_PROPERTY : PAIRING_PROPERTY) && op.action !== 'KEEP')
    : plan.operations.find((op) => op.engineeringDeltaId === r.delta.deltaId)) || null;
  const apply = new Map(), slotOps = new Map(), slotClaims = new Map();
  for (const r of candidates) {
    if (r.slot === 'CREATE' && heldAdds?.has(r.key)) { delete r.delta; Object.assign(r, { state: 'NOT_TRANSFERRED', reason: heldAdds.get(r.key) }); continue; }
    const op = opFor(r);
    delete r.delta;
    if (!op) { Object.assign(r, { state: 'NOT_TRANSFERRED', reason: NOT_TRANSFERRED.NO_TRANSFER_OPERATION }); continue; }
    const refused = operationVerdict(op, r.slot || null);
    if (refused) { Object.assign(r, { state: 'NOT_TRANSFERRED', reason: refused, operationId: op.operationId }); continue; }
    // (review round 1, S1) The engine plans each add on its own and gives it the block's first free slot, so two adds into one
    // block (the two ends of one element) would take the same slot. The first in the report keeps it; the other is listed
    // (write, compare the new file again, then add it). All rows of a restraint share its operation, so it stays whole.
    if (r.slot) {
      const plan = slotPlanOf(op), at = plan.pointer + ':' + plan.slot;
      if ((slotClaims.get(at) ?? op.operationId) !== op.operationId) {
        Object.assign(r, { state: 'NOT_TRANSFERRED', reason: NOT_TRANSFERRED.RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER, operationId: op.operationId });
        continue;
      }
      slotClaims.set(at, op.operationId);
    }
    Object.assign(r, { state: 'WRITE', operationId: op.operationId });
    apply.set(op.operationId, 'APPLY');
    if (r.slot) slotOps.set(op.operationId, r.slot);
  }
  // M4a: the restraints added and removed (one slot operation each), for the proof's restraint counts.
  const structureOps = { added: [...slotOps.values()].filter((s) => s === 'CREATE').length,
    removed: [...slotOps.values()].filter((s) => s === 'DELETE').length };
  const scoped = applyCiiTransferScope(plan, createCiiTransferScopeSelection(plan, apply));
  // M3b: record fields alone need no engine operation; with engine operations, a blocked scope blocks everything.
  const records = rows.filter((r) => r.state === 'WRITE' && r.record).length;
  const blockers = apply.size === 0 && records > 0 ? [] : [...(scoped.blockers || [])];
  // The user's choices go into the audit (§7.3; review round 1, N5): engineering authorisations, not only settings.
  const choices = { families: [...families], ticked: rows.filter((r) => r.state === 'WRITE').length, untick: [...untick],
    tickList: tick ? tick.size : null, tickReversed: [...tickReversed], allowNodeNameOverwrite: Boolean(picks.allowNodeNameOverwrite),
    sifEngineeringContext: picks.sifEngineeringContext || null, removeTargetOnly, restraintsAdded: structureOps.added,
    restraintsRemoved: structureOps.removed };
  const writable = apply.size > 0 ? scoped.status !== 'BLOCKED' : records > 0;
  return { rows, operations: [...apply.keys()], plan, scoped, writable, blockers, choices, structure: structureOps };
}

/**
 * M4c: the plan with new restraint blocks (engine change E2). When the engine refuses a ticked restraint add only because
 * TARGET has no restraint block at its node (NO_SINGLE_BLOCK), E2 appends an empty block for it into a copy of TARGET (in
 * the block of the element whose TO node it is, as CAESAR II does). The copy is compared and planned again, so Writer 1B
 * adds the restraint into the new block exactly as in M4a. A new block is kept only when its add is then written into it
 * and every row the first plan wrote is still written; otherwise the copy is made again without it (at most 6 rounds). On the
 * copy, the other adds the first plan could not write stay unwritten (review round 1, S1); an engine refusal on the copy path
 * lists the adds, it never stops the transfer (S2). picks.newBlockRounds (1-6, default 6) is for tests.
 * input: as planTransfer, plus progress and (M4b) first, the plan already made on `context`. output: { context, report, planned,
 * staged }: the copy's context, report and plan
 * (or the first ones when no block is added); staged: null or { append (E2 writer result), validation (E2 validator),
 * bytes (the copy), target: { name, sha256 } (TARGET's), blocks }. Each add that gets no block says why (its row's reason).
 */
export async function planNewBlocks(context, report, picks = {}, progress = () => {}, first = null) {
  // M4b: on the copy without the emptied blocks, the plan already made there (`first`) is the first plan.
  const planned0 = first || planTransfer(context, report, picks);
  const asked = new Set(planned0.rows.filter((r) => r.slot === 'CREATE' && r.state === 'NOT_TRANSFERRED' && noSingleBlock(r.reason))
    .map((r) => nodeOfRow(r.row)));
  if (!asked.size || picks.newBlocks === false) return { context, report, planned: planned0, staged: null };
  const wroteBefore = new Set(planned0.rows.filter((r) => r.state === 'WRITE').map((r) => r.key));
  const why = new Map();
  const notPlanned = (blocks) => { for (const b of blocks) why.set(b.targetNode, NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NOT_PLANNED); };
  const rounds = Number.isInteger(picks.newBlockRounds) && picks.newBlockRounds >= 1 ? Math.min(picks.newBlockRounds, 6) : 6;
  let nodes = [...asked];
  for (let round = 0; round < rounds && nodes.length; round += 1) {
    progress('adding new restraint blocks');
    const plan = buildCiiWriter2RestraintBlockAppendPlan({ targetDocument: context.targetDocument, targetNodes: nodes });
    for (const r of plan.refused) why.set(r.targetNode, r.blockers[0]);
    if (!plan.ready) break; // E2 names each node's refusal, a whole-file refusal included
    const blockNodes = new Set(plan.blocks.map((b) => b.targetNode));
    const heldAdds = new Map(planned0.rows.filter((r) => r.slot === 'CREATE' && r.state !== 'WRITE' && !blockNodes.has(nodeOfRow(r.row)))
      .map((r) => [r.key, r.reason]));
    // E2 writes the copy, the copy is mapped, compared and planned again; any refusal on this path lists the adds (S2).
    let staged1 = null;
    try { staged1 = await stageNewBlocks(context, report, picks, plan, heldAdds, progress); } catch { staged1 = null; }
    if (!staged1) { notPlanned(plan.blocks); break; }
    const { append, context1, report1, planned1, validation } = staged1;
    // Each new block must take its add (into that block), and nothing the first plan wrote may be lost.
    const opById = new Map(planned1.plan.operations.map((o) => [o.operationId, o]));
    const presence = (node) => planned1.rows.find((r) => r.slot === 'CREATE' && nodeOfRow(r.row) === node && /presence$/i.test(r.row.property));
    const lost = planned1.rows.filter((r) => wroteBefore.has(r.key) && r.state !== 'WRITE');
    const lostNodes = new Set(lost.map((r) => nodeOfRow(r.row)));
    const takes = (b) => { const p = presence(b.targetNode); return p?.state === 'WRITE' && Number(slotPlanOf(opById.get(p.operationId))?.pointer) === b.pointer; };
    const keep = plan.blocks.filter((b) => takes(b) && ![b.owner.from, b.owner.to].some((n) => lostNodes.has(n)));
    if (keep.length === plan.blocks.length && !lost.length) {
      const byNode = new Map(plan.blocks.map((b) => [b.targetNode, b]));
      for (const r of planned1.rows) {
        const b = r.slot === 'CREATE' && r.state === 'WRITE' ? byNode.get(nodeOfRow(r.row)) : null;
        if (b) r.newBlock = { pointer: b.pointer, element: b.owner.from + '-' + b.owner.to, end: b.end };
      }
      nameRefusals(planned1, why);
      planned1.choices.newBlocks = plan.blocks.length;
      planned1.newBlocks = plan.blocks.map((b) => ({ node: b.targetNode, pointer: b.pointer, element: b.owner.from + '-' + b.owner.to, end: b.end }));
      return { context: context1, report: report1, planned: planned1, staged: { append, validation, bytes: append.bytes,
        target: { name: context.map.target.name, sha256: context.map.target.sha256 }, blocks: planned1.newBlocks } };
    }
    if (keep.length === plan.blocks.length) { notPlanned(plan.blocks); break; } // a lost row no new block explains
    for (const b of plan.blocks) {
      if (keep.includes(b)) continue;
      const p = presence(b.targetNode);
      why.set(b.targetNode, takes(b) || !p || noSingleBlock(p.reason) ? NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND : p.reason);
    }
    nodes = keep.map((b) => b.targetNode);
  }
  // Blocks still open when the rounds ran out: write, compare the new file again, then add them (review round 1, N5).
  for (const n of nodes) if (!why.has(n)) why.set(n, NOT_TRANSFERRED.RESTRAINT_NEW_BLOCK_NEXT_ROUND);
  nameRefusals(planned0, why);
  return { context, report, planned: planned0, staged: null };
}
// M4c: one round's copy: E2 appends the planned blocks, the copy is re-read, mapped (the same node pairs), compared and
// planned again (with the held adds). null when the map changes or E2's validator fails; throws on an engine refusal.
async function stageNewBlocks(context, report, picks, plan, heldAdds, progress) {
  const append = applyCiiWriter2RestraintBlockAppend({ targetDocument: context.targetDocument, targetNodes: plan.blocks.map((b) => b.targetNode) });
  const name = context.target.name, sha256 = append.sha256;
  const T1 = readCiiForMap({ text: latin1Text(append.bytes), name, sha256, side: 'TARGET' });
  const reloaded = loadNodeMap({ ...context.map, target: { ...context.map.target, sha256 } }, context.sourceDoc, T1, { createdAt: context.map.createdAt });
  if (reloaded.changed.length) return null;
  progress('comparing again with the new restraint blocks');
  const context1 = await buildCompareContext({ map: reloaded.map, source: { bytes: context.source.bytes, name: context.source.name,
    doc: context.sourceDoc, document: context.sourceDocument, graph: context.sourceGraph }, target: { bytes: append.bytes, name, doc: T1 } });
  const validation = validateCiiWriter2RestraintBlockAppend({ before: context.targetDocument, after: context1.targetDocument, writerResult: append });
  if (validation.status !== 'PASS') return null;
  const report1 = await buildCompareReport({ map: reloaded.map, source: context1.source, target: context1.target },
    { context: context1, createdAt: report.createdAt });
  const planned1 = planTransfer(context1, report1, { ...picks, heldAdds });
  return { append, context1, report1, planned1, validation };
}
// M4c: an add the engine refused for having no block, that got no new block, says why (E2's code or the next round).
function nameRefusals(planned, why) {
  for (const r of planned.rows) {
    if (r.slot === 'CREATE' && r.state === 'NOT_TRANSFERRED' && noSingleBlock(r.reason) && why.has(nodeOfRow(r.row))) r.reason = why.get(nodeOfRow(r.row));
  }
}

// M4b: where each 24-row restraint block of `text` starts (index p - 1 for block p; index blockCount: the section's end), or
// null when the section is not exactly `blockCount` whole blocks under one RESTRANT marker.
function restraintBlockStarts(text, blockCount) {
  const at = text.indexOf('\n#$ RESTRANT');
  if (at < 0 || text.indexOf('\n#$ RESTRANT', at + 1) >= 0 || !Number.isSafeInteger(blockCount)) return null;
  let pos = text.indexOf('\n', at + 1) + 1;
  const starts = [];
  while (pos > 0 && pos < text.length && !text.startsWith('#$', pos)) {
    starts.push(pos);
    const nl = text.indexOf('\n', pos);
    pos = nl < 0 ? text.length : nl + 1;
  }
  if (pos <= 0 || starts.length !== blockCount * 24) return null;
  starts.push(pos);
  return Array.from({ length: blockCount + 1 }, (_, i) => starts[i * 24]);
}
// The audit's changes of one stage applied to the bytes that stage read (`text`): the new text, or null when two changes
// overlap or a change's `before` is not what `text` holds there.
function replayChanges(text, changes) {
  let out = '', cursor = 0;
  for (const c of [...changes].sort((a, b) => a.byteStart - b.byteStart || a.byteEnd - b.byteEnd)) {
    if (c.byteStart < cursor || text.slice(c.byteStart, c.byteEnd) !== c.before) return null;
    out += text.slice(cursor, c.byteStart) + c.after; cursor = c.byteEnd;
  }
  return out + text.slice(cursor);
}

/**
 * M4b: the plan without the restraint blocks the removals empty. With "remove restraints only TARGET has" ticked, a removal is
 * a Writer 1B slot CLEAR (M4a), which leaves its 24-row block in place. When the removals of this transfer clear every
 * occupied slot of a block, and no add of this transfer goes into it, the engine's own Writer 2 delete (used as it is) takes
 * the block out of a copy of TARGET instead: later blocks move up, an element pointer goes down by one for each block taken
 * out before it, the emptied block's element points at 0, and CONTROL goes down. The copy is mapped (the same node pairs),
 * compared and planned again, and the removals done are carried into that plan (carryBlockDeletes). A block taken out can let
 * another removal through (its node no longer touches two blocks); when that one empties its block too, the same is done again
 * on the copy (at most 6 rounds). A round is kept only when the engine plans exactly its blocks, its validator passes on the
 * copy, the audit's changes (all rounds, at the byte offsets of the file this stage read: TARGET, or M4d's copy when rigids
 * were added or removed first) give the copy byte for byte, every row the plan before wrote
 * is written again, and the rows still different are those before less the removals done; otherwise that round's removals
 * stay slot CLEARs and say why (`kept`). picks.blockDelete === false keeps M4a (tests).
 * input: as planTransfer, plus progress. output: { context, report, planned, deleted, kept }: the last copy's context, report
 * and plan, or the first ones (deleted null); kept: Map(row key -> why the block stays). deleted: { rounds: [{ scope, write
 * (the engine's result), validation, bytes, sha256, pointers (its blocks, in the numbers of the file it read) }], bytes,
 * sha256, document (the last copy's), target (TARGET's name and sha256), blocks: [{ pointer (TARGET's number), nodes, element,
 * round }], rows (the removal rows carried), changes (the audit's: every round, at the byte offsets of the file this stage
 * read: TARGET, or M4d's copy) }.
 */
export async function planBlockDeletes(context, report, picks = {}, progress = () => {}, first = null) {
  // M4d: on the rigid stage's copy, the plan already made there (`first`) is the first plan.
  const planned0 = first || planTransfer(context, report, picks);
  const kept = new Map();
  const none = { context, report, planned: planned0, deleted: null, kept };
  if (picks.removeTargetOnly !== true || picks.blockDelete === false) return none;
  const original = latin1Text(context.target.bytes);
  let at = { context, report, planned: planned0 }, fields = new Map(), cut = [];
  const rounds = [], rows = [], blocks = [], cutSpans = [], cutPointers = [];
  // picks.blockDeleteRounds (1-6, default 6) is for tests.
  const most = Number.isInteger(picks.blockDeleteRounds) && picks.blockDeleteRounds >= 1 ? Math.min(picks.blockDeleteRounds, 6) : 6;
  for (let k = 1; k <= most; k += 1) {
    const r = await blockDeleteRound(at, picks, k, kept, progress);
    if (!r) break;
    // Into TARGET's numbers: CONTROL and the element pointers lie before RESTRANT, so their offsets do not move; a block's
    // offset (and its number) grows by what the rounds before took out ahead of it.
    const toTarget = (x) => { let t = x; for (const s of cutSpans) if (s.start <= t) t += s.length; return t; };
    const toTargetPointer = (p) => { let t = p; for (const d of cutPointers) if (d <= t) t += 1; return t; };
    // A field moved in more than one round is one change (TARGET's `before`, the last `after`), owned as in one round (review
    // round 1, N3): the CONTROL count and a pointer moved down by every block taken out before it, in any round; a pointer
    // that goes to 0 by its own block's removals only.
    const fields1 = new Map(fields);
    for (const c of r.changes.filter((x) => x.field !== BLOCK_DELETE_FIELDS[2])) {
      const prev = fields1.get(c.byteStart), toZero = c.field === BLOCK_DELETE_FIELDS[1] && Number(c.after) === 0;
      fields1.set(c.byteStart, prev && !toZero ? { ...prev, after: c.after, operations: [...new Set([...prev.operations, ...c.operations])],
        rows: [...new Set([...prev.rows, ...c.rows])] } : prev ? { ...prev, after: c.after, operations: c.operations, rows: c.rows } : c);
    }
    const cutNow = r.changes.filter((x) => x.field === BLOCK_DELETE_FIELDS[2])
      .map((c) => ({ ...c, byteStart: toTarget(c.byteStart), byteEnd: toTarget(c.byteStart) + c.byteEnd - c.byteStart }));
    const changes = [...[...fields1.values()].filter((c) => c.before !== c.after), ...cut, ...cutNow];
    if (replayChanges(original, changes) !== r.round.write.byteString) {
      for (const x of r.rows) kept.set(x.key, NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NOT_PLANNED);
      break;
    }
    rows.push(...r.rows.map((x) => ({ ...x, blockDeleted: { ...x.blockDeleted, pointer: toTargetPointer(x.blockDeleted.pointer), round: k } })));
    blocks.push(...r.blocks.map((b) => ({ ...b, pointer: toTargetPointer(b.pointer), round: k })));
    cutPointers.push(...r.blocks.map((b) => toTargetPointer(b.pointer)));
    cutPointers.sort((a, b) => a - b);
    cutSpans.push(...cutNow.map((c) => ({ start: c.byteStart, length: c.byteEnd - c.byteStart })));
    cutSpans.sort((a, b) => a.start - b.start);
    fields = fields1; cut = [...cut, ...cutNow]; rounds.push(r.round);
    at = { context: r.context, report: r.report, planned: r.planned };
  }
  // (review round 1, N2) The rounds ran out with blocks still emptied: those removals clear their slots and say so.
  if (rounds.length === most) {
    const left = emptiedBlocks(at.context, at.planned, kept);
    for (const p of left.whole) for (const x of left.byPointer.get(p)) kept.set(x.key, NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NEXT_ROUND);
  }
  if (!rounds.length) return none;
  const last = rounds[rounds.length - 1];
  const changes = [...[...fields.values()].filter((c) => c.before !== c.after), ...cut].sort((a, b) => a.byteStart - b.byteStart);
  return { ...at, kept, deleted: { rounds, bytes: last.bytes, sha256: last.sha256, document: at.context.targetDocument,
    target: { name: context.map.target.name, sha256: context.map.target.sha256 }, blocks, rows, changes } };
}

// M4b: the blocks the plan's removals empty (each occupied slot cleared, no add of this transfer going into it), in order, and
// the removal rows by block; a block an add goes into is noted in `kept`.
function emptiedBlocks(context, planned0, kept) {
  const opById = new Map(planned0.plan.operations.map((o) => [o.operationId, o]));
  const planOf = (r) => slotPlanOf(opById.get(r.operationId));
  const pointerOf = (r) => Number(planOf(r)?.pointer);
  const removals = planned0.rows.filter((r) => r.slot === 'DELETE' && r.state === 'WRITE');
  const byPointer = new Map(), whole = [];
  if (!removals.length) return { whole, byPointer, planOf, pointerOf };
  // The occupied slots, block by block. A block an add of this transfer goes into stays (it is not left empty).
  const occupied = new Map();
  for (const recs of Object.values(context.targetDocument?.auxiliaryEvidence?.restraints?.byNode || {})) {
    for (const rec of recs) {
      const p = Number(rec.pointer);
      if (!occupied.has(p)) occupied.set(p, new Set());
      occupied.get(p).add(Number(rec.slot));
    }
  }
  const addInto = new Set(planned0.rows.filter((r) => r.slot === 'CREATE' && r.state === 'WRITE').map(pointerOf));
  for (const r of removals) { const p = pointerOf(r); if (!byPointer.has(p)) byPointer.set(p, []); byPointer.get(p).push(r); }
  for (const [p, rs] of byPointer) {
    const cleared = new Set(rs.map((r) => Number(planOf(r)?.slot)));
    if (![...(occupied.get(p) || [])].every((s) => cleared.has(s))) continue; // other restraints stay in it: a CLEAR (M4a)
    // (review round 2, N1) A block kept in an earlier round keeps its reason: the engine would refuse it again, and the
    // rounds limit must not word it as one more round.
    const was = rs.map((r) => kept.get(r.key)).find(Boolean);
    if (was) { for (const r of rs) kept.set(r.key, was); continue; }
    if (addInto.has(p)) { for (const r of rs) kept.set(r.key, NOT_TRANSFERRED.RESTRAINT_BLOCK_KEPT_FOR_ADD); continue; }
    whole.push(p);
  }
  whole.sort((a, b) => a - b);
  return { whole, byPointer, planOf, pointerOf };
}

// M4b: one round of planBlockDeletes on `at` (TARGET, or the copy of the round before): null when no block is emptied (or the
// round is not kept: `kept` then says why for its removals), else the new copy's context, report and plan, the round, its
// removal rows (with `blockDeleted`), its blocks, and its audit changes (at the byte offsets of the file the round read).
async function blockDeleteRound({ context, report, planned: planned0 }, picks, k, kept, progress) {
  const { byPointer, planOf, pointerOf, whole: emptied } = emptiedBlocks(context, planned0, kept);
  let whole = emptied;
  if (!whole.length) return null;
  const keep = (why) => { for (const p of whole) for (const r of byPointer.get(p)) kept.set(r.key, why); return null; };
  const NOT_PLANNED = NOT_TRANSFERRED.RESTRAINT_BLOCK_DELETE_NOT_PLANNED;
  try {
    progress('taking out the emptied restraint blocks');
    // (review round 1, N1) A refusal that names its blocks (CODE:pointer:...) keeps those blocks only, with that code, and
    // the rest are planned again; a refusal of the whole file keeps them all.
    let scope = null, plan = null;
    while (whole.length) {
      const apply = new Map(whole.flatMap((p) => byPointer.get(p).map((r) => [r.operationId, 'APPLY'])));
      scope = applyCiiTransferScope(planned0.plan, createCiiTransferScopeSelection(planned0.plan, apply));
      plan = buildCiiWriter2RestraintDeleteCompactionPlan({ targetDocument: context.targetDocument, transferPlan: scope });
      if (plan.ready) break;
      const named = (plan.blockers || []).map((b) => String(b).split(':')).map(([code, p]) => ({ code, p: Number(p) }));
      if (!named.length || !named.every((b) => whole.includes(b.p))) return keep(String(plan.blockers?.[0] || NOT_PLANNED).split(':')[0]);
      const out = new Map();
      for (const b of named) if (!out.has(b.p)) out.set(b.p, b.code);
      for (const [p, code] of out) for (const r of byPointer.get(p)) kept.set(r.key, code);
      whole = whole.filter((p) => !out.has(p));
    }
    if (!whole.length) return null;
    if (JSON.stringify([...plan.deletedPointers]) !== JSON.stringify(whole)) return keep(NOT_PLANNED);
    const ownerOf = new Map(plan.pointerChanges.filter((c) => Number(c.newPointer) === 0).map((c) => [Number(c.oldPointer), c.from + '-' + c.to]));
    if (!whole.every((p) => ownerOf.has(p))) return keep(NOT_PLANNED);
    const write = applyCiiWriter2RestraintDeleteCompaction({ targetDocument: context.targetDocument, transferPlan: scope });
    // The audit names each change on its own: CONTROL, each element pointer moved, each block taken out (not the engine's one
    // rewrite of the whole section); applied to the file the round read they must give the engine's copy byte for byte.
    const original = latin1Text(context.target.bytes), starts = restraintBlockStarts(original, plan.blockCountBefore);
    if (!starts) return keep(NOT_PLANNED);
    const carried = whole.flatMap((p) => byPointer.get(p));
    const idOf = (r) => BLOCK_DELETE_ID + k + ':' + r.operationId;
    const owned = (pointers) => {
      const rs = carried.filter((r) => pointers.includes(pointerOf(r)));
      return { operations: [...new Set(rs.map(idOf))], rows: rs.map((r) => r.key) };
    };
    const changes = [];
    const stageChange = (byteStart, byteEnd, before, after, section, field, pointers) => changes.push({ stage: 'restraint blocks removed',
      byteStart, byteEnd, before, after, section, field, ...owned(pointers), rule: BLOCK_DELETE_RULE });
    for (const m of write.mutations) {
      if (m.kind === 'CONTROL_RESTRAINT_BLOCK_COUNT') stageChange(m.byteStart, m.byteEnd, m.beforeField, m.afterField, 'CONTROL', BLOCK_DELETE_FIELDS[0], whole);
      else if (m.kind === 'ELEMENT_RESTRAINT_POINTER') {
        stageChange(m.byteStart, m.byteEnd, m.beforeField, m.afterField, 'ELEMENTS', BLOCK_DELETE_FIELDS[1],
          Number(m.newPointer) === 0 ? [Number(m.oldPointer)] : whole.filter((p) => p < Number(m.oldPointer)));
      } else if (m.kind !== 'RESTRAINT_SECTION_PAYLOAD') return keep(NOT_PLANNED);
    }
    for (const p of whole) stageChange(starts[p - 1], starts[p], original.slice(starts[p - 1], starts[p]), '', 'RESTRANT', BLOCK_DELETE_FIELDS[2], [p]);
    if (replayChanges(original, changes) !== write.byteString) return keep(NOT_PLANNED);
    const bytes = Uint8Array.from(write.byteString, (c) => c.charCodeAt(0) & 0xff);
    const sha256 = await sha256Hex(bytes), name = context.target.name;
    const T1 = readCiiForMap({ text: write.byteString, name, sha256, side: 'TARGET' });
    const reloaded = loadNodeMap({ ...context.map, target: { ...context.map.target, sha256 } }, context.sourceDoc, T1, { createdAt: context.map.createdAt });
    if (reloaded.changed.length) return keep(NOT_PLANNED);
    progress('comparing again without the emptied restraint blocks');
    const context1 = await buildCompareContext({ map: reloaded.map, source: { bytes: context.source.bytes, name: context.source.name,
      doc: context.sourceDoc, document: context.sourceDocument, graph: context.sourceGraph }, target: { bytes, name, doc: T1 } });
    const validation = validateCiiWriter2RestraintDeleteCompaction({ before: context.targetDocument, after: context1.targetDocument,
      transferPlan: scope, writerResult: write });
    if (validation.status !== 'PASS') return keep(NOT_PLANNED);
    const report1 = await buildCompareReport({ map: reloaded.map, source: context1.source, target: context1.target },
      { context: context1, createdAt: report.createdAt });
    const planned1 = planTransfer(context1, report1, picks);
    // Nothing else moves: each row the plan before wrote is written again, and the rows still different are those before less
    // the removals done (which the copy no longer has).
    const carriedKeys = new Set(carried.map((r) => r.key));
    const state1 = new Map(planned1.rows.map((r) => [r.key, r.state]));
    const lost = planned0.rows.filter((r) => r.state === 'WRITE' && !carriedKeys.has(r.key) && state1.get(r.key) !== 'WRITE');
    const differ = (rows) => JSON.stringify(rows.filter((r) => r.state !== 'SAME' && !carriedKeys.has(r.key)).map((r) => r.key).sort());
    if (lost.length || differ(planned0.rows) !== differ(planned1.rows) || planned1.rows.some((r) => carriedKeys.has(r.key))
      || (planned1.operations.length && planned1.scoped.status === 'BLOCKED')) return keep(NOT_PLANNED);
    const rows = carried.map((r) => ({ key: r.key, row: r.row, state: 'WRITE', reason: null, operationId: idOf(r), slot: 'DELETE',
      blockDeleted: { pointer: pointerOf(r), node: String(planOf(r)?.targetNode), slot: Number(planOf(r)?.slot), element: ownerOf.get(pointerOf(r)) } }));
    const blocks = whole.map((p) => ({ pointer: p, nodes: [...new Set(byPointer.get(p).map((r) => String(planOf(r)?.targetNode)))], element: ownerOf.get(p) }));
    return { context: context1, report: report1, planned: planned1, rows, blocks, changes,
      round: { scope, write, validation: validation.status, bytes, sha256, pointers: whole } };
  } catch {
    return keep(NOT_PLANNED);
  }
}

/**
 * M4d: the plan with the rigids added and removed (engine change E3), made first of all, on TARGET. Each ticked rigid presence
 * row names one element pair (the correspondence row the report made it from): a rigid only SOURCE has is added to the TARGET
 * element with SOURCE's row (weight and type); one only TARGET has (with "remove what is only in TARGET") is removed. E3 writes
 * a copy of TARGET; the copy is mapped (the same node pairs), compared and planned again, and the rows done are carried into
 * the transfer (carryRigids). The copy is kept only when E3's validator passes on it, the audit's changes (at TARGET's byte
 * offsets) give it byte for byte, every row the plan on TARGET wrote is written again, and the rows still different are those
 * before less the rigid rows done; otherwise no rigid is written and each says why (`kept`). picks.rigids === false: no stage
 * (tests). input: as planTransfer, plus progress. output: { context, report, planned, rigids, kept }: the copy's context,
 * report and plan, or TARGET's (rigids null; planned null when no rigid row differs); rigids: { write (E3's result),
 * validation, bytes, sha256, target (TARGET's name and sha256), context, report, adds: [{ element, pointer, weight, type }],
 * removes: [{ element, pointer }], rows (the rigid rows carried), changes (the audit's, at TARGET's byte offsets), operations }.
 */
export async function planRigids(context, report, picks = {}, progress = () => {}) {
  const kept = new Map();
  const none = { context, report, planned: null, rigids: null, kept };
  const differs = report.rows.some((r) => r.family === 'Rigids' && r.property === RIGID_PRESENCE
    && (r.outcome === OUTCOME.ONLY_SOURCE || r.outcome === OUTCOME.ONLY_TARGET));
  if (!differs || picks.rigids === false) return none;
  const planned0 = planTransfer(context, report, picks);
  const at0 = { ...none, planned: planned0 };
  const asked = planned0.rows.filter((r) => r.rigid && r.reason === NOT_TRANSFERRED.RIGID_NOT_PLANNED);
  if (!asked.length) return at0;
  const keepAll = (why, rows = asked) => { for (const r of rows) kept.set(r.key, why); return at0; };
  try {
    progress('adding and removing rigids');
    // Each row's element pair: the one correspondence row whose two elements the row names.
    const sEdge = new Map(context.sourceGraph.edges.map((e) => [e.elementId, e])), tEdge = new Map(context.targetGraph.edges.map((e) => [e.elementId, e]));
    const sElements = context.sourceDocument?.auxiliaryEvidence?.elements || {};
    const byIndex = new Map(), adds = [], removes = [];
    for (const r of asked) {
      const pairs = context.correspondence.elementRows.filter((c) => (c.targetElementIds || []).length === 1
        && stripElementId(c.sourceElementId) + ' rigid' === r.row.sourceKey && stripElementId(c.targetElementIds[0]) + ' rigid' === r.row.targetKey);
      const s = pairs.length === 1 ? sEdge.get(pairs[0].sourceElementId) : null, t = pairs.length === 1 ? tEdge.get(pairs[0].targetElementIds[0]) : null;
      const index = Number(t?.parsedElementIndex);
      if (!s || !t || !Number.isSafeInteger(index) || byIndex.has(index)) { kept.set(r.key, NOT_TRANSFERRED.RIGID_ELEMENT_NOT_UNIQUE); continue; }
      if (r.rigid === 'ADD') {
        // SOURCE's row: exactly the two values, weight and type (review round 1, N1).
        const values = sElements[String(s.parsedElementIndex)]?.rigidRecord?.rawFields;
        if (!Array.isArray(values) || values.length !== 2) { kept.set(r.key, NOT_TRANSFERRED.RIGID_SOURCE_ROW_REQUIRED); continue; }
        adds.push({ parsedElementIndex: index, weight: Number(values[0]), type: Number(values[1]) });
      } else removes.push({ parsedElementIndex: index });
      byIndex.set(index, r);
    }
    if (!byIndex.size) return at0;
    const plan = buildCiiWriter2RigidPlan({ targetDocument: context.targetDocument, adds, removes });
    for (const x of plan.refused) kept.set(byIndex.get(x.parsedElementIndex).key, x.blockers[0]);
    const refused = new Set(plan.refused.map((x) => x.parsedElementIndex));
    const doing = [...byIndex].filter(([i]) => !refused.has(i)).map(([, r]) => r);
    const doingAt = new Set([...byIndex.keys()].filter((i) => !refused.has(i)));
    if (!plan.ready || !doing.length) return at0;
    const write = applyCiiWriter2Rigid({ targetDocument: context.targetDocument,
      adds: adds.filter((a) => !refused.has(a.parsedElementIndex)), removes: removes.filter((x) => !refused.has(x.parsedElementIndex)) });
    const done = write.plan;
    const NOT_PLANNED = NOT_TRANSFERRED.RIGID_NOT_PLANNED;
    if (done.adds.length + done.removes.length !== doing.length) return keepAll(NOT_PLANNED, doing);
    // The audit names each change on its own, owned by its rows: the CONTROL count (every rigid row done), each element pointer
    // (its own row; a rigid pointer moved down, the removals below it), each row taken out, the rows appended.
    const rowOf = (index) => byIndex.get(index);
    const idOf = (r) => RIGID_ID + r.key;
    const owned = (rows) => ({ operations: [...new Set(rows.map(idOf))], rows: rows.map((r) => r.key) });
    const removedAt = done.removes.map((x) => ({ pointer: x.pointer, r: rowOf(x.parsedElementIndex) }));
    const changes = [];
    const SECTION = { [RIGID_E3_CHANGES.CONTROL]: 'CONTROL', [RIGID_E3_CHANGES.POINTER]: 'ELEMENTS' };
    for (const m of write.mutations) {
      const rows = m.kind === RIGID_E3_CHANGES.CONTROL ? doing
        : m.kind === RIGID_E3_CHANGES.POINTER ? (doingAt.has(m.parsedElementIndex) ? [rowOf(m.parsedElementIndex)]
          : removedAt.filter((x) => x.pointer < m.oldPointer).map((x) => x.r))
          : m.kind === RIGID_E3_CHANGES.ROW_REMOVED ? [rowOf(m.parsedElementIndex)]
            : m.kind === RIGID_E3_CHANGES.ROWS_APPENDED ? m.elements.map(rowOf) : null;
      if (!rows || !rows.length || rows.some((x) => !x)) return keepAll(NOT_PLANNED, doing);
      changes.push({ stage: 'rigids', byteStart: m.byteStart, byteEnd: m.byteEnd, before: m.beforeField, after: m.afterField,
        section: SECTION[m.kind] || 'RIGID', field: m.kind, ...owned(rows), rule: RIGID_RULE });
    }
    const original = latin1Text(context.target.bytes);
    if (replayChanges(original, changes) !== write.byteString) return keepAll(NOT_PLANNED, doing);
    const bytes = Uint8Array.from(write.byteString, (c) => c.charCodeAt(0) & 0xff);
    const sha256 = await sha256Hex(bytes), name = context.target.name;
    const T1 = readCiiForMap({ text: write.byteString, name, sha256, side: 'TARGET' });
    const reloaded = loadNodeMap({ ...context.map, target: { ...context.map.target, sha256 } }, context.sourceDoc, T1, { createdAt: context.map.createdAt });
    if (reloaded.changed.length) return keepAll(NOT_PLANNED, doing);
    progress('comparing again with the rigids added and removed');
    const context1 = await buildCompareContext({ map: reloaded.map, source: { bytes: context.source.bytes, name: context.source.name,
      doc: context.sourceDoc, document: context.sourceDocument, graph: context.sourceGraph }, target: { bytes, name, doc: T1 } });
    const validation = validateCiiWriter2Rigid({ before: context.targetDocument, after: context1.targetDocument, writerResult: write });
    if (validation.status !== 'PASS') return keepAll(NOT_PLANNED, doing);
    const report1 = await buildCompareReport({ map: reloaded.map, source: context1.source, target: context1.target },
      { context: context1, createdAt: report.createdAt });
    const planned1 = planTransfer(context1, report1, picks);
    // Nothing else moves: each row the plan on TARGET wrote is written again, and the rows still different are those before
    // less the rigid rows done (which the copy no longer has).
    const doneKeys = new Set(doing.map((r) => r.key));
    const state1 = new Map(planned1.rows.map((r) => [r.key, r.state]));
    const lost = planned0.rows.filter((r) => r.state === 'WRITE' && state1.get(r.key) !== 'WRITE');
    const differ = (rows) => JSON.stringify(rows.filter((r) => r.state !== 'SAME' && !doneKeys.has(r.key)).map((r) => r.key).sort());
    if (lost.length || differ(planned0.rows) !== differ(planned1.rows) || planned1.rows.some((r) => doneKeys.has(r.key))) return keepAll(NOT_PLANNED, doing);
    const element = (x) => x.from + '-' + x.to;
    const addOf = new Map(done.adds.map((a) => [a.parsedElementIndex, a])), removeOf = new Map(done.removes.map((x) => [x.parsedElementIndex, x]));
    const rows = [...byIndex].filter(([i]) => !refused.has(i)).map(([i, r]) => ({ key: r.key, row: r.row, state: 'WRITE', reason: null,
      operationId: idOf(r), rigid: r.rigid,
      ...(addOf.has(i) ? { rigidAdded: { element: element(addOf.get(i)), pointer: addOf.get(i).pointer, weight: addOf.get(i).weight, type: addOf.get(i).type } }
        : { rigidRemoved: { element: element(removeOf.get(i)), pointer: removeOf.get(i).pointer } }) }));
    return { context: context1, report: report1, planned: planned1, kept, rigids: { write, validation: validation.status, bytes, sha256,
      target: { name: context.map.target.name, sha256: context.map.target.sha256 }, context: context1, report: report1,
      adds: done.adds.map((a) => ({ element: element(a), pointer: a.pointer, weight: a.weight, type: a.type })),
      removes: done.removes.map((x) => ({ element: element(x), pointer: x.pointer })), rows, changes,
      operations: [...new Set(rows.map((r) => r.operationId))] } };
  } catch {
    // A row that already says why keeps its own reason (review round 1, N6).
    return keepAll(NOT_TRANSFERRED.RIGID_NOT_PLANNED, asked.filter((r) => !kept.has(r.key)));
  }
}

/** M4d: the rigids the stage added and removed, carried into the plan the transfer writes (made on the stage's copy); a rigid
 * row not written says why (`kept`). Changes `planned` in place and returns it. */
export function carryRigids(planned, { rigids = null, kept = new Map() } = {}) {
  for (const r of planned.rows) if (r.rigid && r.state !== 'WRITE' && kept.has(r.key)) r.reason = kept.get(r.key);
  if (!rigids) return planned;
  planned.rows.push(...rigids.rows.map((r) => ({ ...r })));
  planned.choices = { ...planned.choices, ticked: (planned.choices?.ticked || 0) + rigids.rows.length,
    rigidsAdded: rigids.adds.length, rigidsRemoved: rigids.removes.length };
  planned.rigids = { rule: RIGID_RULE, adds: rigids.adds, removes: rigids.removes, operations: rigids.operations };
  // The rigids are a write of their own, with or without other rows.
  if (!planned.operations.length && !planned.blockDeletes && !planned.rows.some((r) => r.state === 'WRITE' && r.record)) {
    Object.assign(planned, { writable: true, blockers: [] });
  }
  return planned;
}

/** M4b: the removals the block delete did, carried into the plan the transfer writes (made on the copy), with their counts;
 * a removal whose block stays says why (`blockKept`). Changes `planned` in place and returns it. */
export function carryBlockDeletes(planned, { deleted = null, kept = new Map() } = {}) {
  for (const r of planned.rows) if (r.slot === 'DELETE' && r.state === 'WRITE' && kept.has(r.key)) r.blockKept = kept.get(r.key);
  if (!deleted) return planned;
  planned.rows.push(...deleted.rows.map((r) => ({ ...r, blockDeleted: { ...r.blockDeleted } })));
  const operations = [...new Set(deleted.rows.map((r) => r.operationId))];
  planned.structure = { ...planned.structure, removed: (planned.structure?.removed || 0) + operations.length };
  planned.choices = { ...planned.choices, ticked: (planned.choices?.ticked || 0) + deleted.rows.length,
    restraintsRemoved: (planned.choices?.restraintsRemoved || 0) + operations.length, blocksRemoved: deleted.blocks.length };
  planned.blockDeletes = { rule: BLOCK_DELETE_RULE, blocks: deleted.blocks, operations };
  // The blocks taken out are a write of their own, with or without other rows.
  if (!planned.operations.length && !planned.rows.some((r) => r.state === 'WRITE' && r.record)) Object.assign(planned, { writable: true, blockers: [] });
  return planned;
}

/** The new file's name (§7.3): <TARGET name>_from_<SOURCE name>.cii */
export function transferFileName(sourceName, targetName) {
  const stem = (name) => String(name || 'file').replace(/\.[^.]*$/, '');
  return stem(targetName) + '_from_' + stem(sourceName) + '.cii';
}

/**
 * Write the planned operations into a new TARGET copy (§7.2, §7.3). The writer re-reads TARGET and refuses a TARGET whose
 * sha is not the planned one (CII_WRITER_1C_STALE_TARGET_HASH).
 * output: { bytes (Uint8Array), fileName, sha256, audit (CIIFR.TransferAudit.v1), applied (the writer's result) }.
 */
export async function writeTransfer(context, planned, targetBytes, names = {}, staged = null, deleted = null, rigids = null) {
  if (!planned?.writable) refuse('CIIFR_TRANSFER_NOTHING_TO_WRITE');
  // M4d: with rigids added or removed, they are the rigid stage's copy's (or a later stage's copy of it).
  if (rigids && ((!staged && !deleted && !sameBytes(targetBytes, rigids.bytes)) || !planned.rigids)) refuse('CIIFR_M4D_STAGED_COPY_REQUIRED');
  // M4c: with new blocks, `context`, `planned` and `targetBytes` are the copy's (planNewBlocks); the audit names TARGET.
  if (staged && (!planned.operations.length || !sameBytes(targetBytes, staged.bytes))) refuse('CIIFR_M4C_STAGED_COPY_REQUIRED');
  // M4b: with emptied blocks taken out, they are the copy's too (planBlockDeletes; then M4c's copy of it, if any).
  if (deleted && ((!staged && !sameBytes(targetBytes, deleted.bytes)) || !planned.blockDeletes?.blocks?.length)) refuse('CIIFR_M4B_STAGED_COPY_REQUIRED');
  let bytes, applied = null;
  if (planned.operations.length) {
    const preview = { writerVersion: '1C', targetDocument: context.targetDocument, transferPlan: planned.scoped, correspondence: context.correspondence };
    applied = await applyCiiWorkspaceTargetWriter1C(preview, targetBytes);
    bytes = Uint8Array.from(applied.byteString, (c) => c.charCodeAt(0) & 0xff);
  } else {
    // M3b, record fields only: the same stale-TARGET rule as the engine's (the TARGET must be the one the map was made of).
    if (await sha256Hex(targetBytes) !== context.map.target.sha256) refuse('CIIFR_M3B_STALE_TARGET_HASH');
    bytes = targetBytes.slice();
  }
  // M3b: the record fields, into the engine's new TARGET (other sections; same length) or into the TARGET copy.
  const recordRows = planned.rows.filter((r) => r.state === 'WRITE' && r.record);
  if (recordRows.length) bytes = applyRecordFields(bytes, recordRows.map((r) => r.record));
  const sha256 = await sha256Hex(bytes);
  const operationRows = new Map();
  for (const r of planned.rows) if (r.state === 'WRITE') operationRows.set(r.operationId, [...(operationRows.get(r.operationId) || []), r.key]);
  const ruleOf = new Map(planned.plan.operations.map((op) => [op.operationId, op.policyAuthority]));
  const target = rigids ? rigids.target : deleted ? deleted.target : staged ? staged.target : context.map.target;
  // M4b (review round 2, N3): each removal whose emptied block stays, node by node, with the code that says why.
  const blocksKept = [...new Map(planned.rows.filter((r) => r.state === 'WRITE' && r.blockKept).map((r) => [nodeOfRow(r.row), r.blockKept]))]
    .map(([node, code]) => ({ node, code }));
  // Each stage's changes are at the byte offsets of the file that stage read: M4d's (rigids) at TARGET's; M4b's (blocks taken
  // out) at those of TARGET or M4d's copy; then
  // M4c's (new blocks) at those of TARGET or M4b's copy, then the engine's slot and field changes and the record fields at
  // those of the last copy.
  // M4c: E2's changes come before the slot changes; each belongs to the rows (and slot operations) of its nodes.
  const newBlockRows = (nodes) => planned.rows.filter((r) => r.state === 'WRITE' && r.newBlock && nodes.includes(nodeOfRow(r.row)));
  const newBlockChanges = (staged?.append.mutations || []).map((m) => {
    const rs = newBlockRows(m.nodes || []);
    return { stage: 'new restraint blocks', byteStart: m.byteStart, byteEnd: m.byteEnd, before: m.beforeField, after: m.afterField,
      section: { CONTROL_RESTRAINT_BLOCK_COUNT: 'CONTROL', ELEMENT_RESTRAINT_POINTER: 'ELEMENTS' }[m.kind] || 'RESTRANT', field: m.kind,
      operations: [...new Set(rs.map((r) => r.operationId))], rule: NEW_BLOCK_RULE, rows: rs.map((r) => r.key) };
  });
  const audit = {
    schema: TRANSFER_AUDIT_SCHEMA,
    source: { name: names.source || context.map.source.name, sha256: context.map.source.sha256 },
    target: { name: names.target || target.name, sha256: target.sha256 },
    output: { name: transferFileName(names.source || context.map.source.name, names.target || target.name), sha256 },
    map: { createdAt: context.map.createdAt, settings: context.map.settings }, choices: planned.choices || null,
    writer: applied?.writer ?? null, validation: applied?.validation?.status ?? null,
    recordWriter: recordRows.length ? RECORD_RULE : null,
    // M4c: the new blocks (E2), the copy they made (the engine's slot changes below are at the copy's byte offsets).
    newBlocks: staged ? { rule: NEW_BLOCK_RULE, blocks: staged.blocks, validation: staged.validation.status,
      copySha256: staged.append.sha256, bytesAdded: staged.bytes.length - staged.append.byteLengthBefore } : null,
    // M4b: the blocks the removals emptied, taken out by the engine's Writer 2 delete into a copy of TARGET.
    // (Each round's copy is in `rounds`; the changes below are all rounds' together, at the byte offsets of the file this
    // stage read: TARGET, or M4d's copy when rigids ran first; see `stage` on each change.)
    deletedBlocks: deleted ? { rule: BLOCK_DELETE_RULE, blocks: deleted.blocks,
      rounds: deleted.rounds.map((r) => ({ blocks: r.pointers.length, validation: r.validation, copySha256: r.sha256 })),
      validation: deleted.rounds.every((r) => r.validation === 'PASS') ? 'PASS' : 'FAIL', copySha256: deleted.sha256,
      bytesRemoved: deleted.rounds[0].write.byteLengthBefore - deleted.bytes.length,
      pointersMoved: deleted.changes.filter((c) => c.field === BLOCK_DELETE_FIELDS[1]).length } : null,
    blocksKept: blocksKept.length ? blocksKept : null,
    // M4d: the rigids added and removed by E3 into a copy of TARGET, before every other stage.
    rigids: rigids ? { rule: RIGID_RULE, added: rigids.adds, removed: rigids.removes, validation: rigids.validation,
      copySha256: rigids.sha256, bytesChanged: rigids.bytes.length - rigids.write.byteLengthBefore,
      pointersMoved: rigids.changes.filter((c) => c.field === RIGID_E3_CHANGES.POINTER).length } : null,
    changes: [...(rigids?.changes || []), ...(deleted?.changes || []), ...newBlockChanges, ...(applied?.mutations || []).map((m) => ({
      byteStart: m.absoluteByteStart, byteEnd: m.absoluteByteEnd,
      before: m.beforeField ?? m.claims?.[0]?.beforeField ?? null, after: m.afterField ?? null,
      section: m.section ?? m.claims?.[0]?.section ?? null, field: m.field ?? m.fieldIdentity ?? m.claims?.[0]?.fieldIdentity ?? null,
      operations: m.operationIds || [m.operationId].filter(Boolean),
      rule: m.claims?.[0]?.policyAuthority ?? (m.operationIds || [m.operationId]).map((id) => ruleOf.get(id)).find(Boolean) ?? null,
      rows: (m.operationIds || [m.operationId]).flatMap((id) => operationRows.get(id) || []),
    })), ...recordRows.map((r) => ({
      byteStart: r.record.byteStart, byteEnd: r.record.byteEnd, before: r.record.before, after: r.record.after,
      section: r.row.family, field: r.row.property, operations: [], rule: RECORD_RULE, rows: [r.key],
    }))],
  };
  return { bytes, fileName: audit.output.name, sha256, audit, applied };
}

const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
// The proof hashes the new bytes itself (Web Crypto: the page, the Worker and node all have it); it never trusts the writer's.
async function sha256Hex(bytes) {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// The intake's own summary: the version line and every record count (elements, nodes, bends, rigids, restraints, ...).
const intakeEntries = (document) => Object.entries(document?.summary || {})
  .filter(([k, v]) => k === 'version' || (/Count$/.test(k) && typeof v === 'number')).sort(([a], [b]) => a.localeCompare(b));
const intakeCounts = (document) => JSON.stringify(intakeEntries(document));
// The counts that differ, in words ("bendCount 28 -> 29"), for a failed re-read (review round 1, S4 and N3).
const countChanges = (d0, d1) => {
  const after = new Map(intakeEntries(d1));
  const keys = new Set([...intakeEntries(d0).map(([k]) => k), ...after.keys()]);
  const before = new Map(intakeEntries(d0));
  return [...keys].filter((k) => JSON.stringify(before.get(k)) !== JSON.stringify(after.get(k)))
    .map((k) => k + ' ' + (before.get(k) ?? 'none') + ' -> ' + (after.get(k) ?? 'none'));
};
const bytesText = (bytes, a, b) => { let s = ''; for (let i = a; i < b && i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]); return s; };
// M4a: the intake counts a restraint added or removed moves (one restraint per node, so both by one per restraint).
const RESTRAINT_COUNTS = Object.freeze(['restraintNodeCount', 'restraintRecordCount']);
// The intake counts the new TARGET must have: TARGET's own, with the restraint counts moved by `net` (added less removed).
const expectedCounts = (document, net) => JSON.stringify(intakeEntries(document)
  .map(([k, v]) => [k, net && RESTRAINT_COUNTS.includes(k) ? v + net : v]));

/**
 * The automatic proof (§7.4). input: { context, report, planned, written, sourceBytes, targetBytes }.
 * output: { ok, checks: [{ id, ok, text }], after (the re-compare report) }.
 */
export async function proveTransfer({ context, report, planned, written, sourceBytes, targetBytes, staged = null, deleted = null, rigids = null }) {
  const checks = [];
  const check = (id, ok, text) => { checks.push({ id, ok: Boolean(ok), text }); return ok; };
  const newBytes = written.bytes;
  // M4d: the rigid stage read TARGET and every later stage read its copy. Its own checks come first (custody of TARGET, its
  // audited changes replayed, E3's validator run again on the copy's own bytes); then the rest of the proof reads that copy
  // as its TARGET (`context`, `report`, `targetBytes` below are the copy's: the same node pairs, compared again).
  const context0 = context;
  const custody0 = sameBytes(sourceBytes, context.source.bytes) && sameBytes(targetBytes, context.target.bytes);
  let rigOk = true, rigText = '', rigCheck = null, rigCopy = null;
  const isRigid = (c) => c.rule === RIGID_RULE;
  const rig = written.audit.changes.filter(isRigid);
  if (rigids || rig.length) {
    try {
      const t0 = latin1Text(targetBytes);
      const copy = rigids ? await intakeCiiWorkspaceDocument(rigids.bytes.slice(), context.target.name || 'target.cii', { side: 'TARGET' }) : null;
      const v = copy ? validateCiiWriter2Rigid({ before: context.targetDocument, after: copy, writerResult: rigids.write }) : null;
      const shaOk = Boolean(copy) && copy.contentSha256 === rigids.sha256 && (await sha256Hex(rigids.bytes)) === rigids.sha256
        && written.audit.rigids?.copySha256 === rigids.sha256 && sameBytes(rigids.context.target.bytes, rigids.bytes);
      rigCheck = { ok: v?.status === 'PASS' && shaOk, text: (v?.status || 'not run') + (shaOk ? '' : ', copy sha not as audited') };
      rigCopy = rigCheck.ok ? copy : null;
      // One CONTROL count (none when as many are added as removed), one change per element whose rigid pointer differs between TARGET and the copy (each one 13-character
      // integer field), one per row taken out (TARGET's whole row at the pointer listed), one for the rows appended.
      const kinds = (k) => rig.filter((c) => c.field === k).length;
      const ptr = (d) => Object.values(d?.auxiliaryEvidence?.elements || {}).sort((a, b) => a.parsedElementIndex - b.parsedElementIndex).map((e) => Number(e.pointers?.rigid || 0));
      const p0 = ptr(context.targetDocument), p1 = rigCopy ? ptr(rigCopy) : [];
      const moved = p0.length === p1.length ? p0.filter((p, i) => p !== p1[i]).length : -1;
      const adds = planned.rigids?.adds || [], removes = planned.rigids?.removes || [];
      const control = adds.length === removes.length ? 0 : 1; // as many added as removed: CONTROL stays
      const field = (c) => c.byteEnd - c.byteStart === 13 && /^ *\d+$/.test(c.before) && /^ *\d+$/.test(c.after);
      const fieldsOk = rig.filter((c) => c.field === RIGID_E3_CHANGES.CONTROL || c.field === RIGID_E3_CHANGES.POINTER).every(field);
      const rigidRows = context.targetDocument?.physicalFile ? (() => {
        const lines = context.targetDocument.physicalFile.lines, at = lines.findIndex((l) => /^\s*#\$\s*RIGID\s*$/.test(l.text));
        const out = []; for (let i = at + 1; at >= 0 && i < lines.length && !/^\s*#\$/.test(lines[i].text); i += 1) out.push(lines[i]);
        return out;
      })() : [];
      const cut = rig.filter((c) => c.field === RIGID_E3_CHANGES.ROW_REMOVED).sort((a, b) => a.byteStart - b.byteStart);
      const cutOk = JSON.stringify(cut.map((c) => c.byteStart)) === JSON.stringify(removes.map((x) => Number(rigidRows[x.pointer - 1]?.byteStart)).sort((a, b) => a - b))
        && cut.every((c) => c.after === '' && c.before === t0.slice(c.byteStart, c.byteEnd) && c.byteEnd === Number(rigidRows.find((l) => Number(l.byteStart) === c.byteStart)?.byteEnd));
      const end = rigidRows.length ? Number(rigidRows[rigidRows.length - 1].byteEnd) : -1;
      const appendOk = rig.filter((c) => c.field === RIGID_E3_CHANGES.ROWS_APPENDED).every((c) => c.byteStart === end && c.byteEnd === end && c.before === '');
      const auditOk = JSON.stringify(written.audit.rigids?.added) === JSON.stringify(adds) && JSON.stringify(written.audit.rigids?.removed) === JSON.stringify(removes);
      const out = rigids ? replayChanges(t0, rig) : null;
      rigOk = Boolean(rigids) && rigCheck.ok && out !== null && out === latin1Text(rigids.bytes) && adds.length + removes.length > 0
        && kinds(RIGID_E3_CHANGES.CONTROL) === control && kinds(RIGID_E3_CHANGES.POINTER) === moved && kinds(RIGID_E3_CHANGES.ROW_REMOVED) === removes.length
        && kinds(RIGID_E3_CHANGES.ROWS_APPENDED) === (adds.length ? 1 : 0) && rig.length === control + moved + removes.length + (adds.length ? 1 : 0)
        && fieldsOk && cutOk && appendOk && auditOk
        && JSON.stringify([...nodeCorrespondence(context0.map)]) === JSON.stringify([...nodeCorrespondence(rigids.context.map)]);
      rigText = adds.length + ' rigid(s) added, ' + removes.length + ' removed by ' + rig.length + ' audited change(s)'
        + (rigOk ? '' : ', NOT as audited') + '; then ';
    } catch (error) {
      rigOk = false; rigText = 'rigids refused (' + (error.code || error.message || String(error)) + '); then ';
      rigCheck = { ok: false, text: 'refused' };
    }
    if (rigids) { ({ context, report } = rigids); targetBytes = rigids.bytes; }
  }
  // M4c: `context` and `report` are TARGET's (the first compare); with new blocks, the engine's slot changes and the record
  // fields are at the byte offsets of the copy E2 made (staged.bytes), which the byte check proves against TARGET first.
  // M4b: with blocks taken out, E2 read M4b's copy (deleted.bytes), which the byte check proves against TARGET before that.
  const e2Base = deleted ? deleted.bytes : targetBytes;
  const base = staged ? staged.bytes : e2Base;
  // (0) custody: SOURCE and TARGET are unchanged (M4d: the rigid stage's copy is the one its context read).
  check('custody', custody0 && sameBytes(targetBytes, context.target.bytes), 'SOURCE and TARGET unchanged');
  // (1) re-read with the same intake: version, element count, CONTROL counts.
  const newSha = await sha256Hex(newBytes);
  check('sha', newSha === written.sha256 && newSha === written.audit.output.sha256, 'New file sha256 ' + newSha.slice(0, 12) + '… as the audit says');
  // M4b: the engine's block-delete validator is run again first, round by round: each copy read again from its own bytes and
  // checked against the one before (TARGET first); the last copy's sha is the one the audit names, and the rounds took out the
  // blocks the plan lists, no more. (Review round 1, S1) The copy the file is built on (deleted.bytes) must be that last copy,
  // byte for byte, and what follows reads the copy read here (delCopy), never the planner's own document.
  let delCheck = null, delCopy = null;
  if (deleted) {
    try {
      let before = context.targetDocument, ok = deleted.rounds.length > 0, taken = 0;
      const statuses = [];
      for (const round of deleted.rounds) {
        const copy = await intakeCiiWorkspaceDocument(round.bytes.slice(), context.target.name || 'target.cii', { side: 'TARGET' });
        const v = validateCiiWriter2RestraintDeleteCompaction({ before, after: copy, transferPlan: round.scope, writerResult: round.write });
        ok = ok && v.status === 'PASS' && copy.contentSha256 === round.sha256
          && JSON.stringify([...(v.deletedPointers || [])]) === JSON.stringify(round.pointers);
        statuses.push(v.status); taken += round.pointers.length; before = copy;
      }
      const last = deleted.rounds[deleted.rounds.length - 1];
      const tied = before.contentSha256 === deleted.sha256 && Boolean(last) && sameBytes(deleted.bytes, last.bytes)
        && (await sha256Hex(deleted.bytes)) === deleted.sha256;
      const shaOk = tied && written.audit.deletedBlocks?.copySha256 === deleted.sha256;
      const same = taken === (planned.blockDeletes?.blocks?.length || 0);
      delCopy = tied ? before : null;
      delCheck = { ok: ok && shaOk && same, text: (statuses.join(', ') || 'no round') + (deleted.rounds.length > 1 ? ' (' + deleted.rounds.length + ' rounds)' : '')
        + (shaOk ? '' : ', copy sha not as audited') + (same ? '' : ', other blocks') };
    } catch (error) { delCheck = { ok: false, text: 'refused (' + (error.code || error.message || String(error)) + ')' }; }
  }
  const after = { map: null, report: null };
  const written_ = planned.rows.filter((r) => r.state === 'WRITE');
  let notSame = written_, newlyDifferent = [];
  // A new file the map, the intake or the report refuses fails the proof (it never throws past it).
  try {
    const newText = latin1Text(newBytes);
    const T2 = readCiiForMap({ text: newText, name: written.fileName, sha256: newSha, side: 'TARGET' });
    const reloaded = loadNodeMap({ ...context.map, target: { ...context.map.target, sha256: newSha } }, context.sourceDoc, T2,
      { createdAt: context.map.createdAt });
    after.map = reloaded.map;
    const newContext = await buildCompareContext({ map: after.map, source: { bytes: context.source.bytes, name: context.source.name,
      doc: context.sourceDoc, document: context.sourceDocument, graph: context.sourceGraph }, target: { bytes: newBytes, name: written.fileName, doc: T2 } });
    const d0 = context.targetDocument, d1 = newContext.targetDocument;
    const countsChanged = countChanges(d0, d1);
    // M4a: restraints added or removed move the two restraint counts by exactly that many, and nothing else may move.
    const added = planned.structure?.added || 0, removed = planned.structure?.removed || 0;
    const asPlanned = expectedCounts(d0, added - removed) === intakeCounts(d1);
    const structural = added || removed ? ' (restraints: ' + added + ' added, ' + removed + ' removed)' : '';
    // (review round 1, N3) Node by node: each restraint added is one more record at its node, each removed one less, and no
    // other node's restraint records change in number (the net counts alone pass one add plus one wrong clear).
    const moves = new Map(), opById = new Map(planned.plan.operations.map((o) => [o.operationId, o]));
    // M4b: a removal done by taking its block out names its node itself (its operation is of the plan made on TARGET).
    for (const [id, r] of new Map(written_.filter((x) => x.slot).map((x) => [x.operationId, x]))) {
      const node = r.blockDeleted ? r.blockDeleted.node : String(slotPlanOf(opById.get(id))?.targetNode);
      moves.set(node, (moves.get(node) || 0) + (r.slot === 'CREATE' ? 1 : -1));
    }
    const at0 = d0?.auxiliaryEvidence?.restraints?.byNode || {}, at1 = d1?.auxiliaryEvidence?.restraints?.byNode || {};
    const count = (at, k) => at[k]?.length || 0;
    const nodesWrong = [...new Set([...Object.keys(at0), ...Object.keys(at1), ...moves.keys()])]
      .filter((k) => count(at1, k) - count(at0, k) !== (moves.get(k) || 0)).sort((a, b) => Number(a) - Number(b))
      .map((k) => 'node ' + k + ' ' + count(at0, k) + ' -> ' + count(at1, k) + ' (planned ' + (count(at0, k) + (moves.get(k) || 0)) + ')');
    // M4c: each restraint added with a new block sits in that block, and the elements own exactly the planned blocks.
    const blocks = planned.newBlocks || [];
    const pointersOf = (d) => Object.values(d?.auxiliaryEvidence?.elements || {}).map((e) => Number(e.pointers?.restraint || 0));
    // (M4b: the new blocks are new against the copy E2 read, the one without the emptied blocks.)
    const e2Before = deleted ? delCopy : d0;
    const newPointers = pointersOf(d1).filter((p) => !pointersOf(e2Before).includes(p)).sort((a, b) => a - b);
    const blocksWrong = blocks.filter((b) => (at1[b.node] || []).some((rec) => Number(rec.pointer) !== b.pointer))
      .map((b) => 'node ' + b.node + ' not in block ' + b.pointer);
    if (!e2Before) blocksWrong.push('the copy without the emptied blocks is not the one the delete validator read');
    else if (JSON.stringify(newPointers) !== JSON.stringify(blocks.map((b) => b.pointer).sort((a, b) => a - b))) blocksWrong.push('new block pointers ' + (newPointers.join(', ') || 'none'));
    // M4b: the restraint blocks are TARGET's, less those taken out, plus the new ones.
    const blockCount = (d) => Number(d?.auxiliaryEvidence?.restraints?.sectionRowCount) / 24;
    const plannedBlocks = blockCount(d0) - (planned.blockDeletes?.blocks?.length || 0) + blocks.length;
    if (blockCount(d1) !== plannedBlocks) blocksWrong.push('restraint blocks ' + blockCount(d0) + ' -> ' + blockCount(d1) + ' (planned ' + plannedBlocks + ')');
    // M4b: every restraint this transfer does not write is exactly as it was (its rows, its slot), node by node and element by
    // element (an element pointer moved to the wrong block shows here); only its block number may move.
    const touched = new Set(written_.filter((r) => r.row.family === 'Restraints').map((r) => nodeOfRow(r.row)));
    const recordsText = (list) => JSON.stringify((list || []).map((rec) => [Number(rec.slot), rec.node, rec.rawRows]).sort((a, b) => a[0] - b[0]));
    for (const k of Object.keys(at0)) if (!touched.has(k) && recordsText(at0[k]) !== recordsText(at1[k])) blocksWrong.push('node ' + k + ' restraint changed');
    const elements0 = Object.values(d0?.auxiliaryEvidence?.elements || {}), elements1 = Object.values(d1?.auxiliaryEvidence?.elements || {});
    elements0.forEach((e, i) => {
      const e1 = elements1[i], nodes = [...(e.restraintRecords || []), ...(e1?.restraintRecords || [])].map((rec) => String(rec.node));
      if (!nodes.some((n) => touched.has(n)) && recordsText(e.restraintRecords) !== recordsText(e1?.restraintRecords)) blocksWrong.push('element ' + e.from + '-' + e.to + ' restraints changed');
    });
    // M4b (review round 1, S1): the element that owned a block taken out points at no block now (or at its own new block).
    for (const b of planned.blockDeletes?.blocks || []) {
      const owners = elements1.filter((e) => e.from + '-' + e.to === b.element), mine = blocks.filter((x) => x.element === b.element).map((x) => x.pointer);
      if (!owners.length) blocksWrong.push('element ' + b.element + ' not found');
      for (const e of owners) {
        const p = Number(e.pointers?.restraint || 0);
        if (p !== 0 && !mine.includes(p)) blocksWrong.push('element ' + b.element + ' points at block ' + p + ' (its block was taken out)');
      }
    }
    nodesWrong.push(...blocksWrong);
    // M4d: element by element against TARGET itself, each rigid is as planned: an element added holds SOURCE's weight and
    // type, one removed is not rigid, and every other keeps TARGET's own row values (a renumbering that points a neighbour at
    // the wrong row shows here), less the weight of a rigid whose weight row is written (M3a: SOURCE's, proved by the
    // re-compare).
    if (planned.rigids || rigids) {
      const els0 = Object.values(context0.targetDocument?.auxiliaryEvidence?.elements || {}).sort((a, b) => a.parsedElementIndex - b.parsedElementIndex);
      const els1 = Object.values(d1?.auxiliaryEvidence?.elements || {}).sort((a, b) => a.parsedElementIndex - b.parsedElementIndex);
      const addOf = new Map((planned.rigids?.adds || []).map((a) => [a.element, a])), removeOf = new Set((planned.rigids?.removes || []).map((x) => x.element));
      const same = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(1e-12, Math.abs(b) * 1e-12);
      const weightWritten = new Set(planned.rows.filter((r) => r.state === 'WRITE' && r.row?.family === 'Rigids' && r.row.property === 'Rigid weight')
        .map((r) => String(r.row.targetKey).replace(/ rigid$/, '').replace('->', '-')));
      const kept = (name, v) => (v && weightWritten.has(name) ? v.slice(1) : v);
      // An added rigid's row is SOURCE's own, read from SOURCE here (review round 1, N1 and N7): exactly two values, the
      // weight and the type of the paired SOURCE element (one element of that name in SOURCE).
      const sEls = Object.values(context0.sourceDocument?.auxiliaryEvidence?.elements || {});
      const sourceOf = new Map(planned.rows.filter((r) => r.state === 'WRITE' && r.rigidAdded)
        .map((r) => [r.rigidAdded.element, String(r.row?.sourceKey).replace(/ rigid$/, '').replace('->', '-')]));
      const sourceRow = (name) => {
        const s = sEls.filter((x) => x.from + '-' + x.to === sourceOf.get(name));
        return s.length === 1 ? s[0].rigidRecord?.rawFields || null : null;
      };
      if (els0.length !== els1.length) nodesWrong.push('element count changed');
      els0.forEach((e, i) => {
        const name = e.from + '-' + e.to, e1 = els1[i], v0 = e.rigidRecord?.rawFields || null, v1 = e1?.rigidRecord?.rawFields || null;
        const rigid1 = Number(e1?.pointers?.rigid || 0) > 0;
        if (!e1 || e1.from + '-' + e1.to !== name) { nodesWrong.push('element ' + name + ' not read again'); return; }
        if (addOf.has(name)) {
          const w = sourceRow(name);
          if (!rigid1 || !v1 || v1.length !== 2 || !same(Number(v1[0]), addOf.get(name).weight) || !same(Number(v1[1]), addOf.get(name).type)) nodesWrong.push('element ' + name + ' rigid not added as planned');
          else if (!w || w.length !== 2 || !same(Number(v1[0]), Number(w[0])) || !same(Number(v1[1]), Number(w[1]))) nodesWrong.push('element ' + name + ' rigid is not SOURCE\'s row');
        } else if (removeOf.has(name)) {
          if (rigid1) nodesWrong.push('element ' + name + ' still rigid');
        } else if (rigid1 !== Number(e.pointers?.rigid || 0) > 0 || JSON.stringify(kept(name, v1)) !== JSON.stringify(kept(name, v0))) nodesWrong.push('element ' + name + ' rigid changed');
      });
    }
    check('reread', T2.version === context.targetDoc.version && asPlanned && nodesWrong.length === 0,
      'Re-read: v' + T2.version + (T2.version === context.targetDoc.version ? '' : ' (TARGET was v' + context.targetDoc.version + ')')
      + ' · ' + d1.summary.elementCount + ' elements · '
      + (!asPlanned ? 'record counts CHANGED' + structural + ': ' + (countsChanged.join(', ') || 'none moved')
        : countsChanged.length ? 'record counts as planned' + structural + ': ' + countsChanged.join(', ')
          : 'record counts as before' + structural)
      + (nodesWrong.length ? '; restraints not at the planned nodes: ' + nodesWrong.join(', ') : ''));
    // (2) the same node pairs, then the re-compare: every written row "same", nothing newly different.
    const pairsBefore = JSON.stringify([...nodeCorrespondence(context.map)]), pairsAfter = JSON.stringify([...nodeCorrespondence(after.map)]);
    check('pairs', pairsBefore === pairsAfter && reloaded.changed.length === 0, 'The map gives the same node pairs on the new TARGET');
    // M4e (note §5.6): every split element is split as before on the new TARGET: the same pieces (numbers, FROM and TO) in the
    // same order. Each written piece row is then proved "same" by the re-compare, and every byte outside the written spans by (3).
    const splitsOf = (m) => m.elements.filter((e) => e.status === 'split').map((e) => [e.sourceElement, e.targetPath, e.targetElements]);
    const splitBefore = splitsOf(context.map);
    if (splitBefore.length) {
      const asBefore = JSON.stringify(splitBefore) === JSON.stringify(splitsOf(after.map));
      check('split', asBefore, 'Split elements: ' + splitBefore.length + ', '
        + (asBefore ? 'the same pieces as before' : 'SPLIT_PIECE_NOT_AS_PLANNED (the pieces are not as before)'));
    }
    after.report = await buildCompareReport({ map: after.map, source: newContext.source, target: newContext.target },
      { context: newContext, createdAt: report.createdAt });
    const keysAfter = transferRowKeys(after.report);
    const stillDifferent = new Set(after.report.rows.map((r, i) => (r.outcome === OUTCOME.SAME ? null : keysAfter[i])).filter(Boolean));
    notSame = written_.filter((r) => stillDifferent.has(r.key));
    const differentBefore = new Set(planned.rows.filter((r) => r.state !== 'SAME').map((r) => r.key));
    newlyDifferent = [...stillDifferent].filter((k) => !differentBefore.has(k));
    const families = [...new Set(written_.map((r) => r.row.family))];
    // A written family must still be compared as much as before: its rows must not vanish by going uncompared (N3). A
    // restraint removed (M4a) takes its own compared rows with it, and no more; a restraint added brings its one CNode row
    // (compared once its record is paired, §6.1), so the family is compared one row more per add (review round 1, N2).
    const removedRows = written_.filter((r) => r.slot === 'DELETE').length;
    const addedOps = new Set(written_.filter((r) => r.slot === 'CREATE').map((r) => r.operationId)).size;
    const lessCompared = families.filter((f) => (after.report.counts?.[f]?.compared ?? -1)
      < (report.counts?.[f]?.compared ?? 0) - (f === 'Restraints' ? removedRows - addedOps : 0)
      || (after.report.counts?.[f]?.notCompared || '') !== (report.counts?.[f]?.notCompared || ''));
    check('recompare', notSame.length === 0 && newlyDifferent.length === 0 && lessCompared.length === 0,
      'Re-compare: ' + (families.map((f) => f + ' ' + written_.filter((r) => r.row.family === f && stillDifferent.has(r.key)).length).join(' · ') || 'nothing written')
      + ' differences in the written rows' + (newlyDifferent.length ? '; ' + newlyDifferent.length + ' row(s) newly different' : '')
      + (lessCompared.length ? '; less compared than before: ' + lessCompared.join(', ') : ''));
  } catch (error) {
    check('reread', false, 'The new TARGET was refused when read again: ' + (error.code || error.message || String(error)));
  }
  // (3) bytes: every changed byte inside a span the writer reported. M4c: first, E2's audited changes applied to TARGET give
  // exactly the copy (the only length change; each change one of E2's three kinds, its `before` TARGET's own bytes); the
  // engine's slot changes and record fields are then checked against the copy.
  // M4b, before that: the block delete's audited changes (every round) applied to TARGET give exactly its last copy (one
  // CONTROL count, one change per element whose restraint pointer differs between TARGET and that copy, one per block taken
  // out: no more, no fewer), and the copy's sha is the one the audit names. (Review round 1, S1 and its note) That copy is
  // the last one the validator read again, and each block taken out is cut where TARGET's block of the number listed starts.
  // (Review round 2, N2) CONTROL and each element pointer is one 13-character integer field (two moves audited as one change,
  // or a part of a block audited as a pointer, are not), and each block listed is owned in TARGET by the element listed, which
  // its rows and the audit name too.
  const isBlockDelete = (c) => c.rule === BLOCK_DELETE_RULE;
  const del = written.audit.changes.filter(isBlockDelete);
  let delOk = true, delText = '';
  if (deleted || del.length) {
    const t0 = latin1Text(targetBytes);
    const out = deleted ? replayChanges(t0, del) : null;
    const kinds = (k) => del.filter((c) => c.field === k).length, listed = planned.blockDeletes?.blocks || [], n = listed.length;
    const restraintPointers = (d) => Object.values(d?.auxiliaryEvidence?.elements || {}).map((e) => Number(e.pointers?.restraint || 0));
    const p0 = restraintPointers(context.targetDocument), p1 = delCopy ? restraintPointers(delCopy) : [];
    const pointers = deleted && p0.length === p1.length ? p0.filter((p, i) => p !== p1[i]).length : -1;
    const starts = restraintBlockStarts(t0, Number(context.targetDocument?.auxiliaryEvidence?.restraints?.sectionRowCount) / 24);
    const cutAt = JSON.stringify(del.filter((c) => c.field === BLOCK_DELETE_FIELDS[2]).map((c) => c.byteStart).sort((a, b) => a - b));
    const listedAt = starts ? JSON.stringify(listed.map((b) => starts[b.pointer - 1]).sort((a, b) => a - b)) : null;
    const rowsListed = written_.filter((r) => r.blockDeleted).every((r) => listed.some((b) => b.pointer === r.blockDeleted.pointer
      && b.nodes.includes(r.blockDeleted.node) && b.element === r.blockDeleted.element));
    const field = (c) => c.byteEnd - c.byteStart === 13 && /^ *\d+$/.test(c.before) && /^ *\d+$/.test(c.after);
    const fieldsOk = del.filter((c) => c.field !== BLOCK_DELETE_FIELDS[2]).every(field);
    const ownerOf0 = new Map(Object.values(context.targetDocument?.auxiliaryEvidence?.elements || {})
      .filter((e) => Number(e.pointers?.restraint || 0) > 0).map((e) => [Number(e.pointers.restraint), e.from + '-' + e.to]));
    const ownersOk = listed.every((b) => ownerOf0.get(b.pointer) === b.element);
    const auditOk = JSON.stringify(written.audit.deletedBlocks?.blocks) === JSON.stringify(listed);
    delOk = Boolean(deleted) && Boolean(delCopy) && out !== null && out === latin1Text(deleted.bytes) && n > 0 && kinds(BLOCK_DELETE_FIELDS[0]) === 1
      && kinds(BLOCK_DELETE_FIELDS[1]) === pointers && kinds(BLOCK_DELETE_FIELDS[2]) === n && del.length === n + pointers + 1
      && written.audit.deletedBlocks?.copySha256 === deleted.sha256 && cutAt === listedAt && rowsListed
      && fieldsOk && ownersOk && auditOk;
    delText = n + ' restraint block(s) taken out: ' + (targetBytes.length - e2Base.length) + ' bytes removed by ' + del.length
      + ' audited change(s)' + (delOk ? '' : ', NOT as audited') + '; then ';
  }
  const isNewBlock = (c) => c.rule === NEW_BLOCK_RULE;
  const e2 = written.audit.changes.filter(isNewBlock).sort((a, b) => a.byteStart - b.byteStart || a.byteEnd - b.byteEnd);
  let e2ok = true, e2text = '';
  if (staged || e2.length) {
    const t = latin1Text(e2Base); let out = '', cursor = 0;
    for (const c of e2) {
      if (c.byteStart < cursor || t.slice(c.byteStart, c.byteEnd) !== c.before) e2ok = false;
      out += t.slice(cursor, c.byteStart) + c.after; cursor = c.byteEnd;
    }
    out += t.slice(cursor);
    e2ok = e2ok && Boolean(staged) && e2.length > 0 && out === latin1Text(staged.bytes);
    // (review round 1, N2) one CONTROL count, one pointer per new block, one block insertion: no more, no fewer.
    const kinds = (k) => e2.filter((c) => c.field === k).length, n = planned.newBlocks?.length || 0;
    e2ok = e2ok && n > 0 && kinds(NEW_BLOCK_FIELDS[0]) === 1 && kinds(NEW_BLOCK_FIELDS[1]) === n && kinds(NEW_BLOCK_FIELDS[2]) === 1
      && e2.length === n + 2;
    e2text = (planned.newBlocks?.length || 0) + ' new restraint block(s): ' + (base.length - e2Base.length) + ' bytes added by '
      + e2.length + ' audited change(s)' + (e2ok ? '' : ', NOT as audited') + '; then ';
  }
  const spans = written.audit.changes.filter((c) => !isNewBlock(c) && !isBlockDelete(c) && !isRigid(c) && Number.isFinite(c.byteStart) && Number.isFinite(c.byteEnd));
  let changed = 0, outside = 0;
  const lengthSame = newBytes.length === base.length;
  for (let i = 0; i < Math.max(newBytes.length, base.length); i += 1) {
    if (newBytes[i] === base[i]) continue;
    changed += 1;
    if (!spans.some((s) => i >= s.byteStart && i < s.byteEnd)) outside += 1;
  }
  check('bytes', rigOk && delOk && e2ok && lengthSame && outside === 0 && spans.length + e2.length + del.length + rig.length === written.audit.changes.length,
    rigText + delText + e2text + changed + ' byte(s) changed, ' + outside + ' outside the ' + spans.length + ' audited span(s)' + (lengthSame ? '' : '; length changed'));
  // (4) the writer's round-trip validators.
  // (3b) every audited change belongs to a ticked row and to an operation the plan applied (review round 1, N2).
  // (M4b: a block taken out belongs to the removals carried in, whose operations are of the plan made on TARGET.)
  const applied = new Set([...planned.operations, ...(planned.blockDeletes?.operations || []), ...(planned.rigids?.operations || [])]), writeKeys = new Set(written_.map((r) => r.key));
  // M3b: a record change has no engine operation; it must be the planned change of its one ticked row, at the same bytes,
  // with the planned text: TARGET held `before` there and the new file holds `after` (review round 1, N1).
  const recordOf = new Map(planned.rows.filter((r) => r.state === 'WRITE' && r.record).map((r) => [r.key, r.record]));
  const recordChangesOf = new Map();
  for (const c of written.audit.changes) if (c.rule === RECORD_RULE) recordChangesOf.set(c.rows?.[0], (recordChangesOf.get(c.rows?.[0]) || 0) + 1);
  const orphans = written.audit.changes.filter((c) => {
    if (c.rule !== RECORD_RULE) return !c.rows?.length || !c.rows.every((k) => writeKeys.has(k)) || !c.operations?.length || !c.operations.every((id) => applied.has(id));
    const plan = recordOf.get(c.rows?.[0]);
    return c.rows?.length !== 1 || !writeKeys.has(c.rows[0]) || c.operations?.length || !plan
      || plan.byteStart !== c.byteStart || plan.byteEnd !== c.byteEnd || plan.before !== c.before || plan.after !== c.after
      || bytesText(base, c.byteStart, c.byteEnd) !== c.before || bytesText(newBytes, c.byteStart, c.byteEnd) !== c.after;
  });
  // Each planned record row has exactly one change in the audit (none missing, none listed twice).
  const recordCountWrong = [...recordOf.keys()].filter((k) => recordChangesOf.get(k) !== 1).length;
  check('owners', orphans.length === 0 && recordCountWrong === 0, 'Every changed field belongs to a ticked row'
    + (orphans.length ? ': ' + orphans.length + ' change(s) do not' : '')
    + (recordCountWrong ? '; ' + recordCountWrong + ' record row(s) without exactly one audited change' : ''));
  // The engine's round-trip validators cover the engine's fields; with record fields only, the engine wrote nothing (M3b).
  // M4c (review round 1, N2): E2's validator is run again here, on the copy's own bytes against TARGET, and the copy's sha is
  // the one E2 and the audit name.
  const delWords = (deleted ? '; block-delete validator (run again on the copy): ' + delCheck.text : '')
    + (rigids ? '; rigid validator (run again on the copy): ' + rigCheck.text : '');
  let e2check = null;
  if (staged) {
    try {
      const copy = await intakeCiiWorkspaceDocument(staged.bytes, context.target.name || 'target.cii', { side: 'TARGET' });
      const v = validateCiiWriter2RestraintBlockAppend({ before: deleted ? delCopy : context.targetDocument, after: copy, writerResult: staged.append });
      const shaOk = copy.contentSha256 === staged.append.sha256 && written.audit.newBlocks?.copySha256 === staged.append.sha256;
      e2check = { ok: v.status === 'PASS' && shaOk && v.blocks === (planned.newBlocks?.length || 0), text: v.status + (shaOk ? '' : ', copy sha not as audited') };
    } catch (error) { e2check = { ok: false, text: 'refused (' + (error.code || error.message || String(error)) + ')' }; }
  }
  if (planned.operations.length) {
    check('validators', written.applied?.validation?.status === 'PASS' && (!staged || e2check.ok) && (!deleted || delCheck.ok) && (!rigids || rigCheck.ok),
      'Round-trip validators: ' + (written.applied?.validation?.status || 'not run')
      + (staged ? '; new-block validator (run again on the copy): ' + e2check.text : '') + delWords);
  }
  else check('validators', !written.applied && (!deleted || delCheck.ok) && (!rigids || rigCheck.ok), (written.applied
    ? 'Round-trip validators: the engine wrote although no engine field was planned'
    : 'Round-trip validators: not used (no engine field written; record fields are proved by the re-read and re-compare)') + delWords);
  return { ok: checks.every((c) => c.ok) && checks.some((c) => c.id === 'recompare'), checks, after: after.report, afterMap: after.map,
    notSame: notSame.map((r) => r.key), newlyDifferent };
}

/**
 * The rows a transfer result carries (plan rows without engine objects, SAME rows left out). When the plan cannot be
 * written, a row the plan would have written says so, with the blocker (review round 1, N7).
 */
export function transferResultRows(planned) {
  // `slot` (M4a: 'CREATE' or 'DELETE') lets the screen word a refused removal as a removal (review round 1, N1).
  // `newBlock` (M4c: { pointer, element, end }) lets the screen say the restraint goes into a new block.
  // `blockDeleted` (M4b: { pointer, node, slot, element }) says the removal took its block out; `blockKept` (a code) why a
  // removal that empties its block only clears its slot.
  // `rigid` (M4d: 'ADD' or 'REMOVE') and `rigidAdded` / `rigidRemoved` ({ element, pointer, weight, type }) say what E3 did.
  const rows = planned.rows.filter((r) => r.state !== 'SAME').map(({ key, row, state, reason, operationId, slot, newBlock, blockDeleted, blockKept,
    rigid, rigidAdded, rigidRemoved }) => ({ key, family: row.family,
    property: row.property, sourceKey: row.sourceKey, targetKey: row.targetKey, sourceValue: row.sourceValue, targetValue: row.targetValue,
    outcome: row.outcome, mapStatus: row.mapStatus, state, reason, operationId, ...(slot ? { slot } : {}), ...(newBlock ? { newBlock } : {}),
    ...(blockDeleted ? { blockDeleted } : {}), ...(blockKept ? { blockKept } : {}), ...(rigid ? { rigid } : {}),
    ...(rigidAdded ? { rigidAdded } : {}), ...(rigidRemoved ? { rigidRemoved } : {}) }));
  if (!planned.writable) {
    for (const r of rows) if (r.state === 'WRITE') Object.assign(r, { state: 'NOT_TRANSFERRED', reason: planned.blockers.join(', ') || 'NOT_WRITTEN' });
  }
  return rows;
}

/**
 * The whole transfer in one call (the Worker's job): context, report, plan, write, proof.
 * input: { map, source: { bytes, name }, target: { bytes, name } }, picks (as planTransfer), options { createdAt, progress }.
 * output: { schema, rows (plan rows without engine objects), fileName, bytes, audit, proof }.
 */
export async function runTransfer(input, picks, options = {}) {
  const progress = typeof options.progress === 'function' ? options.progress : () => {};
  const sourceBytes = input.source.bytes.slice(), targetBytes = input.target.bytes.slice();
  const context = await buildCompareContext(input, progress);
  const report = await buildCompareReport(input, { context, createdAt: options.createdAt });
  progress('planning the transfer');
  // M4d: the rigids are added and removed first, into a copy of TARGET (planRigids). M4b: the blocks the removals empty are
  // taken out next, into a copy of that (planBlockDeletes). M4c: with new restraint blocks, the plan is made on E2's copy of
  // that (planNewBlocks). The proof still starts from TARGET.
  const rig = await planRigids(context, report, picks, progress);
  const blockDeletes = await planBlockDeletes(rig.context, rig.report, picks, progress, rig.planned);
  const { context: writeContext, planned: planned0, staged } = await planNewBlocks(blockDeletes.context, blockDeletes.report, picks,
    progress, blockDeletes.planned);
  const planned = carryRigids(carryBlockDeletes(planned0, blockDeletes), rig), deleted = blockDeletes.deleted, rigids = rig.rigids;
  const rows = transferResultRows(planned);
  if (!planned.writable) return { schema: TRANSFER_RESULT_SCHEMA, rows, written: false, blockers: planned.blockers };
  progress('writing the new TARGET');
  const written = await writeTransfer(writeContext, planned,
    staged ? staged.bytes : deleted ? deleted.bytes : rigids ? rigids.bytes : input.target.bytes,
    { source: input.source.name, target: input.target.name }, staged, deleted, rigids);
  progress('proving the new TARGET');
  const proof = await proveTransfer({ context, report, planned, written, sourceBytes, targetBytes, staged, deleted, rigids });
  return { schema: TRANSFER_RESULT_SCHEMA, rows, written: true, fileName: written.fileName, bytes: written.bytes, sha256: written.sha256,
    audit: written.audit, proof: { ok: proof.ok, checks: proof.checks, notSame: proof.notSame, newlyDifferent: proof.newlyDifferent },
    // The map of SOURCE and the NEW TARGET (the one the proof loaded), so the map screen accepts it with the new file (N10).
    newMapJson: proof.afterMap ? nodeMapJsonText(proof.afterMap) : null };
}
