# Sources of the CIIFR property-transfer fixtures

The files in this folder are kept byte for byte (`.gitattributes`: `* -text`). A file's git blob id must equal the id at its source.

| File | Source | Git blob | SHA-256 | Holds |
|---|---|---|---|---|
| `RMS-BLOW-1.step10.cii` | added with CIIFR M1 (17894fed) | | | the public RMS-BLOW-1 benchmark |
| `1001-P.cii` | reallakshman19/3D_Converters main a4de4d87, `Benchmarks/INPUT XML to CII 2019/1001/1001-P - COPY[BenchMark].CII` | 6ee776c62632cf4058a9373abd966987d7eaf0cf | 1bbe8a3011b79f86959d393e4d1d833f4cc1f0b35fca66aeba69196bf5660cfe | CAESAR II 11 (CII v11), CRLF, 22 elements; 4 equipment records (nodes 10, 180, 230, 110); 3 hangers (nodes 50, 130, 120); no nozzle |
| `1001-P.input.xml` | the same folder, `1001-P - COPY_INPUT.XML` | 4a03a05709a9b8424d2649da9144d7b4f1685cad | e1f21d51f12cfbdd5a574db483d0874f41a9e5d42521346c89cfbea1c011a120 | CAESAR II's Input XML of the same model; it names the hanger fields; it has no equipment element |
| `78-SYS_007.cii` | reallakshman19/3D_Converters main a4de4d87, `Benchmarks/INPUT XML to CII 2019/7/`, the benchmark CII of system 78-SYS_007 (the client prefix removed from its name on the Owner's word of 17 Dec 2026) | source 8bec33bf0d0244510a1931fc85644ef437ea9f2d; this file 81e8790a9bb1049478793eef2840ba12366a1ef3 | 8cedeb35acfb0ccfdc0451609657a4952ccbc1b2c37711dfac817821d707e63c | CAESAR II 11 (CII v11), CRLF, 108 elements; 2 nozzles (nodes 6030, 5810), 2 equipment records (nodes 6030, 5810), 2 hangers (nodes 5950, 5730). One edit: the header's UserName value (a person's name) is replaced by spaces of the same length; every other byte equals the source |

1001-P was copied on the Owner's word of 17 Dec 2026 ("Yes, copy 1001-P"), for the nozzle and equipment write (concept note §13.9). The test `tests/ciifr-fixture-1001p.test.mjs` pins both files.

78-SYS_007 was saved on the Owner's word of 17 Dec 2026, with the client prefix removed from its name, for the nozzle write. Its CAESAR II Input XML
is NOT copied (its job path names the client, the project and a user). From that XML, only CAESAR II's own field names of the
two `API650_NOZZLE` records are recorded here, for the nozzle values: NOZZLE_NODE, TANK_NODE, NOZ_OD, NOZ_WT, TANK_OD, TANK_WT,
REINFORCE, NOZ_HEIGHT, FLUID_HEIGHT, FLUID_SG, THERM_EXP_COEFF, DELTAT, EMOD. The test `tests/ciifr-fixture-78-sys007.test.mjs`
pins the file.
