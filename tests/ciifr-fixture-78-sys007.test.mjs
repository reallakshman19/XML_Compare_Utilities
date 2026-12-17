// CIIFR fixture 78-SYS_007 (CAESAR II 11; the 3D_Converters benchmark of system 78-SYS_007, saved on the Owner's word of
// 17 Dec 2026 with the client prefix removed from its name): the file is pinned, it holds no client prefix and no user name, and the readers that exist today
// find in it the 2 nozzles, 2 equipment records and 2 hangers its raw lines hold. Expected values come from the raw lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readAuxRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { readMiscelRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/miscel-records.js';
import { readCiiForMap } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';

const root = new URL('../', import.meta.url);
const BYTES = readFileSync(new URL('fixtures/ciifr-property-transfer/78-SYS_007.cii', root));
const CII = BYTES.toString('latin1');
const lines = CII.split('\r\n');
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const gitBlob = (b) => createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + b.length + '\0'), b])).digest('hex');
const numbers = (l) => l.trim().split(/\s+/).map(Number);

test('78-SYS_007: pinned (git blob and SHA-256 as SOURCES.md lists); CRLF as CAESAR II wrote it', () => {
  assert.equal(gitBlob(BYTES), '81e8790a9bb1049478793eef2840ba12366a1ef3');
  assert.equal(sha256(BYTES), '8cedeb35acfb0ccfdc0451609657a4952ccbc1b2c37711dfac817821d707e63c');
  assert.equal(BYTES.length, 162038);
  assert.ok(!/(^|[^\r])\n/.test(CII));
});

test('78-SYS_007: no client prefix anywhere, and the header names no user (the one edit from the source)', () => {
  assert.equal(/\x41ML/i.test(CII), false);   // the client prefix (spelled by code so this test file does not name it)
  const user = lines.find((l) => /^\s*UserName:/.test(l));
  assert.match(user, /^\s*UserName:\s*$/);
  assert.equal(user.length, 77, 'the line keeps its width');
});

test('78-SYS_007: 2 equipment records (nodes 5810, 6030) with the measured pattern', () => {
  const r = readAuxRecords(CII, 'EQUIPMNT');
  assert.equal(r.state, 'READ');
  assert.equal(r.recordCount, 2);
  const e = lines.findIndex((l) => l.startsWith('#$ EQUIPMNT'));
  assert.deepEqual(numbers(lines[e + 1]), [6030, 8000, 12200, 8000, 16000, 16600]);
  assert.deepEqual(numbers(lines[e + 7]), [5810, 8000, 12200, 8000, 16000, 16600]);
  assert.deepEqual([...r.byElement.values()].map((x) => x.values[0]).sort(), [5810, 6030]);
});

test('78-SYS_007: 2 nozzles (API 650: tank node, type 1, OD 406.4, wall 4.7752 ...) and 2 hangers in MISCEL_1', () => {
  const m = readMiscelRecords(CII);
  assert.equal(m.state, 'READ');
  assert.deepEqual([m.version, m.nozzleCount, m.hangerCount], [11, 2, 2]);
  assert.deepEqual([...m.nozzles.keys()].sort(), ['5810', '6030']);
  const n = m.nozzles.get('6030')[0].values;
  // CAESAR II's Input XML of this model names them: TANK_NODE 6040, NOZ_OD 406.4, NOZ_WT 4.7752, TANK_OD 22022, TANK_WT 11,
  // REINFORCE 1, NOZ_HEIGHT 700, FLUID_HEIGHT 8700, DELTAT 34, EMOD 204060000 (SOURCES.md).
  assert.deepEqual([n[0], n[1], n[2], n[3], n[4], n[5], n[7], n[8], n[9], n[13], n[14]], [6040, 1, 406.4, 4.7752, 22022, 11, 1, 700, 8700, 34, 204060000]);
  assert.deepEqual([...m.hangerNodes].sort(), ['5730', '5950']);
});

test('78-SYS_007: the map refuses it today (the engine\'s geometry reader finds a signed vector cycle conflict at nodes 440/450)', () => {
  assert.throws(() => readCiiForMap({ text: CII, sha256: sha256(BYTES), side: 'SOURCE', name: '78-SYS_007.cii' }),
    (e) => e.code === 'CII_SIGNED_VECTOR_CYCLE_CONFLICT');
});
