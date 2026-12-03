# CIIFR VNext: Map, Compare and Transfer between two CII files

**Document ID:** CIIFR-PROPERTY-MAP-CN-01 · **Revision 2.0** (draft) · 2 Dec 2026
**Supersedes:** Revision 1.0 of 28 Oct 2026 (`docs/ciifr/property-transfer/CONCEPT_NOTE_v1.0.md`) wherever the two differ
**Status:** core specification. Nothing is built yet except what section 8 lists as existing; M0 (measurement) is done.
**Repository home:** XCU `docs/ciifr/property-transfer/CONCEPT_NOTE_v2.0.md`

---

## 0. Owner decisions this revision rests on

| Date | Owner's words | What it fixes in this spec |
|---|---|---|
| 2 Dec | "read XML C-> Utilities-> CII Find & Replace>↔ CII Find & Replace VNext · Standalone->CIIFR_GEO · Geometry correspondence->Selected pair · candidates, residuals and witnesses. This will be our basis for Node mapping to be used for transfers and Compare." | Nodes are paired by geometry with the CIIFR_GEO engine (Method C). Every pair carries its candidates, residuals and witnesses (section 5). |
| 2 Dec | "Transfer (between 2 files) and Compare go hand in hand. First Mapp the nodes between source and target. Compare or Transfer. Compare->show report. Transfer->Show report->transfer from source to target." | One flow: Map, then Compare (report) or Transfer (report, then write). Section 4. |
| 2 Dec | "Report: shows diff in process data, restraint, rigids and other Node pointer / (To Node) based data." | The report families and keys. Section 6. |
| 2 Dec | "1 mm <=7mm (Configurable in UI). others ok.." | "Same place" tolerance: 7 mm by default, editable in the UI. Unique same-place pairs are mapped without a click. Start with M0 (measure what exists). |
| 2 Dec | "<=7mm should be SRSS of distance, not selective axis!" | The 7 mm is the straight-line 3D distance √(ΔX²+ΔY²+ΔZ²), never a per-axis check. §5.3. |
| 2 Dec | "Need to create a concept note with clear technical details (spec like) so that it will be a core document... roadmap of UI, which app will be used for what (XCU or 3DC), which existing logics will be used and how, basic ASCII UI and test requirements." | This document. |

Rules carried over unchanged:
- Revision 1.0 §1.3: no automatic change of material databases, design code, load cases or coordinates as a side effect of a transfer.
- Revision 1.0: SOURCE and TARGET files are never modified.

Rule changed by the Owner:
- Revision 1.0 §1.3 / implementation plan said "never auto-approve from geometric proximity".
- Now: a unique pair (or the mutual nearest, §5.3) within the same-place tolerance is mapped automatically.
- Every such pair stays visible, with its residual and witnesses, and the user can untick it.

---

## 1. Purpose, scope and an example

**Purpose.** Take two CII files of the same piping, SOURCE and TARGET, and do three things:
1. Pair their nodes.
2. Show every engineering difference between paired nodes and elements.
3. On request, copy chosen SOURCE values into a **new** copy of TARGET.

**Main use (revision case).**
- **SOURCE** = the CII of revision A, after the user edited it in CAESAR II: restraints, rigid weights, temperatures, pressures.
- **TARGET** = the CII made by 3DC step 10 from revision B, a newer AVEVA export of the same lines.
- **Output** = revision B's CII carrying A's CAESAR II data.
- Node numbers differ between A and B when components were added or deleted, so pairing must not rely on node numbers.

Example:

```text
SOURCE (rev A, edited in CAESAR II)        TARGET (rev B, fresh from step 10)
node 2920 at (7800.0, 2100.0, 15008.4)     node 3010 at (7840.0, 2100.0, 15008.4)   -> pair, "moved", ΔX +40 mm
element 30->39  T1 = 150 C                 element 40->49  T1 = 120 C              -> report: T1 150 vs 120
node 50 restraint +Y, K = 1.0E+06          node 60 restraint +Y, K = 1.75E+12      -> report: stiffness differs
Transfer (process + restraints picked)  -> new TARGET CII: element 40->49 T1 = 150, node 60 K = 1.0E+06
```

**In scope:**
- CII neutral files, version 11 (CAESAR II 2019, the version 3DC step 10 writes) and version 14.
- Mixed pairs (11 against 14) are allowed.

**Out of scope (unchanged from rev 1.0, plus):**
- AVEVA XML as input or output. The CII → XML route stays in XCU section 5; see §3.
- Changing geometry, node numbers or topology.
- Engineering judgement: the tool shows and copies stored values; it does not decide that a value is right.

---

## 2. Terms

| Term | Meaning here |
|---|---|
| SOURCE | The CII whose values are reported against TARGET and, in Transfer, copied. Read-only. |
| TARGET | The CII being compared and, in Transfer, the base of the new file. Read-only. |
| New TARGET | The file Transfer writes: TARGET with the picked SOURCE values. New name, new sha. |
| Node map | List of SOURCE node -> TARGET node pairs, each with status, residual, candidates and witnesses. |
| Residual | TARGET position minus SOURCE position of a pair, ΔX/ΔY/ΔZ in mm, in the common frame. |
| Witness | The CII element records touching the node on each side (e.g. `ELEMENTS#12:15rows:166-180`). |
| Same place | Pair whose 3D distance (SRSS) is within the same-place tolerance (default 7 mm). |
| Moved | Pair found only in pass 2 (default up to 100 mm). |
| Element map | SOURCE element FROM->TO paired with the TARGET element whose ends are the mapped nodes. |
| To-node data | Element-owned data (process, rigid, bend, SIF & tee, reducer, flange, expansion joint) keyed by the element's mapped FROM->TO; the To node names the element in the report. |
| Pointer data | Auxiliary blocks reached through an element's pointer (RESTRANT, RIGID, BEND, SIF&TEES ...). A pointer number is a local index and is never compared or copied as a number. |

---

## 3. Which app does what

| App | Role in this flow | Changes |
|---|---|---|
| **3D_Converters (3DC)**, live app, step 10 | Makes TARGET (and the original SOURCE): AVEVA XML -> CII v11 + sidecar + Enriched XML. | **None.** Step 10's CII is taken as it is. |
| **XML_Compare_Utilities (XCU)**, VNext Standalone | Hosts the whole flow: Map, Compare, Transfer. Path: XML C -> Utilities -> CII Find & Replace -> "↔ CII Find & Replace VNext · Standalone" -> tab **Compare & Transfer** (today's "Property Transfer" tab, grown). | New UI and joining code under `tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/` plus served mirror under `docs/`; gap fixes in §9. |
| XCU CIIFR_GEO tab | Remains the geometry workbench (A/B/C bases, 3D). Its engine is imported by the new tab. | None. |
| XCU section 5 transfer (CII -> Enriched XML by sidecar id, T1-T4) | After a Transfer, the user may take the new TARGET CII through section 5 to bring its data into revision B's Enriched XML. This works as with any CAESAR II-edited CII: node numbers are unchanged by Transfer. | None. |
| CAESAR II (user's machine) | Opens the new TARGET. The Owner's live check. | n/a |

```text
 AVEVA export A --3DC step 10--> CII A --CAESAR II edits--> CII A' ---------------+  SOURCE
 AVEVA export B --3DC step 10--> CII B -------------------------------------------+  TARGET
                                                                                   |
                            XCU VNext "Compare & Transfer":  Map -> Compare | Transfer
                                                                                   |
                                                            new CII B' (B + picked A' values)
                                                                                   |
                                           optional: XCU section 5 -> Enriched XML B (unchanged route)
```

---

## 4. The flow

```text
[1 Load SOURCE + TARGET CII] -> [2 Map nodes] -> [3 choose]
                                                   |-- Compare  -> [4 Report]  (+ CSV / JSON)
                                                   '-- Transfer -> [4 Report] -> [5 Pick families/rows]
                                                                                  -> [6 Write new TARGET]
                                                                                  -> [7 Re-compare: picked families show 0 differences]
```

- Steps 1 to 4 never write anything.
- Changing a file, a tolerance, an anchor or a pick invalidates everything after it (the same "current epoch" rule as CIIFR_GEO: a stale map or report is never shown as current).

---

## 5. Map specification

### 5.1 Inputs and custody
- Both files are read as bytes, and the SHA-256 of each is recorded.
- Allowed: CII neutral file, version 11 or 14 (`#$ VERSION` header).
- Anything else is refused with a clear code: not CII, version 15, `#$` section out of order, or element count not equal to CONTROL NUMELT.
- Geometry comes from `buildOriginalGraph` (§8): the element deltas are summed per connected piece, and each piece is placed by its `#$ COORDS` rows.

### 5.2 Frame
- **Plant frame (default):** if both files place their pieces with COORDS rows, they share the plant frame and the pose is "no move" (identity rotation, zero translation). No anchors are needed.
  - M0: EF-05 step 10 CII has 42 COORDS rows; its 617 nodes are all in plant mm.
- **Frames differ:** if, after pass 1, fewer than 50 % of SOURCE nodes found a partner, the page says so and asks for anchors, as the CIIFR_GEO workbench does.
  - 1 anchor fixes the shift only; 3 non-collinear anchors give the rigid fit (`registerMethodC`, scale 1, determinant +1).
  - The pose and its anchor residuals are shown and saved in the map.
- A piece without COORDS rows is "relative". Its nodes can map only through anchors, and they are listed.

### 5.3 Pass 1: same place
- Tolerance `samePlaceMm`: **default 7**, editable in the UI (0.1 to 50).
- **Distance is the straight-line 3D distance (SRSS):** d = √(ΔX² + ΔY² + ΔZ²), the "Length" that CAESAR II's Distance tool reports between two nodes. A pair is within tolerance when d ≤ `samePlaceMm`.
  - It is never checked axis by axis. Example: a node moved 5 mm in X, Y and Z has d = 8.66 mm, so it is **not** same place at 7 mm.
  - How the existing engine is used: Method C's `findMethodCCandidates` filters by a per-axis box. The map wrapper calls it with the box X = Y = Z = tolerance (the box holds the whole sphere), then drops every candidate with d > tolerance and works out claims, rule (a) and rule (b) on what is left. The engine file is not changed.
- For each SOURCE node, list every TARGET node within the tolerance, nearest first.
- **Mapped automatically** when:
  - (a) there is exactly one candidate and no other SOURCE node claims it; or
  - (b) the pair is the **mutual nearest** (s's nearest is t, and t's nearest is s) and the runner-up is at least `clearGapMm` farther. `clearGapMm` defaults to 1 and is editable under Advanced.
- Otherwise the row is held for now. Pass 1 then **repeats on the nodes still left**: once a rival pair is mapped, its TARGET node drops out and a held row may become unique. It repeats until a round maps nothing new.
- A row still held after the last round is **your pick**: all candidates are kept, and nothing is mapped until the user picks.
- A pair's status comes from its distance: d ≤ `samePlaceMm` is **same place**, otherwise **moved**.
- Why rule (b): EF-05 has 6 pairs of nodes 3 mm apart (e.g. 3150 / 10070, 4020 / 10010).
  - With rule (a) alone, 12 of 617 nodes needed a pick on the self-pair.
  - With (a) + (b): 617 of 617 mapped, 0 wrong (M0, §9).

### 5.4 Pass 2: moved
- Runs only on the SOURCE and TARGET nodes left over after pass 1.
- Tolerance `movedMm`: **default 100**, editable (up to 1000), measured as SRSS distance like pass 1.
- The same rules (a)/(b) apply. A pair found here has status **moved**, and its residual is shown.
- Leftovers with candidates are **your pick**.
- M0: a node moved 40 mm was found here as "moved, ΔX +40.00".

### 5.5 Nodes left over
- **Not in TARGET:** a SOURCE node with no candidate. If it lies on a TARGET element, it is shown as "element only" with the element and station (Method C `MISSING_TARGET_NODE_BUT_ALIGNED_SEGMENT`; example: a support node removed in B).
- **New in TARGET:** a TARGET node that no SOURCE node maps to.

### 5.6 Element map (derived, never typed in)
- A SOURCE element FROM->TO maps to the TARGET element whose FROM and TO are the mapped nodes.

| Case | Status | Transfer of element data |
|---|---|---|
| Both ends map; TARGET element FROM'->TO' exists | mapped | allowed |
| Ends map but TARGET stores TO'->FROM' | reversed | listed; direction-dependent fields held; scalars allowed only with the "reversed" tick |
| An end maps, but the TARGET path between the mapped ends has an extra node (element split in TARGET) | split | listed; held in M3, decided in M4 |
| Two SOURCE elements map onto one TARGET element | merged | listed; held |
| An end not mapped | not mapped | none |

### 5.7 Map statuses

| Status | Source of the status | Mapped without a click | Used by the report / transfer |
|---|---|---|---|
| same place | pass 1, rule (a) or (b) | yes (the user can untick) | yes |
| moved | pass 2, rule (a) or (b) | yes (the user can untick) | yes; flagged in the report |
| your pick | several candidates | no; the user picks | only after the pick |
| element only | no node; lies on a TARGET element | no | listed only |
| not in TARGET / new in TARGET | no candidate / unclaimed | n/a | listed as "only in SOURCE / only in TARGET" |
| anchor | user-typed pair (frames differ) | yes | yes |

### 5.8 Map file (download, `CIIFR.NodeMap.v1`, JSON)

```text
{ schema, createdAt, tool + commit,
  source: { name, sha256, version, nodes, elements }, target: { ... },
  settings: { samePlaceMm, movedMm, clearGapMm, frame: "PLANT" | "ANCHORS", anchors[], pose{rotation, translation} },
  nodes:    [ { source, target|null, status, residual:[dx,dy,dz], distance,
                candidates:[ {target, distance} ], sourceWitness[], targetWitness[], pickedBy:"AUTO"|"USER" } ],
  elements: [ { source:"30->39", target:"40->49"|null, status } ],
  counts:   { samePlace, moved, yourPick, elementOnly, notInTarget, newInTarget } }
```
- The map can be loaded back with the same two files (both shas must match) to keep the user's picks.

---

## 6. Report specification

### 6.1 Keys
- **Element data** is keyed by the mapped element. The report shows it as `SOURCE FROM->TO  |  TARGET FROM'->TO'`, sorted by TARGET To node.
- **Node data** is keyed by the mapped node.
- **Pointer data** is reached through the owning element's pointer on each side, then compared by its content. Pointer numbers are local and are never compared (rev 1.0 §2).
- Restraints on one node are paired slot to slot: by type and direction first, then by order (the existing restraint pairing, §8).

### 6.2 Families and fields

| # | Family | Owner | Fields compared | Existing compare (M0 on EF-05) |
|---|---|---|---|---|
| 1 | Process | element | T1-T9, P1-P9, hydro pressure, fluid density, insulation thickness/density, corrosion | yes: PROCESS (Writer 1B fixed fields). Found T1 x2 and P1 on the test pair; missed T1 on the first element record, see G1 |
| 2 | Pipe size and wall | element | OD, wall | yes: PIPE_SIZE, WALL |
| 3 | Restraints | node | type, stiffness, gap, friction, CNode, direction cosines, per slot | yes: RESTRAINT (found the stiffness change). Type-code meaning not mapped (shown as the code) |
| 4 | Rigids | element | weight (and rigid type where stored) | yes: WEIGHT_RIGID (found the weight change) |
| 5 | SIF & tees | node / element | type code, SIF values per slot | yes: SIF_TEE, partial (raw code) |
| 6 | Node names | node | NodeName text | yes: NODE_NAME |
| 7 | Bends | element | radius, angle/mid nodes, type | **gap G3** (EF-05 has 77 bends; no BEND rows produced) |
| 8 | Reducers, flanges, expansion joints | element | per-record values | **gap G3** |
| 9 | Displacements, forces/moments | node | per vector/case | **gap G3** (EF-05 has none; other models do) |
| 10 | Hangers, nozzles, equipment | node | per record | **gap G3**: hangers `PARSE_ERROR` on EF-05 (CONTROL/MISCEL_1 custody), so the family is blocked |
| 11 | Allowables, uniform loads, wind, offsets | element | per record | **gap G3** |
| 12 | Geometry | node / element | node position, element length/vector | yes: GEOMETRY. Shown for information; never transferred |

### 6.3 Row outcome
- `same` · `changed` (SOURCE -> TARGET values, and the numeric Δ) · `only in SOURCE` · `only in TARGET` · `not mapped` (the owner node or element has no pair).
- Numbers compare as stored values, with a tolerance of 1e-9 relative.
- Every row carries the map status of its owner (same place / moved / picked), so a "moved" owner stays visible.

### 6.4 Outputs
- **Screen:** summary per family (changed / only in S / only in T); a row table with a family filter and a search on node; a details panel showing the "Selected pair" text for the owner node, plus both raw CII lines of the field.
- **CSV:** `family, property, sourceKey, targetKey, mapStatus, outcome, sourceValue, targetValue, delta, sourceWitness, targetWitness`.
- **JSON:** `CIIFR.CompareReport.v1` = the map file's header + the rows + per-family counts + the limitations list (§9).

---

## 7. Transfer specification

### 7.1 What the user picks
- Families first (checkboxes: Process, Restraints, Rigids, SIF & tees, Node names, ...).
- Every `changed` and `only in SOURCE` row in a picked family is ticked. Any row can be unticked.
- `only in TARGET` rows are never deleted unless the user ticks "remove from TARGET" for that family. That is M4.

### 7.2 What is written
- **M3, existing fields:** the TARGET field already exists and only its value changes.
  - Process fixed fields (Writer 1B).
  - Rigid weight.
  - Restraint slot values where the TARGET node has the matching slot (Writer 1B / restraint slot writer).
  - SIF items allowed by Writer 1C.
  - Node names (existing name slot).
- **M4, structure:**
  - A restraint that exists only in SOURCE:
    - into a free slot of the TARGET node's existing block: existing slot writer, `CREATE`;
    - on a node with no block: a new block with pointer and CONTROL count, gap G8.
  - A restraint removed in SOURCE: Writer 2 delete with compaction.
  - A rigid that exists only in SOURCE: gap G8.
- **Never written:** node numbers, coordinates and deltas, topology, OD where Writer 1B protects it (reducers), material ids, units, CONTROL options; also any row whose owner is `your pick` (unpicked), `element only`, `split` or `merged`.

### 7.3 Custody
- SOURCE and TARGET stay byte-equal.
- Before writing, the TARGET's sha is re-read and must equal the sha used for the map. Otherwise the result is "stale TARGET" and nothing is written (existing `CII_*_STALE_TARGET_HASH`).
- The new file is named `<TARGET name>_from_<SOURCE name>.cii` and is offered as a download, with:
  - an audit JSON (`CIIFR.TransferAudit.v1`): every changed field with its byte range, before and after, rule and owner;
  - the map file.

### 7.4 Proof after writing (automatic, shown on the page)
1. The new TARGET re-reads with the same intake: same version, same element count, CONTROL counts as planned.
2. Comparing SOURCE against the new TARGET with the same map shows **0 differences in the picked families**, except rows the user unticked.
3. Byte check: every byte outside the audited ranges equals TARGET (M3); in M4, outside the audited blocks and counts.
4. The existing round-trip validators pass (`validateCiiWriterRoundTrip`, `validateCiiWriter1CRoundTrip`).

### 7.5 Listed, not written
- Rows held by §7.2, each with its reason code, appear in a "Not transferred" list (screen + CSV).

---

## 8. Existing logic used, and how

| Need | Existing logic (XCU main 12ca4cf3) | How it is used | Change |
|---|---|---|---|
| Read CII bytes, sha, families | `tabs/cii-workspace/cii-workspace-intake.js` `intakeCiiWorkspaceDocument` -> `parser/caesar-parser.js` `parse` + `parser/sections/*` | Both files, once; shared by Map, Report, Transfer | Fix G1 |
| Geometry in plant mm | `cii-workspace-method-c-original-geometry.js` `buildOriginalGraph` | Map input (deltas + COORDS) | none |
| Candidates, residuals, witnesses, statuses | `cii-workspace-method-c-candidates.js` `findMethodCCandidates` | Pass 1 and pass 2 with the identity pose; a thin wrapper treats all nodes as one registered piece (plant frame) and adds rule (b) | none to the engine; new wrapper module |
| Rigid fit when frames differ | `cii-workspace-method-c-registration.js` `registerMethodC` (+ `-rigid-fit.js`) | Anchors (1 or 3+) | none |
| "Selected pair" text | `prototypes/ciifr-map/view.js` `readableSelection` | Details panel for any map or report row | none (imported) |
| Element pairing, deltas, compare model | `cii-workspace-core.js` `createCiiWorkspacePreview` with `anchorPairs` = the node map and `anchorPairMode: 'INDEPENDENT_SEEDS'`; `-engineering-delta.js`, `-writer1b-deltas.js`, `-restraint-transfer.js`, `-restraint-slot-transfer.js`, `-writer1c-sif-deltas.js`, `-compare-review.js` | Report rows. M0: authority `READY INDEPENDENT_MANUAL_SEEDS_READY`; 19 935 compared properties; 16 changed rows on the test pair | Fix G1, G3, G4 |
| Transfer plan and writers | `createCiiTransferPreview` (`-transfer-plan.js`), `applyCiiWorkspaceTargetWriter1B/1C/2`:<br>• Writer 1B: fixed fields.<br>• 1C: SIF items 3/4 on v11.<br>• Restraint slot transfer: copy into an existing slot, or add into a free slot of the node's existing block.<br>• Writer 2: restraint delete with compaction, hanger delete, node-name relocation, composite.<br>• v11/v14 bridge. | Transfer: the user's picks become the review input; the matching writer writes | Fix G4; rigid-weight writer to be identified (G5); a brand-new restraint block (node without one), new SIF and new hanger are blocked today (G8) |
| Round-trip validation | `cii-workspace-writer-validation.js`, `-writer1c-validation.js` | §7.4 step 4 | none |
| Tab host and file intake UI | `cii-fnr-vnext/ui/app.js` (tab list), `property-transfer/panel.js` | The "Property Transfer" tab becomes "Compare & Transfer" | Version gate: accept 11 and 14 (G6) |
| Pages delivery | XCU served mirror under `docs/` (source = served, byte-equal) | Every new or changed UI file is mirrored | as today |

**Not used, and why:**
- CII Workspace Method A (spatial anchors) / Method B (network) correspondence: replaced in this flow by the Method C map. It stays available in the CII Workspace.
- Revision Compare tab (`tabs/revision-compare`): compares component JSON records, not CII nodes.
- CSV revision compare: support CSVs.
- Property Transfer R0 inspectors (`element.js`, `node.js`): they need typed pairs. They stay as a manual "inspect one pair" view inside the tab.

---

## 9. M0 measurements (done 2 Dec, EF-05, engine files unchanged, run in node)

**Test pair:**
- TARGET = EF-05 step 10 CII (v11, 616 elements, 617 nodes) with 8 known edits in fixed fields:
  - T1 on elements 10->30, 30->39 and 39->40;
  - P1 on 50->70;
  - restraint stiffness on node 50;
  - weight of rigid 1;
  - node 150 moved 5 mm in X;
  - node 2920 moved 40 mm in X.
- Script: `make_pair.py` (with `m0.mjs` and `mapcheck.mjs`, kept in `topofix-agents/step7/mct/m0/`), which writes an edits manifest next to the file.

| Check | Result |
|---|---|
| Map, self-pair, 7 mm, rule (a) only | 605 mapped, 12 need a pick (6 node pairs 3 mm apart) |
| Map, self-pair, 7 mm, rules (a)+(b) | 617 of 617 mapped, 0 wrong |
| Map, test pair, 7 mm + 100 mm | 604 same place (incl. node 150, residual 5 mm) + 2920 "moved" ΔX +40.00 + 12 to pick (rule (a) only); 0 pairs with a different number |
| Rerun with SRSS distance (§5.3), pass 1 repeated, rules (a)+(b) | self-pair 617/617 same place (12 by rule (b)), 0 wrong; test pair 616 same place + 2920 moved 40.00, 0 to pick, 0 wrong |
| SRSS vs per axis | node 150 shifted (5, 5, 5): 8.66 mm -> "moved" (per axis would have said "same place"); node 3150 shifted (4, 4, 0): 5.66 mm -> "same place" in a later pass 1 round; node 3150 shifted 2.5 mm in Z toward 10070 (runner-up 0.5 mm farther) -> 3150 and 10070 are "your pick" |
| CII Workspace on the test pair, fed with the map | accepted (`READY`), 15.8-17.7 s per run; found 7 of 8 edits; missed T1 on 10->30 |
| Why missed | XCU's `parser/caesar-parser.js` returns 615 of 616 element records: the first record (10->30) is dropped |
| Transfer plan, Writer 1B, no review input | 5 operations (1 restraint COPY ready, 4 KEEP protected); the process and rigid changes produced no operation |
| Property Transfer R0 index | refuses v11 (`PROPERTY_V14_ONLY`); with only that check removed, reads EF-05 fully (616 elements, 203 restraints, 211 rigids), with restraint content limited to type + CNode |

**Gaps to close (each is a step in §11):**
- **G1** The shared parser drops the first element record on EF-05. The cause is not yet found.
  - It must be fixed where it happens. The parser is shared by other XCU tabs, so their tests run as a regression.
- **G2** Same-place ambiguity at 7 mm: closed by rule (b), §5.3.
- **G3** Families not compared: bends, reducers, flanges, expansion joints, displacements, forces, hangers (blocked on EF-05), nozzles, equipment, allowables, uniform loads, wind, offsets.
- **G4** Process and rigid differences produce no transfer operation unless the review input selects them. The review input is to be built from the user's picks.
- **G5** Writer for rigid weight not identified.
- **G6** The Property Transfer tab's version gate (v14 only).
- **G7** Speed: about 16-18 s per compare for 617 nodes in node.
  - Must run in a Worker with progress; BM2, RMS-BLOW-1 and WSW are to be measured.
  - Target: EF-05 map + report under 5 s in the browser.
- **G8** Structural writes that do not exist yet:
  - a new restraint block on a node that has none (the existing slot writer needs a block with a free slot: `RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED` / `RESTRAINT_TARGET_FREE_SLOT_REQUIRED`);
  - a new rigid;
  - a new SIF or hanger (blocked by `CII_WRITER_2_SIF_CREATE_BLOCKER` / `CII_WRITER_2_HANGER_CREATE_BLOCKER`).

---

## 10. UI

### 10.1 Where

```text
XCU (XML C)  ›  Utilities  ›  CII Find & Replace  ›  ↔ CII Find & Replace VNext · Standalone
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ NodeName Find & Replace │ Node-Based Name Transfer │ [Compare & Transfer] │ Line Number + Node Name │ Geometry │ CIIFR_GEO │ Config │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
"Compare & Transfer" is today's "Property Transfer" tab (same position), renamed and grown. The other six tabs do not change.
All numbers in the mock-ups below are illustrative.

### 10.2 Screen 1: files and map settings

```text
┌ Compare & Transfer ───────────────────────────────────────────────────────────────────────────┐
│ SOURCE CII  [Choose…]  EF05_revA_edited.cii   v14 · 617 nodes · 616 elements · sha 3f2a…      │
│ TARGET CII  [Choose…]  EF05_revB.cii          v11 · 640 nodes · 639 elements · sha 9c41…      │
│ [Load public demo pair (EF-05)]                                                                │
│                                                                                                │
│ Same place ≤ [ 7  ] mm     Moved ≤ [ 100 ] mm     ▸ Advanced: clear gap [ 1 ] mm               │
│ Frame: ● plant (both files have COORDS)   ○ anchors  [ + anchor  SOURCE [   ] → TARGET [   ] ] │
│                                                                                    [ Map ▶ ]   │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 10.3 Screen 2: map

```text
┌ Map ───────────────────────────────────────────────────────────────────────────────────────────┐
│ same place 604 · moved 1 · your pick 0 · element only 2 · only in SOURCE 3 · only in TARGET 26  │
│ Filter [all ▾]  Find node [     ]                       [Download map JSON]  [Load map JSON]    │
├──────┬──────────┬──────────┬────────────┬────────┬────────┬────────┬──────────────────────────┤
│  ✓   │ SOURCE   │ TARGET   │ status     │ ΔX mm  │ ΔY mm  │ ΔZ mm  │ other candidates          │
│  ✓   │ 2910     │ 3000     │ same place │  0.00  │  0.00  │  0.00  │ —                         │
│  ✓   │ 2920     │ 3010     │ moved      │ 40.00  │  0.00  │  0.00  │ —                         │
│  ○   │ 3150     │ ?        │ your pick  │        │        │        │ 3240 (0.0) · 10170 (3.0)  │
├──────┴──────────┴──────────┴────────────┴────────┴────────┴────────┴──────────────────────────┤
│ Selected pair · candidates, residuals and witnesses                                            │
│ SOURCE NODE 2920 → TARGET NODE 3010   moved                                                    │
│ ΔX 40 · ΔY 0 · ΔZ 0 mm    Other NODE candidates: none                                          │
│ SOURCE ELEMENT witnesses: ELEMENTS#216 (2910→2920); ELEMENTS#218 (2920→2930)                   │
│ TARGET ELEMENT witnesses: ELEMENTS#231 (3000→3010); ELEMENTS#232 (3010→3020)                   │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                           [ Compare ▶ ]   [ Transfer ▶ ]       │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 10.4 Screen 3: report (Compare, and the first half of Transfer)

```text
┌ Report  SOURCE EF05_revA_edited.cii  →  TARGET EF05_revB.cii ─────────────────────────────────┐
│ Process 4 · Restraints 3 · Rigids 1 · SIF & tees 0 · Node names 2 · Bends 0 · Other 0          │
│ Family [Process ▾]  Outcome [changed + only in SOURCE ▾]      [Download CSV]  [Download JSON]  │
├──────────────────┬──────────────────┬────────┬──────────┬────────┬────────┬───────┬───────────┤
│ SOURCE           │ TARGET           │ map    │ property │ SOURCE │ TARGET │ Δ     │ outcome   │
│ 10→30            │ 10→30            │ same   │ T1       │ 150    │ 120    │ +30   │ changed   │
│ 50→70            │ 60→80            │ same   │ P1       │ 1050   │ 700    │ +350  │ changed   │
│ node 50 slot 1   │ node 60 slot 1   │ same   │ K        │ 1.0E06 │ 1.75E12│       │ changed   │
│ 30→39 rigid      │ 40→49 rigid      │ same   │ weight   │ 250    │ 0      │ +250  │ changed   │
├──────────────────┴──────────────────┴────────┴──────────┴────────┴────────┴───────┴───────────┤
│ Details: owner pair (Selected pair text) + raw CII line of the field on each side             │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 10.5 Screen 4: transfer

```text
┌ Transfer ──────────────────────────────────────────────────────────────────────────────────────┐
│ Families  [✓] Process (4)  [✓] Restraints (3)  [✓] Rigids (1)  [ ] Node names (2)  [ ] SIF (0)   │
│           [ ] remove what is only in TARGET (M4)                                                │
│ Rows: 8 ticked · 0 unticked · 2 not transferable (see list)                                    │
│                                                            [ Write new TARGET CII ▶ ]           │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ✔ Written EF05_revB_from_EF05_revA_edited.cii · 8 fields · 112 bytes changed                   │
│ ✔ Re-read: v11 · 639 elements · CONTROL counts as planned                                      │
│ ✔ Re-compare: Process 0 · Restraints 0 · Rigids 0 differences                                  │
│ ✔ Bytes outside the 8 fields equal TARGET                                                      │
│ [Download CII]  [Download audit JSON]  [Download map JSON]   Not transferred (2) ▸            │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 10.6 UI roadmap

| UI step | Screens | Delivered with |
|---|---|---|
| U0 | Screen 1 + 2 (load, settings, map table, Selected pair, map download, demo pair button) | M1 |
| U1 | Screen 3 (report, filters, CSV/JSON, details) | M2 |
| U2 | Screen 4 for existing fields (families, rows, write, proof panel, downloads) | M3 |
| U3 | Screen 4 structural options ("remove what is only in TARGET", new blocks) | M4 |
| U4 (later, optional) | "Open in CIIFR_GEO" for a pair (3D view of the map); a link from 3DC step 10's output card | after M4, on the Owner's word |

---

## 11. Delivery roadmap

Each step follows the usual cycle:
1. work copy;
2. tests and deliberate breaks;
3. related suites;
4. browser check;
5. the Owner's push word;
6. draft PR;
7. a fresh reviewer;
8. the Owner's merge word;
9. Pages;
10. live files byte-equal main.

| Step | Delivers | App / files | Closes | Done when |
|---|---|---|---|---|
| **M0** | Measurements and gap list | none (scratch) | — | **Done 2 Dec** (§9) |
| **M1** | Map: wrapper module (passes, rules (a)/(b), anchors, element map, map JSON) + U0 | XCU `property-transfer/map.js` (new), `panel.js`, `app.js` tab label, mirrors; version gate 11 + 14 | G2, G6 | §12 M1 tests pass; demo pair maps 617/617 on itself |
| **M2** | Report: the CII Workspace fed with the map; G1 fixed; families of §6.2 rows 1-6 + 12; U1 | XCU `property-transfer/report.js` (new); `parser/sections/elements.js` (G1) with regression | G1, G7 (Worker) | test pair: exactly the 8 edits shown, nothing else |
| **M2b** | Report: remaining families (rows 7-11) | XCU parser sections + delta modules | G3 | per-family synthetic edits shown exactly |
| **M3** | Transfer into existing fields + proof panel; U2 | XCU `property-transfer/transfer.js` (new); review input from picks; rigid-weight writer | G4, G5 | §7.4 proof passes on the test pair, BM2, RMS-BLOW-1, WSW; Owner opens the result in CAESAR II |
| **M4** | Structural transfer (add/remove restraint, rigid, …); U3 | XCU, existing slot writer + Writer 2 routes; new-block writer | G8 | counts and pointers re-read; §7.4 proof |

---

## 12. Test requirements

### 12.1 Fixtures
- **Public models:** EF-05, BM2, RMS-BLOW-1, WSW, as step 10 CII v11.
  - v14 copies are made with XCU's existing v11->v14 converter (`converters/scripts/cii-v11-v14-upstream`), so mixed pairs are tested.
  - Private files (e.g. GLRD-SYS-20-10.CII) are used only on the Owner's machine and never committed.
- **Synthetic pair generator** (test helper, from `make_pair.py`):
  - takes a CII and an edit list;
  - writes TARGET plus an edits manifest.
  - Edit kinds: field value (any family), node moved by d mm (a pair of DX changes), component deleted / added (renumbering), restraint added / removed, frame shift (all COORDS + d).
- The demo pair button loads EF-05 + a fixed edit set, shipped under the tab's served folder. Public data only.

### 12.2 Unit tests (node --test), per step
- **M1 Map:**
  - self-pair of each fixture: all same place, 0 to pick;
  - moved 5 mm -> same place with residual 5; moved 40 mm -> moved;
  - two nodes 3 mm apart -> rule (b) maps both correctly; runner-up 0.5 mm farther -> your pick;
  - SRSS: node shifted (5, 5, 5) = 8.66 mm -> moved; shifted (4, 4, 0) = 5.66 mm -> same place; shifted exactly 7.00 mm -> same place;
  - deleted component -> its nodes "only in SOURCE", and the pairs after it keep the right partners although their numbers shifted;
  - frame shifted 1000 mm -> anchor request; with 3 anchors, all same place;
  - reversed, split and merged elements -> their statuses;
  - map JSON round trip, and refusal when a sha does not match;
  - tolerance limits enforced.
- **M2 Report:**
  - for each synthetic edit kind, exactly the edited rows appear with the right SOURCE/TARGET values; no other changed row;
  - the first element record is reported (G1);
  - pointer numbers are never compared (same content under different pointers -> `same`);
  - v11 against v14 of the same model -> 0 differences.
- **M3 Transfer:**
  - §7.4 proof on every fixture;
  - unticked rows unchanged;
  - held rows (your pick, element only, split, merged, reversed without tick) not written and listed;
  - stale TARGET refused;
  - SOURCE and TARGET byte-equal after the run.
- **M4:** CONTROL counts and pointers re-read; deleting then re-adding gives the original bytes.

### 12.3 Deliberate breaks (each must make a test fail)
- Rule (b) off.
- Pass 2 run on all nodes instead of the leftovers.
- Tolerance applied per axis instead of SRSS distance (the (5, 5, 5) test must fail).
- Pass 1 run once instead of repeated.
- Element map ignoring direction.
- Pointer number compared.
- G1 reverted.
- One family's rows dropped.
- Writer writing outside the audited range.
- Stale-sha check removed.
- Re-compare skipped.

### 12.4 Browser (local copy, then live Pages)
- The tab opens; the other six tabs are unchanged.
- The demo pair loads, maps, reports and transfers.
- Downloads are byte-equal to the node test outputs.
- No console errors.

### 12.5 Performance
- EF-05 map + report under 5 s in the browser (Worker, progress shown).
- BM2, RMS-BLOW-1 and WSW are measured and recorded. Regressions over 20 % fail.

### 12.6 Owner checks
- The new TARGET opens in CAESAR II without errors.
- Spot values match the report.

---

## 13. Risks and open points
1. **G1 sits in the shared parser.** A fix changes what other XCU tabs read. Mitigation: the full XCU suite runs as a regression in M2, and any tab whose results change is listed for the Owner.
2. **Restraint type codes** are shown as codes (their meaning is not mapped in the existing code). Pairing slots by type + direction is exact; naming the types is a later nicety.
3. **Process values are stored values**, not effective load-case meanings (rev 1.0). The report says "stored".
4. **Speed on large models** (G7) may need the map pass split into pieces. To be measured in M1/M2.
5. **Nodes 3 mm apart** (support/steel nodes next to pipe nodes): rule (b) handles EF-05. A model where the runner-up is closer than 1 mm will show "your pick"; that is intended.

---

## 14. Change log
- **2.0 (2 Dec 2026):**
  - Owner decisions §0.
  - Geometry map as the basis (Method C, plant frame, two passes, 7 mm configurable, rule (b)).
  - Same-place and moved tolerances are SRSS 3D distance (Owner, 2 Dec), with pass 1 repeated on leftovers and status taken from distance; M0 rerun recorded in §9.
  - One flow Map -> Compare | Transfer on two CII files, v11 and v14.
  - Report families keyed by the mapped To node / node.
  - Reuse table; M0 measurements and gaps G1-G8; ASCII UI; roadmap M1-M4 / U0-U4; test requirements.
- **1.0 (28 Oct 2026):** concept and functional specification (two paths: node -> element -> data, node -> data), P0-P6 phases, R0 read-only tab.
