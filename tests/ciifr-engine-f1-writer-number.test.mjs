// CIIFR engine fix F1 (concept note §13.14): the writers' number print (formatCiiWriterSig6) prints CAESAR II's own E-format
// when its 6 decimals would not read back (BM2's fluid density 1.099000E-04 was printed 0.000110 and every Process transfer
// on BM2 was refused by the after-write check), only where those checks would refuse the 6-decimal token: every token they
// accepted before stays the same; a negative value keeps its token. Writer 1C's own after-write check mirrors the print (SIF).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { formatCiiWriterSig6 } from '../tabs/cii-workspace/cii-workspace-target-writer.js';
import { readCiiForMap, mapCiiPair } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';
import { runTransfer } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/transfer.js';
import { intakeCiiWorkspaceDocument } from '../tabs/cii-workspace/cii-workspace-intake.js';
import { formatLike } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/record-writer.js';
import { createCiiPhysicalFile } from '../tabs/cii-workspace/cii-workspace-physical-file.js';
import { extractCiiWriter1CSifEvidence } from '../tabs/cii-workspace/cii-workspace-writer1c-sif-custody.js';
import { CII_WRITER_1C_SIF_IN_PLANE_POLICY } from '../tabs/cii-workspace/cii-workspace-writer1c-sif.js';
import { applyCiiTargetWriter1C } from '../tabs/cii-workspace/cii-workspace-target-writer-1c.js';
import { validateCiiWriter1CRoundTrip } from '../tabs/cii-workspace/cii-workspace-writer1c-validation.js';
import { CII_WRITER_1C_SIF_CONTEXT_AUTHORITY } from '../tabs/cii-workspace/cii-workspace-transfer-policy.js';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'latin1');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bytes = (t) => new Uint8Array(Buffer.from(t, 'latin1'));

// The print before F1, kept here to prove that every token that read back then is printed the same now.
function exponentialBefore(value) {
  const [mantissa, rawExponent] = Number(value).toExponential(6).toUpperCase().split('E');
  const exponent = Number(rawExponent);
  return `${mantissa}E${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
}
function sig6Before(value) {
  const number = Number(value), absolute = Math.abs(number);
  if (absolute < 1e-12) return '0.000000';
  if (absolute >= 1e9 || absolute < 1e-6) return exponentialBefore(number);
  if (absolute < 1.0) return number.toFixed(6);
  return number.toFixed(Math.max(1, 6 - String(Math.trunc(absolute)).length));
}
// The writers' after-write checks (sameNumber): within 1e-9, or within a 1e-12 share of the number.
const acceptedBefore = (token, v) => Math.abs(Number(token) - v) <= Math.max(1e-9, Math.max(Math.abs(Number(token)), Math.abs(v)) * 1e-12);
// A fixed spread of values: decades from 1e-13 to 1e12, each with short and long mantissas, both signs, and the public files' own.
function values() {
  const out = [0, 1e-13, 9999.99, -9999.99, 0.0001, 0.01, 0.1, 150, 1234.567, 0.0001099, 0.00000103, 22905, 5e-7, 1e9, 999999.5,
    // accepted before within the checks' 1e-9 (review round 1, M1), rounding carries, and SIF-like values
    0.005505999, 0.00002000001, 0.0001230001, -0.00002000001, 0.9999995, 999999.95, 999999999.5, 1.234567, 2.3456789];
  const mantissas = [1, 1.5, 1.099, 2.0202, 3.14159, 1.2345678, 9.999999, 7.25, 4.0000001];
  for (let e = -13; e <= 12; e += 1) for (const m of mantissas) { out.push(Number((m * 10 ** e).toPrecision(8))); out.push(-Number((m * 10 ** e).toPrecision(8))); }
  return out;
}

test('every token the after-write checks accepted before F1 is printed the same; the rest is exact E-format (positive) or as before', () => {
  let same = 0, fallback = 0, tolerated = 0;
  for (const v of values()) {
    const before = sig6Before(v), now = formatCiiWriterSig6(v);
    // Below 1e-12 prints 0, as before.
    if (acceptedBefore(before, v) || v <= 0 || Math.abs(v) < 1e-12) {
      assert.equal(now, before, 'unchanged ' + v); same += 1;
      if (v > 0 && Number(before) !== v && acceptedBefore(before, v)) tolerated += 1;
      continue;
    }
    if (Number(exponentialBefore(v)) === v) { assert.equal(now, exponentialBefore(v), 'E-format ' + v); assert.equal(Number(now), v); fallback += 1; }
    else assert.equal(now, before, 'not exact in E-format either: as before ' + v);
    assert.ok(now.length <= 12, 'leaves a space in a 13-column field: ' + now);
  }
  assert.ok(same > 300 && fallback >= 25 && tolerated >= 3, same + ' same, ' + fallback + ' now exact, ' + tolerated + ' within the tolerance');
});

test('the cases of the public files and the edges', () => {
  assert.equal(formatCiiWriterSig6(0.0001099), '1.099000E-04');      // BM2 source fluid density, as CAESAR II wrote it
  assert.equal(formatCiiWriterSig6(0.00000103), '1.030000E-06');     // BM2 source fluid density
  assert.equal(formatCiiWriterSig6(1234.567), '1.234567E+03');       // 7 digits: refused before, now exact
  assert.equal(formatCiiWriterSig6(0.0001), '0.000100');             // read back before: unchanged
  assert.equal(formatCiiWriterSig6(150), '150.000');
  assert.equal(formatCiiWriterSig6(9999.99), '9999.99');
  assert.equal(formatCiiWriterSig6(0), '0.000000');
  assert.equal(formatCiiWriterSig6(-0.0001099), '-0.000110');       // negative: as before, so the after-write check refuses it
  assert.equal(formatCiiWriterSig6(0.000123456789), '0.000123');     // E-format is not exact either: as before (refused)
  assert.equal(formatCiiWriterSig6(0.005505999), '0.005506');        // accepted before within 1e-9: the same bytes (M1)
  assert.equal(formatCiiWriterSig6(0.00002000001), '0.000020');      // as above
  assert.equal(formatCiiWriterSig6(-0.00002000001), '-0.000020');    // negative, accepted before: as before
  assert.equal(formatCiiWriterSig6(1.234567), '1.234567E+00');       // a SIF-like value: refused before, now exact
  assert.throws(() => formatCiiWriterSig6(Number.NaN), /CII_WRITER_NONFINITE_VALUE/);
});

test('BM2 source -> step10: the Process family is written and proved; the fluid densities read back exactly', async () => {
  const st = text('fixtures/uxml-v2-transfer/BM2/source.cii'), tt = text('fixtures/uxml-v2-transfer/BM2-on/step10.cii');
  const sb = bytes(st), tb = bytes(tt);
  const S = readCiiForMap({ text: st, name: 's.cii', sha256: sha(sb), side: 'SOURCE' }), T = readCiiForMap({ text: tt, name: 't.cii', sha256: sha(tb), side: 'TARGET' });
  const map = mapCiiPair(S, T, {}, { createdAt: 'T' });
  const result = await runTransfer({ map, source: { bytes: sb, name: 's.cii' }, target: { bytes: tb, name: 't.cii' } }, { families: ['Process'] }, { createdAt: 'T' });
  assert.equal(result.written, true, JSON.stringify(result.blockers || []).slice(0, 300));
  assert.equal(result.proof.ok, true, JSON.stringify(result.proof.checks.filter((c) => !c.ok)).slice(0, 300));
  const fluid = result.audit.changes.filter((c) => /fluid/i.test(c.property || c.field || ''));
  assert.ok(fluid.length >= 100, 'fluid density fields written: ' + fluid.length);
  const eTokens = fluid.filter((c) => /E/.test(c.after));
  assert.ok(eTokens.length >= 90, 'fluid densities written in E-format: ' + eTokens.length);
  assert.ok(eTokens.every((c) => /^ +\d\.\d{6}E-0[46]$/.test(c.after)), 'E-format with a space before it: ' + eTokens.slice(0, 2).map((c) => JSON.stringify(c.after)));
  const before = (await intakeCiiWorkspaceDocument(sb, 's.cii', { side: 'SOURCE' })).parsed.elements;
  const after = (await intakeCiiWorkspaceDocument(result.bytes, 'n.cii', { side: 'TARGET' })).parsed.elements;
  const written = new Set(after.map((e) => e.fluidDensity));
  const sourceValues = new Set(before.map((e) => e.fluidDensity));
  assert.ok(fluid.every((c) => sourceValues.has(Number(c.after))), 'every written token reads back as a SOURCE fluid density');
  for (const v of [0.0001099, 0.00000103]) assert.ok(before.some((e) => e.fluidDensity === v) && written.has(v), 'read back exactly: ' + v);
});

test('a record field (M3b) keeps its own style: a fixed field still refuses what its 6 significant digits cannot hold', () => {
  assert.equal(formatLike('     0.000000', 0.0001099), null);                // F1 would print E-format: refused here, as before
  assert.equal(formatLike('     0.000000', 1234.567), null);
  assert.equal(formatLike('     0.000000', 7.11), '      7.11000');            // as before
  assert.equal(formatLike('     0.000000', 1e-7), ' 1.000000E-07');           // E-format below 1e-6 was printed before: as before
  assert.equal(formatLike('   3.778222E+01', 0.0001099), '   1.099000E-04');  // an E field takes its own style, as before
});

// Writer 1C (SIF): the writer and its own after-write check print the same, so a SIF value 6 significant digits cannot hold is
// written exactly and passes (review round 1, M2). Built as in tests/cii-workspace-writer1c-sif-phase2b.test.js.
test('Writer 1C writes a SIF value of 1.234567 exactly and its own after-write check passes', () => {
  const widths = [15, 13, 13, 13, 13, 13];
  const row = (vs) => vs.map((v, i) => String(v ?? '').padStart(widths[i], ' ')).join('');
  const element = Array.from({ length: 15 }, () => row([0, 0, 0, 0, 0, 0]));
  element[0] = row([10, 20, 0, 0, 1000, 273]); element[13] = row([0, 0, 0, 0, 1, 0]);
  const sif = Array.from({ length: 10 }, () => row([0, 0, 0, 0, 0, 0])); sif[0] = row([100, 5, 1.25, 1.5, 0, 0]);
  const raw = ['#$ VERSION', row([5, 11, 1256, 0, 0, 0]), '#$ CONTROL', row([1, 0, 0, 0, 0, 0]), row([0, 0, 0, 0, 0, 0]),
    row([0, 0, 0, 0, 1, 0]), row([0, 0, 0, 0, 0, 0]), '#$ ELEMENTS', ...element, '#$ SIF&TEES', ...sif].join('\r\n');
  const parsedModel = Object.freeze({ nodes: { 10: {}, 20: {} }, elements: Object.freeze([Object.freeze({ index: 0, from: 10, to: 20 })]) });
  const doc = (b) => {
    const physicalFile = createCiiPhysicalFile(b);
    return Object.freeze({ writer1CByteEligible: true, physicalFile, parsed: parsedModel,
      sifWriter1CEvidence: extractCiiWriter1CSifEvidence(physicalFile.text, parsedModel, { physicalFile }),
      nodeNames: Object.freeze({}), auxiliaryEvidence: Object.freeze({}), hangerEvidence: Object.freeze({}) });
  };
  const before = doc(new TextEncoder().encode(raw));
  const binding = before.sifWriter1CEvidence.byParsedElementIndex['0']; const slot = before.sifWriter1CEvidence.byPointer[String(binding.pointer)].slots[1];
  const op = Object.freeze({ operationId: 'SIF-F1', family: 'SIF_TEE', property: 'SIF/Tee slot 1 In-Plane SIF (ii)', action: 'COPY',
    status: 'PREVIEW_READY', scopeDecision: 'APPLY', policyAuthority: CII_WRITER_1C_SIF_IN_PLANE_POLICY,
    sourceEvidence: Object.freeze({ identity: 'SOURCE-E', authority: 'CII_V11_SIF_TEE_ITEM3_ITEM4_EXACT_PHYSICAL_CUSTODY' }),
    targetEvidence: Object.freeze({ identity: 'TARGET-E' }), before: slot.ii.numericValue, proposed: 1.234567,
    matchAuthority: Object.freeze({ status: 'REVIEWED', correspondenceId: 'SIF-F1' }),
    sifContext: Object.freeze({ status: 'QUALIFIED', authority: CII_WRITER_1C_SIF_CONTEXT_AUTHORITY, sourceCode: 'ASME B31.3-2018', targetCode: 'ASME B31.3-2018' }),
    sifField: Object.freeze({ slot: 1, item: 3, fieldKey: 'ii', sourceParsedElementIndex: 0, targetParsedElementIndex: 0,
      sourcePointer: binding.pointer, targetPointer: binding.pointer, sourceNode: slot.node, targetNode: slot.node,
      sourceType: slot.type, targetType: slot.type, nodeMappingQualified: true, sourceNeutralVersion: 11, targetNeutralVersion: 11,
      sourceSpan: slot.ii, targetSpan: slot.ii }) });
  const plan = Object.freeze({ status: 'PREVIEW_READY', blockers: Object.freeze([]), operations: Object.freeze([op]), transferScope: Object.freeze({ status: 'BOUND' }) });
  const writer = applyCiiTargetWriter1C({ targetDocument: before, transferPlan: plan });
  assert.equal(writer.mutationCount, 1);
  const after = doc(writer.bytes);
  assert.equal(after.sifWriter1CEvidence.byPointer[String(binding.pointer)].slots[1].ii.numericValue, 1.234567);
  assert.match(after.physicalFile.text, / 1\.234567E\+00/);
  const validation = validateCiiWriter1CRoundTrip(before, after, plan, writer);
  assert.equal(validation.status, 'PASS');
});
