// CIIFR fixture 1001-P (CAESAR II 11, copied byte for byte from 3D_Converters, Owner's word 17 Dec 2026): the file is
// pinned, and the readers that exist today find in it what its raw text holds. Expected values come from the CII lines
// and the Input XML read by plain splits, not from the readers. Concept note §13.9 (nozzle and equipment write).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readAuxRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/aux-records.js';
import { readMiscelRecords } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/miscel-records.js';
import { readCiiForMap } from '../tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/map.js';

const root = new URL('../', import.meta.url);
const raw = (path) => readFileSync(new URL(path, root));
const CII_BYTES = raw('fixtures/ciifr-property-transfer/1001-P.cii');
const XML_BYTES = raw('fixtures/ciifr-property-transfer/1001-P.input.xml');
const CII = CII_BYTES.toString('latin1');
const XML = XML_BYTES.toString('latin1');
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const gitBlob = (b) => createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + b.length + '\0'), b])).digest('hex');
const lines = CII.split('\r\n');
const section = (name) => lines.findIndex((l) => l.startsWith('#$ ' + name));
const numbers = (l) => l.trim().split(/\s+/).map(Number);

test('1001-P: both files are byte-equal to their 3D_Converters source (git blob ids and SHA-256 as SOURCES.md lists)', () => {
  assert.equal(gitBlob(CII_BYTES), '6ee776c62632cf4058a9373abd966987d7eaf0cf');
  assert.equal(sha256(CII_BYTES), '1bbe8a3011b79f86959d393e4d1d833f4cc1f0b35fca66aeba69196bf5660cfe');
  assert.equal(gitBlob(XML_BYTES), '4a03a05709a9b8424d2649da9144d7b4f1685cad');
  assert.equal(sha256(XML_BYTES), 'e1f21d51f12cfbdd5a574db483d0874f41a9e5d42521346c89cfbea1c011a120');
  assert.equal(CII_BYTES.length, 42129);
  assert.ok(!/(^|[^\r])\n/.test(CII), 'every CII line ends in CRLF, as CAESAR II wrote it');
});

test('1001-P: CII v11; CONTROL says 22 elements and 4 equipment records; the header names no project, client or analyst', () => {
  assert.deepEqual(numbers(lines[1]), [5, 11, 1256]);
  for (const k of ['PROJECT', 'CLIENT ', 'ANALYST']) assert.match(lines.find((l) => l.includes(k + ':')), new RegExp(k + ':\\s*$'));
  const c = section('CONTROL');
  assert.equal(numbers(lines[c + 1])[0], 22);
  assert.deepEqual(numbers(lines[c + 4]), [4]);
});

test('1001-P: the equipment reader finds the 4 records the EQUIPMNT section holds, by node, at an end of their element', () => {
  const e = section('EQUIPMNT');
  // 6 rows per record (6, 6, 5, 6, 6, 5 numbers = 34 values); value 1 is the node.
  const blocks = [0, 1, 2, 3].map((k) => lines.slice(e + 1 + 6 * k, e + 7 + 6 * k).flatMap(numbers));
  assert.deepEqual(blocks.map((b) => b.length), [34, 34, 34, 34]);
  assert.deepEqual(blocks.map((b) => b[0]), [10, 180, 230, 110]);
  const r = readAuxRecords(CII, 'EQUIPMNT');
  assert.equal(r.state, 'READ');
  assert.equal(r.recordCount, 4);
  const got = [...r.byElement.entries()].map(([el, x]) => [el, x.from, x.to, x.pointer, x.values[0]]);
  assert.deepEqual(got, [[1, '10', '20', 1, 10], [10, '100', '110', 4, 110], [17, '170', '180', 2, 180], [22, '220', '230', 3, 230]]);
  for (const x of r.byElement.values()) assert.deepEqual(x.values.slice(0, 34), blocks[x.pointer - 1]);
});

test('1001-P: the MISCEL_1 reader finds 3 hangers and no nozzle, as the Input XML says', () => {
  const m = readMiscelRecords(CII);
  assert.equal(m.state, 'READ');
  assert.deepEqual([m.version, m.nozzleCount, m.hangerCount], [11, 0, 3]);
  const xmlHangers = [...XML.matchAll(/<HANGER NODE="([0-9.]+)"/g)].map((x) => String(Number(x[1])));
  assert.deepEqual([...m.hangerNodes].sort(), [...xmlHangers].sort());
  assert.deepEqual([...xmlHangers].sort(), ['120', '130', '50']);
  assert.match(XML, /NUMNOZ="0"/);
  assert.equal(/<EQUIP/i.test(XML), false, 'the Input XML has no equipment element, so it names no equipment field');
});

test('1001-P: the map refuses it today, because its UNITS section names no unit system (the engine needs "SI (mm)")', () => {
  // Its UNITS labels say mm, N and Kg, but the unit-system name row is blank and the pressure factors differ from the
  // "SI (mm)" files (EF-05, BM2). The engine's geometry reader fails closed on that; changing it is an engine rule.
  const u = section('UNITS');
  assert.equal(lines[u + 5].trim(), '');
  assert.equal(lines[u + 7].trim(), 'mm.');
  assert.equal(lines.slice(u, u + 8).some((l) => /\bSI\s*\(mm\)/i.test(l)), false);
  assert.throws(() => readCiiForMap({ text: CII, sha256: sha256(CII_BYTES), side: 'SOURCE', name: '1001-P.cii' }),
    (e) => e.code === 'UNSUPPORTED_OR_MISSING_CII_NATIVE_MM_UNITS');
});
