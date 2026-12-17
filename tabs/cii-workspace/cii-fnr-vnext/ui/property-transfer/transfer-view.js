/* CIIFR Compare & Transfer, U2 (concept note §10.5): the transfer screen. It writes a NEW TARGET copy only; SOURCE and
 * TARGET are never changed. The user picks families, may untick rows, and presses Write; the transfer (transfer.js: plan,
 * write through the CII Workspace writers, automatic proof §7.4) runs in a module Worker, or on the page if the browser
 * cannot start one or the Worker stops answering. The proof lines, the downloads and the "Not transferred" list follow. */
import { rootModuleUrl } from './map-view.js';
import { WORKER_SILENCE_MS } from './report-view.js';

const HERE = 'tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/';
const SIF_AUTHORITY = 'ENGINEER_ATTESTED_SAME_ACTIVE_PIPING_CODE';
// Every tickable row is shown (review round 1, S2: a row the user cannot see must never be written). The list of rows not
// transferred shows the first LIST_LIMIT; the CSV has them all.
const LIST_LIMIT = 500;
// M4b (review round 1, N6): the engine's Writer 2 delete refusing because TARGET is not read exactly enough to take a block out
// (review round 2, N3: with the code, which says which check refused).
const TARGET_NOT_EXACT = (code) => 'TARGET could not be read exactly enough to take a block out (' + code + '), so it stays, empty';
// Plain words for the reasons transfer.js gives (§7.5); an engine code is shown as it is, except the engine's other Writer 2
// delete refusals (WRITER_2_RESTRAINT_...), which keep their code in a sentence (review round 1, N6).
export const REASON_TEXT = Object.freeze({
  UNTICKED: 'unticked', RESTRAINT_GROUP_UNTICKED: 'another row of this restraint was unticked (a restraint is written whole)',
  NO_WRITER_FAMILY: 'this family is compared, not written, in this step', GEOMETRY_NEVER_WRITTEN: 'geometry is never written',
  ONLY_IN_TARGET_M4: 'removing what is only in TARGET comes in a later step (restraints and rigids: tick "remove restraints '
    + 'and rigids only TARGET has")',
  STRUCTURAL_M4: 'adds or removes a record (a later M4 step)',
  // M4a: restraints added into, or removed from, TARGET's existing restraint blocks (the engine's codes, in words)
  REMOVAL_NOT_CHOSEN: 'only TARGET has this restraint: tick "remove restraints and rigids only TARGET has" to remove it',
  RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED: 'the engine did not qualify adding or removing this restraint',
  RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED: 'TARGET has no single restraint block at this node to hold it',
  RESTRAINT_TARGET_FREE_SLOT_REQUIRED: 'the restraint block at this node in TARGET has no free slot',
  RESTRAINT_SLOT_CREATE_SOURCE_RECORD_AMBIGUOUS: 'which SOURCE restraint is the new one is not clear',
  RESTRAINT_SLOT_CREATE_SOURCE_RECORD_NOT_QUALIFIED: 'the SOURCE restraint cannot be copied (it has a TAG or GUID, or the '
    + 'others do not pair)',
  RESTRAINT_SLOT_CLEAR_TARGET_RECORD_AMBIGUOUS: 'which TARGET restraint to remove is not clear',
  RESTRAINT_SLOT_CLEAR_TARGET_RECORD_NOT_QUALIFIED: 'the TARGET restraint cannot be removed (it has a TAG or GUID, or the '
    + 'others do not pair)',
  RESTRAINT_SLOT_CLEAR_METADATA_OR_CUSTODY_INVALID: 'the TARGET restraint has a TAG or GUID, or is not in this node\'s own '
    + 'restraint block, so it is not removed',
  // M4a review round 1 (S1, S2)
  RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER: 'another restraint added in this transfer takes the same free slot of this '
    + 'block: write, compare the new file again, then add this one',
  RESTRAINT_RECORD_NOT_IN_NODE_BLOCK: 'TARGET keeps this restraint in another element\'s block, so it is not removed',
  RESTRAINT_EMPTY_SLOT_NUMERIC_TEMPLATE_REQUIRED: 'no empty restraint slot to copy the empty values from',
  RESTRAINT_CONNECTING_NODE_CORRESPONDENCE_REQUIRED: 'its connecting node has no pair in the map',
  RESTRAINT_SLOT_MUTATION_EXACTLY_ONE_CARDINALITY_STEP_REQUIRED: 'more than one restraint is added or removed at this node',
  // M4c: a new restraint block (engine rule CII_WRITER_2_RESTRAINT_BLOCK_APPEND), the engine's refusals in words
  RESTRAINT_BLOCK_APPEND_V11_REQUIRED: 'a new restraint block is made only in a CII v11 TARGET',
  RESTRAINT_BLOCK_APPEND_POINTER_CUSTODY_REQUIRED: 'TARGET\'s element rows cannot be read exactly enough to add a restraint block',
  RESTRAINT_BLOCK_APPEND_RESTRANT_SECTION_INVALID: 'TARGET\'s restraint section is not in whole 24-row blocks, so no block is added',
  RESTRAINT_BLOCK_APPEND_CONTROL_COUNT_MISMATCH: 'TARGET\'s restraint block count (CONTROL) does not match its restraint section, '
    + 'so no block is added',
  RESTRAINT_BLOCK_APPEND_CONTROL_COUNT_NOT_RIGHT_JUSTIFIED: 'TARGET\'s restraint block count (CONTROL) is not written in its '
    + 'field the way CAESAR II writes it (right-justified), so it is not changed and no block is added',
  RESTRAINT_BLOCK_APPEND_EMPTY_SLOT_TEMPLATE_REQUIRED: 'TARGET has no empty restraint slot to copy a new block from',
  RESTRAINT_BLOCK_APPEND_POINTER_OVERFLOW: 'the new restraint block number would not fit its field',
  RESTRAINT_BLOCK_APPEND_NODE_INVALID: 'no TARGET element ends at this node',
  RESTRAINT_BLOCK_APPEND_NODE_HAS_BLOCK: 'TARGET has restraint blocks on two elements at this node, so which one should hold it '
    + 'is not clear',
  RESTRAINT_BLOCK_APPEND_NODE_HAS_RECORD: 'TARGET already keeps a restraint for this node in another element\'s block',
  RESTRAINT_BLOCK_APPEND_OWNER_NOT_UNIQUE: 'more than one TARGET element ends at this node, so which one should own a new '
    + 'restraint block is not clear',
  RESTRAINT_BLOCK_APPEND_OWNER_HAS_BLOCK: 'the element that would own the new block already has a restraint block',
  RESTRAINT_BLOCK_APPEND_NEXT_TO_ANOTHER_NEW_BLOCK: 'a new restraint block of this transfer is on an element at this node: '
    + 'write, compare the new file again, then add this one',
  RESTRAINT_NEW_BLOCK_NEXT_ROUND: 'a new block here would make another restraint of this transfer unclear: write, compare the '
    + 'new file again, then add this one',
  RESTRAINT_NEW_BLOCK_NOT_PLANNED: 'the new restraint block could not be confirmed on a copy of TARGET, so none is added',
  // M4b: why a removal that empties its restraint block only clears its slot (the engine's Writer 2 delete codes, in words)
  RESTRAINT_BLOCK_KEPT_FOR_ADD: 'a restraint added in this transfer goes into the same block, so the block stays',
  RESTRAINT_BLOCK_DELETE_NOT_PLANNED: 'taking the emptied block out could not be confirmed on a copy of TARGET, so it stays, empty',
  RESTRAINT_BLOCK_DELETE_NEXT_ROUND: 'this block was emptied only after the last round this transfer runs: the slot is cleared '
    + 'and the block stays, empty; write, compare the new file again, then remove it',
  ...Object.fromEntries(['WRITER_2_RESTRAINT_TARGET0_SHA256_MISMATCH', 'WRITER_2_RESTRAINT_TARGET0_BYTE_CUSTODY_REQUIRED',
    'WRITER_2_RESTRAINT_TARGET0_BYTE_LENGTH_MISMATCH', 'WRITER_2_RESTRAINT_24_ROW_PHYSICAL_CUSTODY_REQUIRED'].map((c) => [c, TARGET_NOT_EXACT(c)])),
  WRITER_2_RESTRAINT_V11_LAYOUT_REQUIRED: 'a restraint block is taken out only in a CII v11 TARGET, so it stays, empty',
  WRITER_2_RESTRAINT_CONTROL_BLOCK_COUNT_MISMATCH: 'TARGET\'s restraint block count (CONTROL) does not match its restraint '
    + 'section, so the block stays, empty',
  WRITER_2_RESTRAINT_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_24: 'TARGET\'s restraint section is not in whole 24-row blocks, so the '
    + 'block stays, empty',
  WRITER_2_RESTRAINT_SHARED_POINTER_ALIAS_UNQUALIFIED: 'two TARGET elements point at one restraint block, so no block is taken '
    + 'out; it stays, empty',
  WRITER_2_RESTRAINT_DELETE_UNIQUE_OWNER_REQUIRED: 'no single TARGET element owns the block, so it stays, empty',
  WRITER_2_RESTRAINT_BLOCK_METADATA_RESIDUE: 'the block has a TAG or GUID, so it stays, empty',
  WRITER_2_RESTRAINT_BLOCK_STILL_OCCUPIED: 'the block still holds another restraint, so it stays',
  // M4d: a rigid added or removed (engine rule CII_WRITER_2_RIGID_ADD_DELETE, change E3), the engine's refusals in words
  RIGID_NOT_PLANNED: 'the rigid could not be added or removed on a copy of TARGET (the map, the check or the plan again '
    + 'disagreed), so it is not written',
  RIGID_ELEMENT_NOT_UNIQUE: 'the element pair of this rigid is not one element on each side, so it is not written',
  RIGID_SOURCE_ROW_REQUIRED: 'SOURCE\'s rigid row (weight and type) cannot be read, so the rigid is not added',
  RIGID_E3_V11_REQUIRED: 'a rigid is added or removed only in a CII v11 TARGET',
  RIGID_E3_RIGID_SECTION_INVALID: 'TARGET\'s rigid section cannot be read exactly (missing, or a blank row), so no rigid is changed',
  RIGID_E3_CONTROL_COUNT_MISMATCH: 'TARGET\'s rigid count (CONTROL) does not match its rigid section, so no rigid is changed',
  RIGID_E3_CONTROL_COUNT_NOT_RIGHT_JUSTIFIED: 'TARGET\'s rigid count (CONTROL) is not written in its field the way CAESAR II '
    + 'writes it (right-justified), so no rigid is changed',
  RIGID_E3_POINTER_CUSTODY_REQUIRED: 'TARGET\'s element rows cannot be read exactly enough to change a rigid',
  RIGID_E3_POINTERS_NOT_ONE_PER_ROW: 'TARGET\'s rigid rows are not one per rigid element, so no rigid is changed',
  RIGID_E3_ROW_TEMPLATE_REQUIRED: 'TARGET has no rigid row to copy a new row\'s layout from (a rigid is added only to a TARGET '
    + 'that already has at least one)',
  RIGID_E3_ROW_TEMPLATE_NOT_TWO_FIELDS: 'TARGET\'s last rigid row holds more than a weight and a type, so a new row copied from it '
    + 'would carry that text: the rigid is not added',
  RIGID_E3_TYPE_NOT_KNOWN: 'the SOURCE rigid type is not a whole number 0-4 (the codes CAESAR II files hold), so it is not added',
  RIGID_E3_POINTER_OVERFLOW: 'the new rigid row number would not fit its field',
  RIGID_E3_ELEMENT_INVALID: 'the TARGET element was not found',
  RIGID_E3_ELEMENT_LISTED_TWICE: 'this element is listed twice in this transfer (added and removed, or added twice)',
  RIGID_E3_ELEMENT_ALREADY_RIGID: 'the TARGET element is already rigid',
  RIGID_E3_ELEMENT_NOT_RIGID: 'the TARGET element is not rigid',
  RIGID_E3_ELEMENT_HAS_BEND: 'the TARGET element has a bend, and no CAESAR file holds a rigid with a bend, so it is not made rigid',
  RIGID_E3_VALUE_NOT_PRINTED_EXACTLY: 'the SOURCE weight or type has more digits than the engine\'s number format prints exactly '
    + '(6 significant), so it is not rounded and not added',
  HELD_PAIRING: 'the pairing was held', NOT_MAPPED: 'no pair in the map', OWNER_REVERSED_NOT_TICKED: 'element stored reversed: tick it to write',
  // M4e: split elements
  SPLIT_ELEMENT_END_DATA_HELD: 'TARGET split this element into pieces; data tied to an end or carried by a pointer (rigid, SIF, '
    + 'bend, reducer, flange, allowables) is held, not compared per piece',
  SPLIT_PIECE_OD_NOT_WRITTEN: 'TARGET split this element into pieces; OD is compared on each piece but not written there',
  SPLIT_PIECES_SIZE_DIFFERS: 'TARGET split this element into pieces of different OD (a reducer put in), so nothing of it is compared',
  SPLIT_PIECE_REVERSED: 'TARGET split this element and stores a piece against it, so nothing of it is compared',
  SPLIT_PIECE_SHARED: 'TARGET split this element, and one of its pieces is also a piece of another split element (a tee '
    + 'moved), so nothing of it is compared',
  NO_TRANSFER_OPERATION: 'the engine offers no write for this row',
  TARGET_NODENAME_NONBLANK: 'TARGET already has a name here: tick "overwrite TARGET node names" to write it',
  NOT_PICKED: 'family not picked',
  // M3b: record fields
  RECORD_NODE_FIELD_NEVER_WRITTEN: 'a node number in a record is never written',
  RECORD_TEXT_FIELD_NOT_WRITTEN: 'text fields (flange name, hanger TAG and GUID) are not written',
  RECORD_FIELD_NOT_FIXED_WIDTH: 'the TARGET record row is not in fixed columns, so its field cannot be placed',
  RECORD_VALUE_NOT_EXACT_IN_FIELD: 'this TARGET field cannot hold the SOURCE value exactly in its own style (too many digits, '
    + 'not a whole number for an integer field, or it would touch the number before it)',
  RECORD_TARGET_NUMBERS_TOUCH: 'in TARGET this number touches the one before it (as CAESAR writes some v14 rows); a space would '
    + 'change how the CII Workspace reads the record (note 13.8)',
  EQUIPMENT_VALUE_LOOKS_LIKE_NODE: 'this equipment record holds a number that is also a node number of its file, so its '
    + 'fields are not written (equipment values are written by place only where no value looks like a node)',
});
// M4d: a rigid only TARGET has, not removed because the box is off, reads as a rigid.
export const RIGID_REMOVAL_TEXT = Object.freeze({
  REMOVAL_NOT_CHOSEN: 'only TARGET has this rigid: tick "remove restraints and rigids only TARGET has" to remove it',
});
// A refused removal reads as a removal, not as an add that needs a new block (M4a review round 1, N1).
export const REMOVAL_REASON_TEXT = Object.freeze({
  RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED: 'TARGET\'s restraint here is not in one single block the engine '
    + 'can clear, so it is not removed',
});
const writer2Text = (c) => (/^WRITER_2_RESTRAINT_/.test(c) ? 'the engine could not confirm taking the block out (' + c + '), so it stays, empty' : c);
export const reasonText = (code, slot = null, rigid = null) => (code ? String(code).split(', ')
  .map((c) => (slot === 'DELETE' && REMOVAL_REASON_TEXT[c]) || (rigid === 'REMOVE' && RIGID_REMOVAL_TEXT[c]) || REASON_TEXT[c] || writer2Text(c)).join('; ') : '');

/** options (for embedders and tests): { workerSilenceMs, createWorker(url) }. reportApi: mountCiifrReport's result. */
/** A writer refusal in words (review round 1, N13): a value the writer cannot print exactly is named; the code is kept. */
export function refusalText(error) {
  const code = String(error?.message || error || '');
  const exact = /NEGATIVE_ASSURANCE_FAILED:ELEMENT_(\d+)_(\w+?)_EXPECTED_VALUE_MISMATCH/.exec(code);
  if (exact) {
    return 'Transfer refused: the SOURCE value of ' + exact[2] + ' on element ' + (Number(exact[1]) + 1)
      + ' has more digits than the CII field can hold exactly. Untick that row and press Write again. (' + code + ')';
  }
  const record = /^(CIIFR_M3B_[A-Z_]+)/.exec(code)?.[1];
  const words = { CIIFR_M3B_STALE_TARGET_HASH: 'TARGET is not the file the map was made of',
    CIIFR_M3B_TARGET_FIELD_CHANGED: 'a TARGET record field is not what the report read',
    CIIFR_M3B_FIELDS_OVERLAP: 'two record changes fall on one field',
    CIIFR_M3B_ROW_NOT_REREADABLE: 'a written record row would not read back the same' }[record];
  if (words) return 'Transfer refused: ' + words + '. Nothing was written. (' + code + ')';
  return 'Transfer refused: ' + code;
}

// ---- U3 (Close M4, concept note §10): the structural part of a transfer, before and after Write ----
const SPLIT_PIECE = /^split · piece/;
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
/**
 * Before Write: what the ticked rows change in TARGET's structure. input: items [{ row, ticked, removal }] for the rows of
 * the picked families (ticked: offered and ticked; removal: a row of a restraint or rigid only TARGET has), removeOn (the
 * remove box). output: { restraintsAdd, restraintsRemove, rigidsAdd, rigidsRemove, pieces, onlyTarget, restraintsHeld, text }.
 * Counted from the presence rows (one per restraint or rigid) and the split piece rows (one per piece); whether an add goes
 * into a free slot or a new block, and whether a removal empties its block, the engine decides when writing. A restraint is
 * written whole (transfer.js, RESTRAINT_GROUP_UNTICKED): with any offered row of it unticked it is held, not counted as an add
 * or a removal (review round 1, S1).
 */
export function structuralSummary(items, removeOn) {
  const group = (row) => row.sourceKey + '|' + row.targetKey;      // the key of report-text.js restraintGroup
  const held = new Set(items.filter((x) => x.row.family === 'Restraints' && !x.ticked).map((x) => group(x.row)));
  const whole = (x) => x.row.family !== 'Restraints' || !held.has(group(x.row));
  const presence = (p) => items.filter((x) => x.row.property === p);
  const add = (p) => presence(p).filter((x) => x.ticked && !x.removal && x.row.outcome === 'only in SOURCE' && whole(x)).length;
  const remove = (p) => (removeOn ? presence(p).filter((x) => x.ticked && x.removal && whole(x)).length : 0);
  const out = {
    restraintsAdd: add('Restraint presence'), restraintsRemove: remove('Restraint presence'),
    rigidsAdd: add('Rigid presence'), rigidsRemove: remove('Rigid presence'),
    pieces: new Set(items.filter((x) => x.ticked && SPLIT_PIECE.test(x.row.mapStatus || '')).map((x) => x.row.targetKey)).size,
    onlyTarget: removeOn ? 0 : items.filter((x) => x.removal && /presence$/.test(x.row.property || '')).length,
    restraintsHeld: presence('Restraint presence').filter((x) => x.ticked && !whole(x)).length,
  };
  const parts = [];
  if (out.restraintsAdd) parts.push(plural(out.restraintsAdd, 'restraint') + ' to add (into a free slot, or a new block where the node has none)');
  if (out.restraintsRemove) parts.push(plural(out.restraintsRemove, 'restraint') + ' to remove (a block left empty is taken out)');
  if (out.restraintsHeld) parts.push(plural(out.restraintsHeld, 'restraint') + ' held (a row of it is unticked; a restraint is written whole)');
  if (out.rigidsAdd) parts.push(plural(out.rigidsAdd, 'rigid') + ' to add');
  if (out.rigidsRemove) parts.push(plural(out.rigidsRemove, 'rigid') + ' to remove');
  if (out.pieces) parts.push(plural(out.pieces, 'split piece') + ' to write');
  if (out.onlyTarget) parts.push(out.onlyTarget + ' only in TARGET (tick the remove box to remove)');
  out.text = 'Structural: ' + (parts.length ? parts.join(' · ') : 'none (only values change)');
  return out;
}
const firstOf = (list, word = '') => list.slice(0, 12).join(', ') + (list.length > 12 ? ', and ' + (list.length - 12) + ' more' + word : '');
/**
 * After Write: one line per kind of structural change, in the order the transfer makes them (rigids, restraint blocks taken
 * out, new blocks, restraint slots, split pieces). input: a written transfer result (rows, audit). output: [text].
 */
export function structuralResultLines(r) {
  const lines = [], w = (r.rows || []).filter((x) => x.state === 'WRITE');
  // M4d: the rigids the engine added (SOURCE's weight and type, a new row at the end) and removed (later rigids renumbered).
  const added = r.audit?.rigids?.added || [], removed = r.audit?.rigids?.removed || [];
  if (added.length) lines.push('Rigid(s) added: ' + firstOf(added.map((a) => 'element ' + a.element + ' (weight ' + a.weight + ', type ' + a.type + ', row ' + a.pointer + ')'), ' (in the audit)'));
  if (removed.length) lines.push('Rigid(s) removed (later rigids renumbered): ' + firstOf(removed.map((x) => 'element ' + x.element + ' (row ' + x.pointer + ')'), ' (in the audit)'));
  // M4b: the restraint blocks the removals emptied, taken out (TARGET's block numbers; the later blocks are renumbered).
  const gone = r.audit?.deletedBlocks?.blocks || [];
  if (gone.length) lines.push('Restraint block(s) taken out (later blocks renumbered): ' + firstOf(gone.map((b) => 'node ' + b.nodes.join(' and ') + ' on element ' + b.element + ' (block ' + b.pointer + ')'), ' (in the audit)'));
  // M4c: the restraint blocks the engine added (each on the element whose TO node the restraint is at).
  const blocks = r.audit?.newBlocks?.blocks || [];
  if (blocks.length) lines.push('New restraint block(s): ' + firstOf(blocks.map((b) => 'node ' + b.node + ' on element ' + b.element + ' (block ' + b.pointer + ')'), ' (in the audit)'));
  // M4a: restraints added into a free slot of the node's block, and restraints removed (how each removal was made).
  const pres = w.filter((x) => x.property === 'Restraint presence'), name = (x) => x.targetKey || x.sourceKey;
  const free = pres.filter((x) => x.slot === 'CREATE' && !x.newBlock);
  if (free.length) lines.push('Restraint(s) added into a free slot: ' + free.length + ' (' + firstOf(free.map(name)) + ')');
  const del = pres.filter((x) => x.slot === 'DELETE');
  if (del.length) {
    const out = del.filter((x) => x.blockDeleted).length, keptN = del.filter((x) => x.blockKept).length;
    lines.push('Restraint(s) removed: ' + del.length + ' (with its block taken out: ' + out + '; slot cleared, block kept: '
      + (del.length - out) + (keptN ? ', of which ' + keptN + ' would have emptied it' : '') + ')');
  }
  const kept = [...new Map(w.filter((x) => x.blockKept).map((x) => [x.targetKey, x.blockKept])).entries()];
  if (kept.length) lines.push('Removed by clearing the slot, block kept: ' + firstOf(kept.map(([k, why]) => k + ' (' + reasonText(why) + ')')));
  // M4e: the split elements whose pieces got values (SOURCE element -> TARGET pieces, the fields written).
  const split = new Map();
  for (const x of w.filter((y) => SPLIT_PIECE.test(y.mapStatus || ''))) {
    const s = split.get(x.sourceKey) || { pieces: new Map(), fields: new Set() };
    s.pieces.set(x.targetKey, Number(/piece (\d+)/.exec(x.mapStatus)[1])); s.fields.add(x.property); split.set(x.sourceKey, s);
  }
  if (split.size) lines.push('Split element(s) written per piece: ' + firstOf([...split].map(([k, s]) => k + ' -> ' + [...s.pieces].sort((a, b) => a[1] - b[1]).map(([p]) => p).join(', ') + ' (' + [...s.fields].join(', ') + ')')));
  return lines;
}

export function mountCiifrTransfer(panel, mapApi, reportApi, options = {}) {
  const silenceMs = options.workerSilenceMs ?? WORKER_SILENCE_MS;
  const createWorker = options.createWorker || ((url) => new Worker(url, { type: 'module' }));
  const area = panel?.querySelector?.('[data-ct]');
  if (!area || !mapApi?.pair || !reportApi?.onReport) return { getState: () => ({ mounted: false }) };
  const $ = (s) => area.querySelector(s);
  // removal: the keys of the rows of restraints (M4a) and rigids (M4d) only TARGET has; they show, and are sent, only with the
  // remove box on.
  const state = { report: null, pair: null, keys: [], ticks: new Map(), removal: new Set(), result: null, run: 0, worker: null,
    job: null, lib: null, busy: false };
  const removeOn = () => Boolean($('[data-ct-remove]')?.checked);
  const offered = (key) => state.ticks.has(key) && (!state.removal.has(key) || removeOn());
  const status = (text) => { $('[data-ct-status]').textContent = text; };
  const lib = async () => (state.lib ||= await import(rootModuleUrl(HERE + 'report-text.js')));

  async function onReport(report, pair) {
    state.run += 1; cancelJob(); state.busy = false;
    state.report = report; state.pair = report ? pair : null; state.result = null; state.ticks = new Map(); state.removal = new Set();
    const removeBox = $('[data-ct-remove]');
    if (removeBox) removeBox.checked = false;                     // every new compare starts with removal off (M4a)
    if (report) {
      const L = await lib();
      if (state.report !== report) return;
      state.keys = L.transferRowKeys(report);
      // Every row the screen offers (L.transferTickable: changed or only in SOURCE; a record row only when the record writer
      // would write it) starts ticked, except a reversed element (§7.2: own tick).
      report.rows.forEach((row, i) => { if (L.transferTickable(row)) state.ticks.set(state.keys[i], !/^reversed/.test(row.mapStatus || '')); });
      // M4a: the rows of a restraint only TARGET has are offered only when the user ticks the remove box (off by default).
      const structure = L.restraintStructure(report);
      report.rows.forEach((row, i) => {
        if (row.family === 'Restraints' && structure.get(L.restraintGroup(row)) === 'DELETE') state.removal.add(state.keys[i]);
        if (row.family === 'Rigids' && row.property === L.RIGID_PRESENCE && row.outcome === 'only in TARGET') state.removal.add(state.keys[i]);
      });
    }
    status(report ? 'Pick the families to write, untick any row, then press Write. SOURCE and TARGET are never changed.'
      : 'Build the compare report first.');
    render();
  }

  function families() { return [...area.querySelectorAll('[data-ct-family]')].filter((b) => b.checked).map((b) => b.value); }
  // Positive picks (review round 1, N9): only the rows ticked on this screen may be written; the unticks go to the audit.
  function picks() {
    const picked = new Set(families()), tick = [], untick = [], tickReversed = [];
    state.report.rows.forEach((row, i) => {
      const key = state.keys[i];
      if (!offered(key) || !picked.has(row.family)) return;
      if (!state.ticks.get(key)) { untick.push(key); return; }
      tick.push(key);
      if (/^reversed/.test(row.mapStatus || '')) tickReversed.push(key);
    });
    const out = { families: [...picked], tick, untick, tickReversed };
    if ($('[data-ct-names]').checked) out.allowNodeNameOverwrite = true;
    if (removeOn()) out.removeTargetOnly = true;
    const sCode = $('[data-ct-sif-source]').value.trim(), tCode = $('[data-ct-sif-target]').value.trim();
    if ($('[data-ct-sif]').checked) out.sifEngineeringContext = { authority: SIF_AUTHORITY, sourceCode: sCode, targetCode: tCode };
    return out;
  }

  function ensureWorker() {
    if (state.worker) return state.worker;
    let worker;
    try { worker = createWorker(rootModuleUrl(HERE + 'transfer-worker.js')); } catch (error) { return null; }
    worker.onmessage = (event) => {
      const m = event.data || {}, job = state.job;
      if (!job || m.id !== job.id) return;
      if (m.progress) { watch(job); if (job.id === state.run) status('Writing… ' + m.progress + '.'); return; }
      clearTimeout(job.timer); state.job = null;
      if (m.error) job.reject(Object.assign(new Error(m.error), { code: m.code })); else job.resolve(m.result);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      worker.terminate(); if (state.worker === worker) state.worker = null;
      const job = state.job; state.job = null;
      if (job) clearTimeout(job.timer);
      job?.reject(Object.assign(new Error('WORKER_FAILED'), { fallback: true }));
    };
    state.worker = worker;
    return worker;
  }
  function watch(job) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      if (state.job !== job) return;
      state.job = null; state.worker?.terminate(); state.worker = null;
      job.reject(Object.assign(new Error('CIIFR_TRANSFER_WORKER_SILENT'), { fallback: true, silent: true }));
    }, silenceMs);
  }
  function cancelJob() {
    const job = state.job;
    if (!job) return;
    state.job = null; clearTimeout(job.timer); state.worker?.terminate(); state.worker = null;
    job.reject(new Error('CIIFR_TRANSFER_SUPERSEDED'));
  }
  // The Worker gets copies of the bytes (structured clone): the page's SOURCE and TARGET arrays are never handed over.
  function inWorker(pair, choice, run) {
    cancelJob();
    const worker = ensureWorker();
    if (!worker) return Promise.reject(Object.assign(new Error('WORKER_UNAVAILABLE'), { fallback: true }));
    return new Promise((resolve, reject) => {
      state.job = { id: run, resolve, reject, timer: null };
      watch(state.job);
      worker.postMessage({ id: run, map: pair.map, picks: choice,
        source: { bytes: pair.source.bytes, name: pair.source.name }, target: { bytes: pair.target.bytes, name: pair.target.name } });
    });
  }

  async function runWrite() {
    const pair = state.pair, report = state.report;
    if (!pair || !report) { status('Build the compare report first.'); return; }
    if (mapApi.pair()?.map !== pair.map) { status('The map changed: press Compare again first.'); return; }
    const run = ++state.run, choice = picks();
    state.result = null; state.busy = true; render(); // the inputs are locked until this run ends (S1)
    status('Writing… starting.');
    const t0 = performance.now();
    let result, where = 'in the background';
    try {
      try { result = await inWorker(pair, choice, run); }
      catch (error) {
        if (!error.fallback) throw error;
        if (run !== state.run) return;
        where = error.silent ? 'on the page (the background worker stopped answering)' : 'on the page (no background worker)';
        status('Writing… (on the page).');
        await new Promise((r) => setTimeout(r, 0));
        const { runTransfer } = await import(rootModuleUrl(HERE + 'transfer.js'));
        result = await runTransfer({ map: pair.map, source: { bytes: pair.source.bytes, name: pair.source.name },
          target: { bytes: pair.target.bytes, name: pair.target.name } }, choice,
        { progress: (stage) => { if (run === state.run) status('Writing… ' + stage + '.'); } });
      }
    } catch (error) {
      if (run === state.run) { state.busy = false; status(refusalText(error)); render(); }
      return;
    }
    if (run !== state.run) return;
    state.busy = false;
    state.result = result;
    const ms = Math.round(performance.now() - t0);
    status(result.written
      ? (result.proof.ok ? 'Written and proved' : 'Written, but the proof FAILED (do not use this file)') + ' (' + where + ', ' + ms + ' ms).'
      : 'Nothing written: no ticked row can be written (' + (result.blockers || []).join(', ') + ').');
    render();
  }

  function cell(tr, text) { const td = document.createElement('td'); td.textContent = text ?? ''; tr.append(td); return td; }
  function render() {
    const report = state.report, picked = new Set(families());
    for (const b of area.querySelectorAll('[data-ct-family]')) {
      const n = report ? report.rows.filter((r, i) => r.family === b.value && offered(state.keys[i])).length : 0;
      b.closest('label').querySelector('[data-ct-n]').textContent = String(n);
    }
    const removable = report ? report.rows.filter((r, i) => state.removal.has(state.keys[i])
      && (r.property === 'Restraint presence' || r.property === 'Rigid presence')).length : 0;
    const removeN = $('[data-ct-remove-n]');
    if (removeN) removeN.textContent = String(removable);
    $('[data-ct-write]').disabled = !report || state.busy;
    for (const input of area.querySelectorAll('[data-ct-family],[data-ct-names],[data-ct-remove],[data-ct-sif],[data-ct-sif-source],[data-ct-sif-target]')) input.disabled = state.busy;
    const body = $('[data-ct-rows]');
    body.replaceChildren();
    if (report) {
      report.rows.forEach((row, i) => {
        const key = state.keys[i];
        if (!offered(key) || !picked.has(row.family)) return;
        const tr = document.createElement('tr'), td = document.createElement('td'), box = document.createElement('input');
        box.type = 'checkbox'; box.checked = state.ticks.get(key); box.dataset.ctTick = key; box.disabled = state.busy;
        box.setAttribute('aria-label', 'write ' + row.property + ' ' + (row.sourceKey || row.targetKey));
        td.append(box); tr.append(td);
        for (const v of [row.sourceKey, row.targetKey, row.mapStatus, row.family, row.property, row.sourceValue, row.targetValue]) cell(tr, v);
        body.append(tr);
      });
    }
    renderCounts();
    renderResult();
  }
  // The counts line alone (a tick change does not rebuild the row table).
  function renderCounts() {
    const report = state.report, picked = new Set(families());
    let ticked = 0, unticked = 0, listed = 0;
    if (report) report.rows.forEach((row, i) => {
      const key = state.keys[i];
      if (!offered(key)) { if (row.outcome !== 'same') listed += 1; return; }
      if (!picked.has(row.family)) return;
      if (state.ticks.get(key)) ticked += 1; else unticked += 1;
    });
    $('[data-ct-counts]').textContent = report ? 'Rows: ' + ticked + ' ticked · ' + unticked + ' unticked · ' + listed
      + ' other difference(s), not transferable (listed after writing)' : 'No report yet.';
    // U3: the structural part of the ticked rows, before Write.
    const structure = $('[data-ct-structure]');
    if (structure) {
      structure.textContent = report ? structuralSummary(report.rows.map((row, i) => ({ row, key: state.keys[i] }))
        .filter(({ row, key }) => picked.has(row.family) && state.ticks.has(key))
        .map(({ row, key }) => ({ row, ticked: offered(key) && Boolean(state.ticks.get(key)), removal: state.removal.has(key) })), removeOn()).text : '';
    }
  }
  function renderResult() {
    const r = state.result, box = $('[data-ct-result]');
    box.hidden = !r;
    // A file whose proof failed is never offered (review round 1, S3); its audit stays, to see why.
    for (const b of area.querySelectorAll('[data-ct-download]')) {
      const k = b.dataset.ctDownload;
      b.disabled = !r || (k === 'list' ? false : !r.written) || (k === 'cii' && !r.proof?.ok) || (k === 'map' && !r.newMapJson);
    }
    if (!r) return;
    const lines = [];
    if (r.written) {
      const changes = r.audit.changes.length, bytes = r.proof.checks.find((c) => c.id === 'bytes');
      lines.push((r.proof.ok ? '✔ ' : '✘ ') + 'Written ' + r.fileName + ' · ' + changes + ' field(s)');
      // U3: every structural change, in the order the transfer makes them (M4d, M4b, M4c, M4a, M4e).
      lines.push(...structuralResultLines(r));
      for (const c of r.proof.checks) lines.push((c.ok ? '✔ ' : '✘ ') + c.text);
      if (!bytes) lines.push('✘ byte check missing');
      if (!r.proof.ok) lines.push('The proof failed: the CII download is off. Download the audit JSON to see why.');
    } else lines.push('Nothing written.');
    $('[data-ct-proof]').textContent = lines.join('\n');
    const notRows = r.rows.filter((x) => x.state === 'NOT_TRANSFERRED');
    $('[data-ct-not-n]').textContent = String(notRows.length) + (notRows.length > LIST_LIMIT ? ', first ' + LIST_LIMIT + ' shown; all in the CSV' : '');
    const body = $('[data-ct-not]');
    body.replaceChildren();
    for (const x of notRows.slice(0, LIST_LIMIT)) {
      const tr = document.createElement('tr');
      for (const v of [x.sourceKey, x.targetKey, x.family, x.property, x.sourceValue, x.targetValue, reasonText(x.reason, x.slot, x.rigid)]) cell(tr, v);
      body.append(tr);
    }
  }
  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const stem = () => state.result.fileName.replace(/\.cii$/i, '');
  const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function notTransferredCsv() {
    const cols = ['family', 'property', 'sourceKey', 'targetKey', 'sourceValue', 'targetValue', 'outcome', 'reason'];
    const listed = state.result.rows.filter((x) => x.state === 'NOT_TRANSFERRED' || x.state === 'NOT_PICKED')
      .map((x) => (x.state === 'NOT_PICKED' ? { ...x, reason: 'NOT_PICKED' } : x));
    return [cols.join(','), ...listed.map((x) => cols.map((c) => csvCell(x[c])).join(','))].join('\r\n') + '\r\n';
  }

  area.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.ctWrite !== undefined) await runWrite();
    else if (!state.result) return;
    else if (button.dataset.ctDownload === 'cii' && state.result.written && state.result.proof?.ok) download(state.result.fileName, state.result.bytes, 'application/octet-stream');
    else if (button.dataset.ctDownload === 'audit' && state.result.written) download(stem() + '.audit.json', JSON.stringify(state.result.audit, null, 1) + '\n', 'application/json');
    else if (button.dataset.ctDownload === 'map' && state.result.newMapJson) download(stem() + '.map.json', state.result.newMapJson, 'application/json');
    else if (button.dataset.ctDownload === 'list') download((state.result.fileName ? stem() : 'transfer') + '.not-transferred.csv', notTransferredCsv(), 'text/csv');
  });
  // A pick changed: the shown result (and any running job) no longer matches the screen (review round 1, S1, N6). The
  // inputs are locked while a job runs; if one changes anyway, the job is stopped, never shown.
  function picksChanged(rebuild) {
    if (state.busy) { state.run += 1; cancelJob(); state.busy = false; status('The picks changed while writing: that run was stopped. Press Write again.'); }
    state.result = null;
    if (rebuild) render(); else { renderCounts(); renderResult(); $('[data-ct-write]').disabled = !state.report; }
  }
  area.addEventListener('change', (event) => {
    const t = event.target;
    if (t.dataset.ctTick !== undefined) { state.ticks.set(t.dataset.ctTick, t.checked); picksChanged(false); }
    else if (t.matches('[data-ct-family],[data-ct-names],[data-ct-remove],[data-ct-sif]')) picksChanged(true);
  });
  area.addEventListener('input', (event) => { if (event.target.matches('[data-ct-sif-source],[data-ct-sif-target]')) picksChanged(false); });
  reportApi.onReport(onReport);
  onReport(null);
  return { getState: () => ({ mounted: true, ticked: [...state.ticks.values()].filter(Boolean).length, result: state.result }),
    result: () => state.result };
}
