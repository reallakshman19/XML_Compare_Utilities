# EF-05 transfer by node id (T2, Owner 22 Nov 2026)

Step 10 (3D_Converters main fed7783d, the XML to CII tab, output "both", "Engine reads UXML" on) for `Benchmarks/EF-05-PRO.TEST.xml`. EF-05 is a public test model (Owner, 16 Nov). Used by `prototypes/u2d-cii-source/tests/test_u2d_by_id.py`, `tests/uxml-v2-transfer-in-app.test.mjs` and "Use the EF-05 sample by node id" in review page section 5.

| File | What it is | SHA-256 of the bytes |
|---|---|---|
| `enriched.xml` | The Enriched XML step 10 delivered (the sidecar's `enriched.sha256`). | `2de2caeede87fb0876c38374b8699e08e7efd41f6a81f4a389a30f266075dfa0` |
| `step10.cii` | Step 10's CII for the same run (the sidecar's `cii.sha256`). | `f514e02409d8ddfc5c1cc7334d9525a0262a36d390680e4efe4b44f63c944808` |
| `step10.cii.sidecar.json` | The CII sidecar as the page downloads it (regenerated for S-fix step 3, see below) (`JSON.stringify(sidecar)` since D2; see below). | `fe099b4b3e1f2680a7970bab375df81b5cf66d93442b7ad887956815224a3784` |
| `shared-points.cii` | `step10.cii` with the wall thickness (element from end) and insulation (to end) set on every element end at the 45 points where today's transfer refuses (`U2D_NODE_AMBIGUOUS`: several XML records at one point), one value per node id (5.00, 5.01, ...). Made by `edit_shared_points` in `test_u2d_by_id.py`, which checks the file. | `1a793fadf2e61c60e1ccc0bf1535083fae7a54c8492286806870f199a32ac6de` |
| `roundtrip.json` | T4 step 2: the round trip `tests/uxml-v2-step10-roundtrip.test.mjs` runs (step 10 -> CAESAR II edits -> transfer -> step 10 -> transfer): the XML step 10 first runs on, the edit set, and the expected counts of both transfers (the second: 0 edits, 0 support changes) and every difference allowed between the edited CII and step 10's second CII, with its reason. | `33bfcd51200d8497a2d541d1b16086130d5782f6b11c208f7ad741f30d132369` |

Expected in section 5 (CII weights in N): without the sidecar 0 values transferred and `U2D_NODE_AMBIGUOUS 45`; with it 112 values on 84 node ids, no `U2D_NODE_AMBIGUOUS`, and the by-node-id line (616 elements, no node renumbered).

S-fix step 3 (Owner 23 Nov 2026): the sidecar was regenerated with 3D_Converters main 33e2c350 (PR 443), which adds `ciiSupports`, the supports step 10 wrote at each CII node and where each came from (EF-05: 203 = 162 from the XML, 11 moved from NodeNumber -2 nodes, 30 open-end anchors). Everything else in it, the Enriched XML and the CII are byte for byte as before. Expected supports with the sidecar: 203 points the same, 0 changes, 0 refusals (without it: 11 refused as "step 10 may have written this support itself").

D2 (Owner 30 Nov 2026, "Yes, start D2"): the Enriched XML and the sidecar were regenerated together with 3D_Converters main 2d47e5e4 plus D2 (the sidecar trim: changes all node ids of a branch share listed once in `nodeChangesByBranch`; written without indentation). The CII is byte for byte as before. The Enriched XML is the same text without the byte-order mark step 10 no longer writes; the sidecar's `enriched.sha256` is that file's. The node ids are new (each Run makes them). Per id the transfer reads `id`, `at`, `NodeName` and `ComponentRefNo`: the same places and names as before. Sidecar size: 871,748 bytes, CII 1,766,091 (was 2,258,848).
