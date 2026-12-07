/* CIIFR Compare & Transfer, steps M3a, M3b and M4a (concept note CIIFR-PROPERTY-MAP-CN-01 Rev 3.0, §7): writes the picked
 * SOURCE values into the EXISTING fields of a new TARGET copy, then proves the result (§7.4). Engine fields go through the CII
 * Workspace's own writer chain (M3a); the number fields of records TARGET already has are patched by record-writer.js (M3b);
 * a restraint TARGET lacks is added into a free slot of the node's existing restraint block, and (only when the user chooses
 * to remove) a restraint only TARGET has is cleared, by the same chain's Writer 1B (M4a, rule
 * CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT: the file keeps its length; no block is added or removed).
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
  STRUCTURAL_M4: 'STRUCTURAL_M4',                           // presence rows and structural operations (new/removed records)
  HELD_PAIRING: 'HELD_PAIRING',                             // the report held the row (§6.1, §6.2.3)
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
/** The engine's plan of a restraint slot operation (pointer, slot, targetNode, beforeSlot, mode). */
export const slotPlanOf = (op) => op?.proposed ?? op?.sourceEvidence?.value ?? null;
/** Why an engine operation is not applied, or null when it is: the engine's own refusal first (its codes say why); then
 * M3a writes an existing field only, a COPY under an existing-field authority. `slot` (M4a: 'CREATE' or 'DELETE', given only
 * for the rows of a restraint added or removed) accepts exactly that slot operation instead. Any other ready operation is M4. */
export function operationVerdict(op, slot = null) {
  if (op.status !== 'PREVIEW_READY') return (op.blockers || []).join(', ') || String(op.status);
  if (slot) {
    const plan = slotPlanOf(op);
    if (op.action !== slot || op.property !== SLOT_PROPERTY || op.policyAuthority !== RESTRAINT_SLOT_RULE
      || plan?.mode !== SLOT_MODE[slot]) return NOT_TRANSFERRED.STRUCTURAL_M4;
    // (review round 1, S2) The engine clears the slot number of TARGET's record in the block of the node's own element. When
    // TARGET keeps that record in another element's block, that slot may hold another node's restraint: a removal is
    // applied only when the slot it clears holds the node being removed.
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
 *                allowNodeNameOverwrite: bool, sifEngineeringContext: object | null (the user's same-code attestation) }.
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

  // First pass: the rows that may be written (the engine needs their owners as the review input, G4).
  const rows = report.rows.map((row, i) => {
    const key = keys[i];
    const listed = (reason) => ({ key, row, state: 'NOT_TRANSFERRED', reason, operationId: null });
    if (row.outcome === OUTCOME.SAME) return { key, row, state: 'SAME', reason: null, operationId: null };
    if (row.family === 'Not compared') return listed(NOT_TRANSFERRED.NOT_MAPPED);
    if (!families.has(row.family) && TRANSFER_FAMILIES.includes(row.family)) return { key, row, state: 'NOT_PICKED', reason: null, operationId: null };
    if (row.family === 'Geometry') return listed(NOT_TRANSFERRED.GEOMETRY_NEVER_WRITTEN);
    if (!TRANSFER_FAMILIES.includes(row.family)) return listed(NOT_TRANSFERRED.NO_WRITER_FAMILY);
    if (row.outcome === OUTCOME.HELD) return listed(NOT_TRANSFERRED.HELD_PAIRING);
    if (row.outcome === OUTCOME.NOT_MAPPED) return listed(NOT_TRANSFERRED.NOT_MAPPED);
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
export async function writeTransfer(context, planned, targetBytes, names = {}) {
  if (!planned?.writable) refuse('CIIFR_TRANSFER_NOTHING_TO_WRITE');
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
  const audit = {
    schema: TRANSFER_AUDIT_SCHEMA,
    source: { name: names.source || context.map.source.name, sha256: context.map.source.sha256 },
    target: { name: names.target || context.map.target.name, sha256: context.map.target.sha256 },
    output: { name: transferFileName(names.source || context.map.source.name, names.target || context.map.target.name), sha256 },
    map: { createdAt: context.map.createdAt, settings: context.map.settings }, choices: planned.choices || null,
    writer: applied?.writer ?? null, validation: applied?.validation?.status ?? null,
    recordWriter: recordRows.length ? RECORD_RULE : null,
    changes: [...(applied?.mutations || []).map((m) => ({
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
export async function proveTransfer({ context, report, planned, written, sourceBytes, targetBytes }) {
  const checks = [];
  const check = (id, ok, text) => { checks.push({ id, ok: Boolean(ok), text }); return ok; };
  const newBytes = written.bytes;
  // (0) custody: SOURCE and TARGET are unchanged.
  check('custody', sameBytes(sourceBytes, context.source.bytes) && sameBytes(targetBytes, context.target.bytes),
    'SOURCE and TARGET unchanged');
  // (1) re-read with the same intake: version, element count, CONTROL counts.
  const newSha = await sha256Hex(newBytes);
  check('sha', newSha === written.sha256 && newSha === written.audit.output.sha256, 'New file sha256 ' + newSha.slice(0, 12) + '… as the audit says');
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
    for (const [id, slot] of new Map(written_.filter((r) => r.slot).map((r) => [r.operationId, r.slot]))) {
      const node = String(slotPlanOf(opById.get(id))?.targetNode);
      moves.set(node, (moves.get(node) || 0) + (slot === 'CREATE' ? 1 : -1));
    }
    const at0 = d0?.auxiliaryEvidence?.restraints?.byNode || {}, at1 = d1?.auxiliaryEvidence?.restraints?.byNode || {};
    const count = (at, k) => at[k]?.length || 0;
    const nodesWrong = [...new Set([...Object.keys(at0), ...Object.keys(at1), ...moves.keys()])]
      .filter((k) => count(at1, k) - count(at0, k) !== (moves.get(k) || 0)).sort((a, b) => Number(a) - Number(b))
      .map((k) => 'node ' + k + ' ' + count(at0, k) + ' -> ' + count(at1, k) + ' (planned ' + (count(at0, k) + (moves.get(k) || 0)) + ')');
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
  // (3) bytes: every changed byte inside a span the writer reported.
  const spans = written.audit.changes.filter((c) => Number.isFinite(c.byteStart) && Number.isFinite(c.byteEnd));
  let changed = 0, outside = 0;
  const lengthSame = newBytes.length === targetBytes.length;
  for (let i = 0; i < Math.max(newBytes.length, targetBytes.length); i += 1) {
    if (newBytes[i] === targetBytes[i]) continue;
    changed += 1;
    if (!spans.some((s) => i >= s.byteStart && i < s.byteEnd)) outside += 1;
  }
  check('bytes', lengthSame && outside === 0 && spans.length === written.audit.changes.length,
    changed + ' byte(s) changed, ' + outside + ' outside the ' + spans.length + ' audited span(s)' + (lengthSame ? '' : '; length changed'));
  // (4) the writer's round-trip validators.
  // (3b) every audited change belongs to a ticked row and to an operation the plan applied (review round 1, N2).
  const applied = new Set(planned.operations), writeKeys = new Set(written_.map((r) => r.key));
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
      || bytesText(targetBytes, c.byteStart, c.byteEnd) !== c.before || bytesText(newBytes, c.byteStart, c.byteEnd) !== c.after;
  });
  // Each planned record row has exactly one change in the audit (none missing, none listed twice).
  const recordCountWrong = [...recordOf.keys()].filter((k) => recordChangesOf.get(k) !== 1).length;
  check('owners', orphans.length === 0 && recordCountWrong === 0, 'Every changed field belongs to a ticked row'
    + (orphans.length ? ': ' + orphans.length + ' change(s) do not' : '')
    + (recordCountWrong ? '; ' + recordCountWrong + ' record row(s) without exactly one audited change' : ''));
  // The engine's round-trip validators cover the engine's fields; with record fields only, the engine wrote nothing (M3b).
  if (planned.operations.length) check('validators', written.applied?.validation?.status === 'PASS', 'Round-trip validators: ' + (written.applied?.validation?.status || 'not run'));
  else check('validators', !written.applied, written.applied
    ? 'Round-trip validators: the engine wrote although no engine field was planned'
    : 'Round-trip validators: not used (no engine field written; record fields are proved by the re-read and re-compare)');
  return { ok: checks.every((c) => c.ok) && checks.some((c) => c.id === 'recompare'), checks, after: after.report, afterMap: after.map,
    notSame: notSame.map((r) => r.key), newlyDifferent };
}

/**
 * The rows a transfer result carries (plan rows without engine objects, SAME rows left out). When the plan cannot be
 * written, a row the plan would have written says so, with the blocker (review round 1, N7).
 */
export function transferResultRows(planned) {
  // `slot` (M4a: 'CREATE' or 'DELETE') lets the screen word a refused removal as a removal (review round 1, N1).
  const rows = planned.rows.filter((r) => r.state !== 'SAME').map(({ key, row, state, reason, operationId, slot }) => ({ key, family: row.family,
    property: row.property, sourceKey: row.sourceKey, targetKey: row.targetKey, sourceValue: row.sourceValue, targetValue: row.targetValue,
    outcome: row.outcome, mapStatus: row.mapStatus, state, reason, operationId, ...(slot ? { slot } : {}) }));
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
  const planned = planTransfer(context, report, picks);
  const rows = transferResultRows(planned);
  if (!planned.writable) return { schema: TRANSFER_RESULT_SCHEMA, rows, written: false, blockers: planned.blockers };
  progress('writing the new TARGET');
  const written = await writeTransfer(context, planned, input.target.bytes, { source: input.source.name, target: input.target.name });
  progress('proving the new TARGET');
  const proof = await proveTransfer({ context, report, planned, written, sourceBytes, targetBytes });
  return { schema: TRANSFER_RESULT_SCHEMA, rows, written: true, fileName: written.fileName, bytes: written.bytes, sha256: written.sha256,
    audit: written.audit, proof: { ok: proof.ok, checks: proof.checks, notSame: proof.notSame, newlyDifferent: proof.newlyDifferent },
    // The map of SOURCE and the NEW TARGET (the one the proof loaded), so the map screen accepts it with the new file (N10).
    newMapJson: proof.afterMap ? nodeMapJsonText(proof.afterMap) : null };
}
