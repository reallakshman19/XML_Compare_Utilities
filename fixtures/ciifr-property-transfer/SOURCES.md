# Sources of the CIIFR property-transfer fixtures

The files in this folder are kept byte for byte (`.gitattributes`: `* -text`). A file's git blob id must equal the id at its source.

| File | Source | Git blob | SHA-256 | Holds |
|---|---|---|---|---|
| `RMS-BLOW-1.step10.cii` | added with CIIFR M1 (17894fed) | | | the public RMS-BLOW-1 benchmark |
| `1001-P.cii` | reallakshman19/3D_Converters main a4de4d87, `Benchmarks/INPUT XML to CII 2019/1001/1001-P - COPY[BenchMark].CII` | 6ee776c62632cf4058a9373abd966987d7eaf0cf | 1bbe8a3011b79f86959d393e4d1d833f4cc1f0b35fca66aeba69196bf5660cfe | CAESAR II 11 (CII v11), CRLF, 22 elements; 4 equipment records (nodes 10, 180, 230, 110); 3 hangers (nodes 50, 130, 120); no nozzle |
| `1001-P.input.xml` | the same folder, `1001-P - COPY_INPUT.XML` | 4a03a05709a9b8424d2649da9144d7b4f1685cad | e1f21d51f12cfbdd5a574db483d0874f41a9e5d42521346c89cfbea1c011a120 | CAESAR II's Input XML of the same model; it names the hanger fields; it has no equipment element |

1001-P was copied on the Owner's word of 17 Dec 2026 ("Yes, copy 1001-P"), for the nozzle and equipment write (concept note §13.9). The test `tests/ciifr-fixture-1001p.test.mjs` pins both files.
