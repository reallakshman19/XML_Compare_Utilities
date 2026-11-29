/**
 * UXML v2 kernel (UXML revamp step 1, Owner 14 Nov 2026).
 *
 * One small shared core every lane plugs into:
 *   - canonical JSON + pure-JS SHA-256 (same result in Node and the browser);
 *   - entity hashes `h` and the revision id (hash of the canonical document);
 *   - stable uids (read: from source sha + recordKey; stage-made: from parent
 *     revision + stage + rule + from-uids + ordinal) and lineage;
 *   - values with provenance {v, text, src, rev, lock?};
 *   - deltas (`uxml-delta/v1`): apply(base, delta) must hash to delta.result,
 *     reverse(delta) undoes it;
 *   - runStage: pure stages return ops; the kernel enforces locks, declared
 *     layers and determinism, then seals the next revision.
 * Schema note: D:/CodeD/topofix-agents/roadmap/UXML-SCHEMA-V2.md (sections 1-8).
 * E5a (28 Nov 2026): the same results, faster (step 10's UXML stage on EF-05 went from 21.6 s to 7.3 s): a faster SHA-256,
 * no second hash of a document the kernel has just sealed or verified and that has not changed since, one entity index
 * for all of a stage's ops. tests/uxml-v2-kernel-speed.test.mjs runs this kernel beside the one before it.
 */

export const UXML_V2_SCHEMA_VERSION = 'uxml-topology-v2';
export const UXML_DELTA_SCHEMA = 'uxml-delta/v1';
export const UXML_V2_FRAME = 'PSI116_XYZ_MM';
export const DIRECTION_FRAMES = Object.freeze(['PSI116_XYZ', 'CII_XYZ']);
export const VALUE_SOURCES = Object.freeze([
  'psi116', 'topofix', 'staged', 'lineList', 'pipingClass', 'material',
  'supportMapper', 'weightMaster', 'popup', 'transfer', 'owner', 'stage',
]);
export const LAYERS = Object.freeze(['topology', 'engineering', 'supports', 'names', 'other']);

export const CODES = Object.freeze({
  VERSION_UNKNOWN: 'UXML_VERSION_UNKNOWN',
  HASH_MISMATCH: 'UXML_HASH_MISMATCH',
  DELTA_BASE_MISMATCH: 'UXML_DELTA_BASE_MISMATCH',
  DELTA_BEFORE_MISMATCH: 'UXML_DELTA_BEFORE_MISMATCH',
  DELTA_RESULT_MISMATCH: 'UXML_DELTA_RESULT_MISMATCH',
  DELTA_OP_UNSUPPORTED: 'UXML_DELTA_OP_UNSUPPORTED',
  LOCKED_VALUE: 'UXML_LOCKED_VALUE',
  UID_DUPLICATE: 'UXML_UID_DUPLICATE',
  UID_UNKNOWN: 'UXML_UID_UNKNOWN',
  UID_REUSED: 'UXML_UID_REUSED',
  LINEAGE_MISSING: 'UXML_LINEAGE_MISSING',
  FRAME_MISSING: 'UXML_FRAME_MISSING',
  LAYER_UNDECLARED_WRITE: 'UXML_LAYER_UNDECLARED_WRITE',
  PROVENANCE_MISSING: 'UXML_PROVENANCE_MISSING',
  STAGE_NONDETERMINISTIC: 'STAGE_NONDETERMINISTIC',
});

export class UxmlRefusal extends Error {
  constructor(code, details = {}) {
    super(code + (details.message ? ': ' + details.message : ''));
    this.code = code;
    this.details = details;
  }
}
const refuse = (code, details) => { throw new UxmlRefusal(code, details); };

// ---------------------------------------------------------------- SHA-256
const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
// E5a (28 Nov 2026): the same SHA-256, faster: the bytes go into one reused buffer (no copy, no DataView), the
// rounds run on local 32-bit integers, and a string hashed again soon after (the same entity in the next revision,
// the replayed document) is looked up instead of hashed again. SHA-256 is a pure function, so the hex is the same.
const W = new Int32Array(64);
const ENCODER = new TextEncoder();
const KEEP_BUFFER = 1 << 24; // a buffer up to 16 MB is kept for the next call; a larger one is used once
let buffer = new Uint8Array(1 << 16);
const room = n => {
  const size = (((n + 9 + 63) >> 6) << 6);
  if (size <= buffer.length) return buffer;
  const made = new Uint8Array(Math.max(size, buffer.length * 2));
  if (made.length <= KEEP_BUFFER) buffer = made;
  return made;
};
/** SHA-256 of the first n bytes of buf (buf has room for the padding), as lowercase hex. */
function digest(buf, n) {
  const total = ((n + 9 + 63) >> 6) << 6;
  buf[n] = 0x80;
  buf.fill(0, n + 1, total);
  const hi = Math.floor(n / 0x20000000), lo = (n * 8) >>> 0; // bit length n * 8 as two 32-bit words
  buf[total - 8] = hi >>> 24; buf[total - 7] = hi >>> 16; buf[total - 6] = hi >>> 8; buf[total - 5] = hi;
  buf[total - 4] = lo >>> 24; buf[total - 3] = lo >>> 16; buf[total - 2] = lo >>> 8; buf[total - 1] = lo;
  let h0 = 0x6a09e667, h1 = 0xbb67ae85 | 0, h2 = 0x3c6ef372, h3 = 0xa54ff53a | 0;
  let h4 = 0x510e527f, h5 = 0x9b05688c | 0, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  for (let off = 0; off < total; off += 64) {
    for (let i = 0, j = off; i < 16; i += 1, j += 4) W[i] = (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3];
    for (let i = 16; i < 64; i += 1) {
      const x = W[i - 15], y = W[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  let hex = '';
  for (const x of [h0, h1, h2, h3, h4, h5, h6, h7]) hex += (x >>> 0).toString(16).padStart(8, '0');
  return hex;
}
function digestText(text) {
  // UTF-8 is at most 3 bytes per UTF-16 unit; try the text's length first (ASCII), then the full room. The last 72
  // bytes of the buffer are kept for the padding, so the room asked for is the text's bytes + 72 (review of PR 324).
  let buf = room(text.length + 72), done = ENCODER.encodeInto(text, buf.subarray(0, buf.length - 72));
  if (done.read < text.length) {
    buf = room(text.length * 3 + 72);
    done = ENCODER.encodeInto(text, buf.subarray(0, buf.length - 72));
  }
  if (done.read < text.length) throw new Error('sha256Hex: the text did not fit its buffer'); // cannot happen: 3 bytes per unit
  return digest(buf, done.written);
}
// Recent results: short texts (entity fields, uids) in a map that is emptied when full, long ones (whole documents)
// in a list of the last few. The text itself is the key, so a lookup can only return that text's own hash.
const SHORT = 4096, SHORT_MAX = 1 << 16, LONG_MAX = 4;
const shortSeen = new Map();
const longSeen = [];
/** SHA-256 of the UTF-8 bytes of `text` (or of a Uint8Array), as lowercase hex. */
export function sha256Hex(input) {
  if (typeof input !== 'string') {
    // Bytes: a Uint8Array or another array-like with a whole length. Anything else (ArrayBuffer, DataView, a number, an
    // object) is refused, as before E5a (review of PR 324: it must not get a hash that is not of its bytes).
    if (!Number.isInteger(input.length) || input.length < 0) throw new RangeError('sha256Hex: give a string or bytes');
    const buf = room(input.length);
    buf.set(input);
    return digest(buf, input.length);
  }
  if (input.length <= SHORT) {
    let hex = shortSeen.get(input);
    if (hex === undefined) {
      hex = digestText(input);
      if (shortSeen.size >= SHORT_MAX) shortSeen.clear();
      shortSeen.set(input, hex);
    }
    return hex;
  }
  const hit = longSeen.find(x => x.text.length === input.length && x.text === input);
  if (hit) return hit.hex;
  const hex = digestText(input);
  longSeen.unshift({text: input, hex});
  if (longSeen.length > LONG_MAX) longSeen.pop();
  return hex;
}

// ---------------------------------------------------------- canonical JSON
const keyTexts = new Map();
const keyText = k => {
  let t = keyTexts.get(k);
  if (t === undefined) { t = JSON.stringify(k); if (keyTexts.size < 1 << 14) keyTexts.set(k, t); }
  return t;
};
/** Keys sorted, arrays in meaning order, JS shortest numbers; refuses NaN/undefined. */
export function canonicalJson(value) {
  return canonical(value, null);
}
/** canonicalJson; `seen` (or null) collects the objects met, and seen.shared is set when one is met twice. */
function canonical(value, seen) {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'number':
      if (!Number.isFinite(value)) refuse('UXML_CANONICAL_NUMBER_INVALID', {message: String(value)});
      return JSON.stringify(Object.is(value, -0) ? 0 : value);
    case 'string': return JSON.stringify(value);
    case 'boolean': return value ? 'true' : 'false';
    case 'object': {
      if (seen) {
        if (seen.objects.has(value)) seen.shared = true;
        seen.objects.add(value);
      }
      if (Array.isArray(value)) {
        // A plain loop, not .map: one stack frame per level, so a deeply nested value goes at least as deep as before
        // E5a (review of PR 324). A hole gives an empty item, as .map(...).join(',') did.
        let out = '[';
        for (let i = 0; i < value.length; i += 1) {
          if (i) out += ',';
          if (i in value) out += canonical(value[i], seen);
        }
        return out + ']';
      }
      // E5a: the same text as keys.filter(defined).sort().map(...).join(','), built in one loop.
      const keys = Object.keys(value).sort();
      let out = '{', first = true;
      for (const k of keys) {
        const v = value[k];
        if (v === undefined) continue;
        out += (first ? '' : ',') + keyText(k) + ':' + canonical(v, seen);
        first = false;
      }
      return out + '}';
    }
    default: return refuse('UXML_CANONICAL_TYPE_INVALID', {message: typeof value});
  }
}
export const clone = value => JSON.parse(JSON.stringify(value));

// ------------------------------------------------------------------- uids
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
function base32Of(hex, length = 16) {
  let bits = '';
  for (const ch of hex) bits += Number.parseInt(ch, 16).toString(2).padStart(4, '0');
  let out = '';
  for (let i = 0; out.length < length; i += 5) out += B32[Number.parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
/** uid of an entity read from a source: same file + same recordKey -> same uid. */
export const readUid = (sourceSha256, recordKey) =>
  'u:' + base32Of(sha256Hex(String(sourceSha256).toLowerCase() + '|' + recordKey));
/** uid of an entity a stage makes (never reused; recorded in lineage). */
export const stageUid = (parentRevisionId, stage, rule, fromUids, ordinal) =>
  'u:' + base32Of(sha256Hex([parentRevisionId, stage, rule, [...fromUids].join(','), ordinal].join('|')));

// ------------------------------------------------------------ entity walk
const CHILDREN = Object.freeze({pipeline: 'components', component: 'restraints'});
const CHILD_KIND = Object.freeze({pipeline: 'component', component: 'restraint'});
/** Every entity in document order: [{entity, kind, parent, list, index}]. */
export function walkEntities(doc) {
  const out = [];
  (doc.pipelines || []).forEach((p, pi) => {
    out.push({entity: p, kind: 'pipeline', parent: null, list: doc.pipelines, index: pi});
    (p.components || []).forEach((c, ci) => {
      out.push({entity: c, kind: 'component', parent: p, list: p.components, index: ci});
      (c.restraints || []).forEach((r, ri) =>
        out.push({entity: r, kind: 'restraint', parent: c, list: c.restraints, index: ri}));
    });
  });
  return out;
}
export function indexEntities(doc) {
  const map = new Map();
  for (const item of walkEntities(doc)) {
    if (map.has(item.entity.uid)) refuse(CODES.UID_DUPLICATE, {uid: item.entity.uid});
    map.set(item.entity.uid, item);
  }
  return map;
}
/** Own fields of an entity (child arrays and `h` excluded). */
function ownFields(entity, kind) {
  const own = {...entity};
  delete own.h;
  if (CHILDREN[kind]) delete own[CHILDREN[kind]];
  return own;
}
export const entityHash = (entity, kind) => sha256Hex(canonicalJson(ownFields(entity, kind))).slice(0, 32);

function documentForId(doc) {
  const body = {...doc, revision: {...doc.revision}};
  delete body.revision.id;
  return body;
}
/**
 * E5a (28 Nov 2026): document -> {body, id} as it was when sealed or when it last verified with no refusal (body =
 * the canonical document without the id). Every hash check of verifyDocument depends only on that body and the id: the
 * body holds every entity's own fields and its `h`. So when a document's body and id are still exactly those, its
 * hashes still hold, and verifyDocument skips re-hashing it (it still runs every other check). Any change to the
 * document changes its body, and it is hashed again in full.
 */
const hashesHeld = new WeakMap();
/** Stamp every entity `h`, then revision.id = 'r:' + sha256(canonical doc without the id). */
export function sealDocument(doc) {
  for (const {entity, kind} of walkEntities(doc)) entity.h = entityHash(entity, kind);
  // An object met twice in the document (one entity in two places, or an entity's own fields reaching another entity)
  // can change an entity after its `h` was written. Then the hashes are not known to hold, and verify checks them in
  // full (review of PR 324). JSON documents (the reader's, and every copy the kernel seals) share no objects.
  const seen = {objects: new Set(), shared: false};
  const body = canonical(documentForId(doc), seen);
  doc.revision.id = 'r:' + sha256Hex(body);
  if (seen.shared) hashesHeld.delete(doc);
  else hashesHeld.set(doc, {body, id: doc.revision.id});
  return doc;
}

// ------------------------------------------------------------ layers
const NAME_KEYS = new Set(['Branchname', 'NodeName', 'NodeNumber']);
const TOPOLOGY_KEYS = new Set(['Endpoint', 'ComponentType', 'ComponentRefNo', 'ConnectionType',
  'Position', 'BendRadius', 'AlphaAngle', 'BendType', 'ElementLengthMm']);
const ENGINEERING_KEYS = new Set(['HydroPressure', 'MaterialNumber', 'MaterialName', 'MaterialCode',
  'FluidDensity', 'InsulationDensity', 'InsulationThickness', 'LineNo', 'PipelineReference',
  'PipingClass', 'Rating', 'OutsideDiameter', 'WallThickness', 'CorrosionAllowance', 'Weight',
  'SIF', 'BoreMm', 'Rigid']);
const SUPPORT_KEY = /^(DTXR_|CMPSUPGAP)/;
/** Layer of an add/remove: a restraint belongs to `supports`, anything else to `topology`. */
export const entityLayer = kind => (kind === 'restraint' ? 'supports' : 'topology');
/** Layer of a value key on an entity kind (restraint values are all `supports`). */
export function layerOf(kind, key) {
  if (kind === 'restraint') return 'supports';
  const leaf = String(key).split('#')[0].split('.').at(-1);
  // Step 3: the support annotations a node carries are written by the supports stage.
  if (SUPPORT_KEY.test(leaf)) return 'supports';
  if (NAME_KEYS.has(leaf)) return 'names';
  if (TOPOLOGY_KEYS.has(leaf)) return 'topology';
  if (ENGINEERING_KEYS.has(leaf) || /^(Temperature|Pressure)\d*$/.test(leaf)) return 'engineering';
  return 'other';
}

// ------------------------------------------------------------ verification
/** All refusals of a document (empty list = valid and sealed). */
export function verifyDocument(doc) {
  return verifyWith(doc, false);
}
/** justSealed: the kernel sealed `doc` itself on the line before, so its hashes hold without reading its body again. */
function verifyWith(doc, justSealed) {
  const out = [];
  const add = (code, details = {}) => out.push({code, ...details});
  if (!doc || doc.schemaVersion !== UXML_V2_SCHEMA_VERSION) {
    add(CODES.VERSION_UNKNOWN, {found: doc?.schemaVersion ?? null});
    return out;
  }
  let body = null, held = false;
  if (justSealed) held = hashesHeld.get(doc)?.id === doc.revision?.id; // not held when the seal found a shared object
  else {
    const known = hashesHeld.get(doc);
    if (known && known.id === doc.revision?.id) {
      try { body = canonicalJson(documentForId(doc)); } catch { body = null; } // a bad value: the full check refuses it
      held = body !== null && body === known.body;
    }
  }
  const seen = new Set();
  const retired = new Set(doc.retiredUids || []);
  for (const {entity, kind} of walkEntities(doc)) {
    if (seen.has(entity.uid)) add(CODES.UID_DUPLICATE, {uid: entity.uid});
    seen.add(entity.uid);
    if (retired.has(entity.uid)) add(CODES.UID_REUSED, {uid: entity.uid});
    if (!held && entity.h !== entityHash(entity, kind)) add(CODES.HASH_MISMATCH, {uid: entity.uid});
    if (!entity.xref?.psi116 && !entity.lineage) add(CODES.LINEAGE_MISSING, {uid: entity.uid});
    for (const [key, value] of Object.entries(entity.values || {})) {
      if (!value || !VALUE_SOURCES.includes(value.src)) add(CODES.PROVENANCE_MISSING, {uid: entity.uid, key});
    }
    if (kind === 'restraint' && hasDirection(entity) && !DIRECTION_FRAMES.includes(entity.frame))
      add(CODES.FRAME_MISSING, {uid: entity.uid});
  }
  if (!held) {
    body ??= canonicalJson(documentForId(doc)); // already made above when the document was known but has changed
    const expected = 'r:' + sha256Hex(body);
    if (doc.revision?.id !== expected) add(CODES.HASH_MISMATCH, {uid: 'revision'});
    else if (!out.length) hashesHeld.set(doc, {body, id: expected});
  }
  return out;
}
const hasDirection = r => Object.keys(r.values || {}).some(k => /^DirectionCosine[XYZ]/.test(k));
export function assertValid(doc) {
  return refuseProblems(doc, verifyWith(doc, false));
}
/** assertValid of a document the kernel sealed on the line before (E5a: its hashes are not computed a second time). */
const assertJustSealed = doc => refuseProblems(doc, verifyWith(doc, true));
function refuseProblems(doc, problems) {
  if (problems.length) refuse(problems[0].code, {problems: problems.slice(0, 20), count: problems.length});
  return doc;
}

// ------------------------------------------------------------ deltas
const valueKey = path => {
  const m = /^values\.(.+)$/.exec(String(path || ''));
  if (!m) refuse(CODES.DELTA_OP_UNSUPPORTED, {message: 'path ' + path});
  return m[1];
};
const same = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** `set` of a restraint's direction frame (path 'frame'); after = a DIRECTION_FRAMES name or null. */
function setFrame(item, op) {
  if (item.kind !== 'restraint') refuse(CODES.DELTA_OP_UNSUPPORTED, {message: 'frame on ' + item.kind});
  if (op.after != null && !DIRECTION_FRAMES.includes(op.after)) refuse(CODES.FRAME_MISSING, {uid: op.uid});
  if (!same(item.entity.frame ?? null, op.before)) refuse(CODES.DELTA_BEFORE_MISMATCH, {uid: op.uid, key: 'frame'});
  if (op.after == null) delete item.entity.frame; else item.entity.frame = op.after;
}

/** The index and retired uids applyOps works on (E5a: runStage keeps one for all its ops). */
const opsState = doc => ({index: indexEntities(doc), retired: new Set(doc.retiredUids || [])});
function applyOps(doc, ops, state = opsState(doc)) {
  for (const op of ops) applyOp(doc, op, state);
  doc.retiredUids = [...state.retired].sort();
}
function applyOp(doc, op, state) {
  const {index, retired} = state; // after an add or remove, state.index is the new index
  if (op.op === 'set' && op.path === 'frame') {
    const item = index.get(op.uid) || refuse(CODES.UID_UNKNOWN, {uid: op.uid});
    setFrame(item, op);
  } else if (op.op === 'set' || op.op === 'lock' || op.op === 'unlock') {
    const item = index.get(op.uid) || refuse(CODES.UID_UNKNOWN, {uid: op.uid});
    const key = valueKey(op.path);
    const values = item.entity.values || (item.entity.values = {});
    const current = values[key] ?? null;
    if (op.op === 'set') {
      if (!same(current, op.before)) refuse(CODES.DELTA_BEFORE_MISMATCH, {uid: op.uid, key});
      if (op.after == null) delete values[key]; else values[key] = clone(op.after);
      if (op.after != null && !(item.entity.fieldOrder || []).includes(key)) {
        // A new key goes after `afterKey` when the op names one that is there (E2a: today's tag order), else last.
        const order = (item.entity.fieldOrder ||= []), at = op.afterKey == null ? -1 : order.indexOf(op.afterKey);
        order.splice(at < 0 ? order.length : at + 1, 0, key);
      }
    } else {
      if (!current) refuse(CODES.UID_UNKNOWN, {uid: op.uid, key});
      if (!same(current.lock, op.before)) refuse(CODES.DELTA_BEFORE_MISMATCH, {uid: op.uid, key});
      if (op.op === 'lock') current.lock = clone(op.after); else delete current.lock;
    }
  } else if (op.op === 'add' || op.op === 'split') {
    if (index.has(op.uid)) refuse(CODES.UID_DUPLICATE, {uid: op.uid});
    if (op.restore) {
      // undo of a remove: the entity comes back with its own uid (and children)
      if (op.op !== 'add' || !retired.has(op.uid)) refuse(CODES.UID_UNKNOWN, {uid: op.uid});
      for (const e of walkEntities({pipelines: [{components: [op.entity]}]}).slice(1)) retired.delete(e.entity.uid);
      retired.delete(op.uid);
    } else {
      if (retired.has(op.uid)) refuse(CODES.UID_REUSED, {uid: op.uid});
      if (!op.entity?.lineage) refuse(CODES.LINEAGE_MISSING, {uid: op.uid});
    }
    if (op.op === 'split' && !(op.entity.lineage.from || []).includes(op.after))
      refuse(CODES.LINEAGE_MISSING, {uid: op.uid, message: 'split must come from the sibling it follows'});
    const parent = index.get(op.parent) || refuse(CODES.UID_UNKNOWN, {uid: op.parent});
    const listName = CHILDREN[parent.kind];
    if (!listName || CHILD_KIND[parent.kind] !== op.kind) refuse(CODES.DELTA_OP_UNSUPPORTED, {message: 'add ' + op.kind});
    const list = parent.entity[listName] || (parent.entity[listName] = []);
    const at = op.after == null ? 0 : list.findIndex(e => e.uid === op.after) + 1;
    if (op.after != null && at === 0) refuse(CODES.UID_UNKNOWN, {uid: op.after});
    list.splice(at, 0, {...clone(op.entity), uid: op.uid});
    state.index = indexEntities(doc);
  } else if (op.op === 'remove') {
    const item = index.get(op.uid) || refuse(CODES.UID_UNKNOWN, {uid: op.uid});
    if (item.kind === 'pipeline') refuse(CODES.DELTA_OP_UNSUPPORTED, {message: 'remove pipeline'});
    const before = {...item.entity}; delete before.h;
    if (!same(before, op.before)) refuse(CODES.DELTA_BEFORE_MISMATCH, {uid: op.uid});
    item.list.splice(item.index, 1);
    for (const e of walkEntities({pipelines: [{components: [item.entity]}]}).slice(1)) retired.add(e.entity.uid);
    retired.add(op.uid);
    state.index = indexEntities(doc);
  } else {
    refuse(CODES.DELTA_OP_UNSUPPORTED, {message: String(op.op)});
  }
}

/** apply(base, delta) -> next revision; refuses unless it hashes to delta.result. */
export function applyDelta(base, delta) {
  assertValid(base);
  if (delta?.schema !== UXML_DELTA_SCHEMA) refuse(CODES.VERSION_UNKNOWN, {found: delta?.schema});
  if (delta.base !== base.revision.id) refuse(CODES.DELTA_BASE_MISMATCH, {base: delta.base, found: base.revision.id});
  const next = clone(base);
  applyOps(next, delta.ops);
  next.revision = {...clone(delta.revision), parents: [base.revision.id]};
  sealDocument(next);
  assertJustSealed(next);
  if (next.revision.id !== delta.result) refuse(CODES.DELTA_RESULT_MISMATCH, {expected: delta.result, found: next.revision.id});
  return next;
}

/**
 * Undo: the reversed delta, applied to `resultDoc` (the revision `delta` produced).
 * It makes a NEW revision (stage 'undo', parent = resultDoc) whose pipelines equal the
 * base's again; added uids stay retired, removed uids are restored (undo only).
 */
export function undoDelta(resultDoc, delta) {
  assertValid(resultDoc);
  if (delta.result !== resultDoc.revision.id) refuse(CODES.DELTA_BASE_MISMATCH, {base: delta.result, found: resultDoc.revision.id});
  const ops = [...delta.ops].reverse().map(op => {
    if (op.op === 'set') return {...op, before: op.after, after: op.before};
    if (op.op === 'lock') return {...op, op: 'unlock', before: op.after, after: null};
    if (op.op === 'unlock') return {...op, op: 'lock', before: null, after: op.before};
    if (op.op === 'add' || op.op === 'split') {
      const before = clone(op.entity); before.uid = op.uid; delete before.h;
      return {op: 'remove', uid: op.uid, parent: op.parent, after: op.after, kind: op.kind, before: null, undo: true};
    }
    if (op.op === 'remove') return {op: 'add', uid: op.uid, parent: op.parent, after: op.after, kind: op.kind, entity: op.before, restore: true};
    return refuse(CODES.DELTA_OP_UNSUPPORTED, {message: String(op.op)});
  });
  const work = clone(resultDoc);
  for (const op of ops) {
    if (op.op === 'remove') {
      const item = indexEntities(work).get(op.uid);
      op.before = clone(item.entity); delete op.before.h;
    }
    applyOps(work, [op]);
  }
  const revision = {...clone(resultDoc.revision), seq: (resultDoc.revision.seq || 0) + 1,
    parents: [resultDoc.revision.id], stage: 'undo', reverses: delta.result};
  delete revision.id;
  work.revision = clone(revision);
  sealDocument(work);
  const undo = {schema: UXML_DELTA_SCHEMA, base: resultDoc.revision.id, result: work.revision.id,
    stage: 'undo', rulesVersion: delta.rulesVersion, revision, ops};
  return {uxml: applyDelta(resultDoc, undo), delta: undo};
}

// ------------------------------------------------------------ stages
/**
 * A stage: {id, rulesVersion, reads:[layer], writes:[layer], run(doc, inputs, settings) -> {ops, diagnostics}}.
 * `run` must be pure. Ops: set {uid, path:'values.<key>', after:{v,text?,unit?,src,rule?}},
 * add|split {parent, after, kind, entity (with lineage), uid}, remove {uid}, lock|unlock {uid, path, after}.
 * The kernel fills `before`, stamps `rev`, drops writes to locked values (conflict), and
 * refuses undeclared layers and nondeterminism.
 */
export function runStage(stage, base, inputs = {}, settings = {}, {producer = {tool: 'xcu-uxml', version: '2.0.0'}, inputHashes = []} = {}) {
  assertValid(base);
  const first = stage.run(clone(base), inputs, settings) || {};
  const second = stage.run(clone(base), inputs, settings) || {};
  if (canonicalJson(first.ops || []) !== canonicalJson(second.ops || []))
    refuse(CODES.STAGE_NONDETERMINISTIC, {stage: stage.id});
  const seq = (base.revision.seq || 0) + 1;
  const conflicts = [];
  const ops = [];
  const declared = new Set(stage.writes || []);
  const work = clone(base);
  let state = null; // E5a: one index for all the ops (rebuilt after an add or remove), made when the first op needs it
  const indexOf = () => (state ||= opsState(work)).index;
  for (const raw of first.ops || []) {
    const op = clone(raw);
    if (op.op === 'set' && op.path === 'frame') {
      const item = indexOf().get(op.uid) || refuse(CODES.UID_UNKNOWN, {uid: op.uid});
      if (!declared.has('supports')) refuse(CODES.LAYER_UNDECLARED_WRITE, {stage: stage.id, uid: op.uid, key: 'frame', layer: 'supports'});
      op.before = item.entity.frame ?? null;
    } else if (op.op === 'set' || op.op === 'lock' || op.op === 'unlock') {
      const item = indexOf().get(op.uid) || refuse(CODES.UID_UNKNOWN, {uid: op.uid});
      const key = valueKey(op.path);
      const layer = layerOf(item.kind, key);
      if (!declared.has(layer)) refuse(CODES.LAYER_UNDECLARED_WRITE, {stage: stage.id, uid: op.uid, key, layer});
      const current = item.entity.values?.[key] ?? null;
      if (op.op === 'set') {
        if (current?.lock) { conflicts.push({code: CODES.LOCKED_VALUE, uid: op.uid, key, lock: current.lock}); continue; }
        op.before = current;
        if (op.after != null) {
          if (!VALUE_SOURCES.includes(op.after.src)) refuse(CODES.PROVENANCE_MISSING, {uid: op.uid, key});
          op.after = {...op.after, rev: seq};
          if (current?.lock) op.after.lock = current.lock;
        }
      } else {
        op.before = current?.lock ?? null;
        if (op.op === 'lock') op.after = {...op.after, rev: seq};
      }
    } else if (op.op === 'add' || op.op === 'split') {
      const layer = op.op === 'add' ? entityLayer(op.kind) : 'topology';
      if (!declared.has(layer)) refuse(CODES.LAYER_UNDECLARED_WRITE, {stage: stage.id, op: op.op, layer});
      if (!op.entity?.lineage) refuse(CODES.LINEAGE_MISSING, {uid: op.uid});
      op.entity = clone(op.entity);
      delete op.entity.h;
      for (const value of Object.values(op.entity.values || {})) {
        if (!VALUE_SOURCES.includes(value?.src)) refuse(CODES.PROVENANCE_MISSING, {uid: op.uid});
        value.rev = seq;
      }
    } else if (op.op === 'remove') {
      const item = indexOf().get(op.uid) || refuse(CODES.UID_UNKNOWN, {uid: op.uid});
      const layer = entityLayer(item.kind);
      if (!declared.has(layer)) refuse(CODES.LAYER_UNDECLARED_WRITE, {stage: stage.id, op: 'remove', layer});
      const before = clone(item.entity); delete before.h;
      Object.assign(op, {before, parent: item.parent?.uid ?? null,
        after: item.index > 0 ? item.list[item.index - 1].uid : null, kind: item.kind});
    } else {
      refuse(CODES.DELTA_OP_UNSUPPORTED, {message: String(op.op)});
    }
    indexOf();
    applyOp(work, op, state);
    ops.push(op);
  }
  if (ops.length) work.retiredUids = [...state.retired].sort(); // as applyOps writes it after each op
  const revision = {
    seq, parents: [base.revision.id], stage: stage.id, producer,
    inputs: inputHashes, settingsSha256: sha256Hex(canonicalJson(settings)),
    rulesVersion: stage.rulesVersion || '',
  };
  work.revision = clone(revision);
  sealDocument(work);
  assertJustSealed(work);
  const delta = {schema: UXML_DELTA_SCHEMA, base: base.revision.id, result: work.revision.id,
    stage: stage.id, rulesVersion: revision.rulesVersion, revision, ops};
  const check = applyDelta(base, delta);
  if (check.revision.id !== work.revision.id) refuse(CODES.DELTA_RESULT_MISMATCH, {stage: stage.id});
  return {uxml: work, delta, diagnostics: first.diagnostics || [], refusals: conflicts};
}

/** Value helper for stages: {v, text?, unit?, src, rule?}. */
export const makeValue = (v, src, extra = {}) => ({v, src, ...extra});
