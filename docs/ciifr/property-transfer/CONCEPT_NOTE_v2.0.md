# CIIFR VNext: Map, Compare and Transfer between two CII files

**Document ID:** CIIFR-PROPERTY-MAP-CN-01 · **Revision 4.12** (draft) · 2 Dec 2026, review round 1 on 3 Dec 2026, rule (c) with M1 on 3 Dec 2026, report with M2 on 3 Dec 2026, M2 review round 1 on 4 Dec 2026, bends with M2b-1 on 4 Dec 2026, M2b-1 review round 1 on 5 Dec 2026, reducers, flanges and allowables with M2b-2 on 5 Dec 2026, M2b-2 review round 1 on 5 Dec 2026, displacements and forces with M2b-3 on 5 Dec 2026, hangers, nozzles and equipment with M2b-4 on 6 Dec 2026, transfer into existing fields with M3a on 6 Dec 2026, M3a review round 1 on 6 Dec 2026, transfer into existing record fields with M3b on 6 Dec 2026, M3b review round 1 on 6 Dec 2026, restraints added and removed in existing blocks with M4a on 6 Dec 2026, M4a review round 1 on 7 Dec 2026, new restraint blocks with M4c (engine change E2) on 7 Dec 2026, restraint blocks taken out with M4b (no engine change) on 7 Dec 2026, M4b review round 1 on 7 Dec 2026, M4b review round 2 on 8 Dec 2026, rigids added and removed with M4d (engine change E3) on 8 Dec 2026, M4d review round 1 on 8 Dec 2026, split elements with M4e on 11 Dec 2026, M4 closed with U3 on 15 Dec 2026, the writers' exact number print (engine fix F1) on 16 Dec 2026, F1 review round 1 on 16 Dec 2026, the engine's restraint clear in the record's own block (engine fix F2) on 16 Dec 2026, touching numbers closed for CIIFR without a code change (F3) on 17 Dec 2026, the Owner's CAESAR II check of the F1, M4 and M4e packs passed on 17 Dec 2026, the engine's delta row order with one cached collator (engine fix F4, transfer speed) on 17 Dec 2026, one map per stage reload (S1, transfer speed) on 17 Dec 2026, three engine hot spots with the same results (engine fix F5, transfer speed) on 17 Dec 2026, equipment values written by place into the record TARGET already has, a record holding a node-like value not written (equipment write) on 17 Dec 2026
**Supersedes:** Revision 1.0 of 28 Oct 2026 (`docs/ciifr/property-transfer/CONCEPT_NOTE_v1.0.md`) wherever the two differ
**Status:** core specification. M0 (measurement), M1 (the map, U0) and M2 (the report, U1) are done; M2b-1 (bends, N4, N6) is done; M2b-2 (reducers, flanges, allowables) is done; M2b-3 (displacements, forces) is done; M2b-4 (hangers, nozzles, equipment) is done; M3a (transfer into existing fields with the automatic proof, U2) is done; M3b (transfer into the number fields of existing records) is done; M4a (restraints added into, or removed from, the existing restraint blocks of TARGET) is done; M4c (a restraint added where TARGET has no restraint block: the engine appends a new block, engine change E2) is built (Revision 4.0); M4b (a removal that empties its restraint block takes the block out, with the engine's existing Writer 2 delete as it is) is built (Revision 4.1); M4d (a rigid added or removed: engine change E3, a new Writer 2 rule) is built (Revision 4.2), on
synthetic pairs (no public pair has a rigid added or removed); M4e (an element TARGET split into pieces: element-wide
values compared and written per piece, end data held; no engine change) is built (Revision 4.3), on synthetic pairs
(no public pair has a split element). **M4 is done** (Revision 4.4, 15 Dec 2026): M4a, M4c, M4b, M4d and M4e are merged
and live, and U3 shows every structural change of a transfer before and after Write (§10.5). Engine fixes F1 and F2 are
merged and live (Revisions 4.5, 4.6); F3 is closed without a code change (Revision 4.7, §13.8). The Owner's CAESAR II
check of the F1, M4 and M4e packs passed (Revision 4.8, §12.6). Engine fix F4 makes a compare about 45% and a transfer about
25% faster, with the same bytes (Revision 4.9, §12.5); S1 takes about another 10% off a transfer (Revision 4.10, §12.5); with S1 and engine fix
F5 together, a transfer takes 19-35% less time than on main with F4 (Revision 4.11, §12.5). Equipment is written by its place
in the record, with the public 3DC benchmark 1001-P in XCU as a fixture (Revision 4.12, §7.2, §13.9); nozzles are compared,
not written.
**Repository home:** XCU `docs/ciifr/property-transfer/CONCEPT_NOTE_v2.0.md`

---

## 0. Owner decisions this revision rests on

| Date | Owner's words | What it fixes in this spec |
|---|---|---|
| 17 Dec | "Push and build" (to: "Shall I push the 1001-P copy, open its pull request, and start building the equipment write?"); before it "Yes, copy 1001-P" | §7.2, §7.5, §13.9: 1001-P (CII and Input XML) is a byte-exact fixture; equipment values 2-34 are written by place into TARGET's existing record; the node, pointer and CONTROL count never; a record holding a node-like value is not written (`EQUIPMENT_VALUE_LOOKS_LIKE_NODE`). |
| 17 Dec | "ok proceed with F5" (to: "Shall I build F5 (the three engine speed fixes) once S1's checks pass?") | §12.5: `cii-workspace-transfer-plan.js` makes the review's id sets once per operation builder; `-transfer-scope.js` orders the operations with one key each and a cached collator; `-method-c-candidates.js` finds the nearest TARGET node in one pass under the same rank (and their served copies); the same results. |
| 17 Dec | "ok proceed with S1" (to: "Shall I start S1 now?") | §12.5: S1 in CIIFR code only: `loadNodeMap` maps once when no pick or untick is carried; the block-delete rounds stay (the engine's unique-pointer rule decides them); the rest of the time is in the engine (F5, on the Owner's word). |
| 17 Dec | "ok proceed" (to: "push the note commit as a draft PR and build F4 (the engine sort fix) now?") | §12.5: the five engine delta sorts (`cii-workspace-engineering-delta.js`, `-writer1b-deltas.js`, `-restraint-transfer.js`, `-restraint-slot-transfer.js`, `-writer1c-sif-deltas.js`, and their served copies) build one key per row and compare with a cached `Intl.Collator(undefined, { numeric: true })` (one per file); the order, the report and every written byte stay the same. |
| 17 Dec | "works proceed" (to: "Did all three packs open and pass the error check in CAESAR II?") | §12.6: the F1, M4 and M4e packs open in CAESAR II and pass its error check, with the values their READMEs list; the CAESAR II checks of F1 and M4a-M4e are done. |
| 17 Dec | "Close F3" (to: "close F3 with a note entry, or plan the parser reader rebuild?") | §13.8: no change to `parser/`; putting a space between touching v14 numbers makes no reader output correct (F3 plan, `step7/mct/eng-fixes-plan/f3/F3-PLAN.md`); CIIFR reads through fixed-field decoders and keeps `RECORD_TARGET_NUMBERS_TOUCH`; rebuilding the shared BEND, FORCMNT and RESTRANT readers is a separate task across tabs, not planned. |
| 11 Dec | "Yes, build it" (to: "Should element-wide values be copied to every piece of a split element?") | M4e (`step7/mct/M4E-PLAN.md`): no public pair has a split, merged or ambiguous element; ELEMENTS rows 1-11 hold every value on every element, so a CAESAR break gives each piece its own copy. Element-wide values are compared and written per piece; pieces of more than one OD or stored against the element hold it; end data is held; merged and ambiguous stay held (§5.6). |
| 11 Dec | "can you work in auto mode and proceed. Merge approved. follow the plan" | M4e built, pushed and reviewed without stopping; merge approved by the Owner. |
| 8 Dec | "Plan step 1" | M4d measured and planned (`step7/mct/M4D-PLAN.md`): no public pair, and no pair CAESAR II wrote, has a rigid added or removed; a rigid is one RIGID row (weight, type code), its element's pointer (ELEMENTS row 13, field 2) is its row number, CONTROL row 2 field 2 is the row count; CAESAR II's own files keep the rows out of element order; no engine route adds or removes a rigid. |
| 8 Dec | "Build on synthetic" | Built on synthetic pairs (EF-05 and BM2 with rigids added and deleted by the synthetic pair maker), without a pair CAESAR II wrote; the plan's other recommendations: engine change E3 as new engine files only (no existing engine file changed), a new row appended after the last one, SOURCE's weight and type copied, removals only with the remove box. §7.2, §7.4, §7.5. |
| 7 Dec | "Yes, plan M4b" | M4b measured and planned (`step7/mct/M4B-PLAN.md`): no file CAESAR II wrote has an empty restraint block, and the engine's existing Writer 2 delete, called with only the removals that empty their block, takes every such public block out (its validator passes), so engine change E1 is not needed. |
| 7 Dec | "Yes, build M4b" | The plan's recommendations: take the block out when the removals empty it; in a transfer that also adds blocks, take out first, then add, then write the values; when it cannot be confirmed, the removal stays an M4a slot clear and says why; removals at a node touching two blocks stay refused. §7.2, §7.4, §7.5. |
| 7 Dec | "Yes, plan M4c" | M4c measured and planned (`step7/mct/M4C-PLAN.md`): CAESAR II appends a new restraint block after the last one, on the element whose TO node the restraint is at, CONTROL count + 1. |
| 7 Dec | "Yes, start M4c" | Engine change E2 approved as planned: a separate Writer 2 rule that appends empty blocks (append at the end, not in element order; restraints with a TAG or GUID still refused); the values go in through the existing Writer 1B slot rule. §7.2, §7.4. |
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
- Now: a unique pair within the same-place tolerance is mapped automatically (the Owner's 2 Dec words above; the 7 mm
  replaced the 1 mm of the plan draft).
- Every such pair stays visible, with its residual and witnesses, and the user can untick it.

Proposed in this note (Oracle, 2 Dec, measured in M0), to be confirmed by the Owner when this note is merged:
- rule (b), the mutual nearest with a clear gap, and its setting `clearGapMm` (default 1 mm), §5.3. Without it 12 of
  EF-05's 617 nodes need a pick (§9).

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
| Witness | The CII element records touching the node on each side, in the engine's format `ELEMENTS#n:15rows:a-b` (record n, file lines a to b). |
| Same place | Pair mapped in pass 1: its 3D distance (SRSS) is within the same-place tolerance (default 7 mm). |
| Moved | Pair mapped in pass 2: farther than the same-place tolerance, within the moved tolerance (default 100 mm). |
| Element map | SOURCE element FROM->TO paired with the TARGET element whose ends are the mapped nodes (§5.6). |
| To-node data | Element-owned data (process, rigid, bend, SIF & tee, reducer, flange, expansion joint) keyed by the element's mapped FROM->TO; the To node names the element in the report. |
| Pointer data | Auxiliary blocks reached through an element's pointer (RESTRANT, RIGID, BEND, SIF&TEES ...). A pointer number is a local index and is never compared or copied as a number. |

---

## 3. Which app does what

| App | Role in this flow | Changes |
|---|---|---|
| **3D_Converters (3DC)**, live app, step 10 | Makes TARGET (and the original SOURCE): AVEVA XML -> CII v11 + sidecar + Enriched XML. | **None.** Step 10's CII is taken as it is. |
| **XML_Compare_Utilities (XCU)**, VNext Standalone | Hosts the whole flow: Map, Compare, Transfer. Path: XML C -> Utilities -> CII Find & Replace -> "↔ CII Find & Replace VNext · Standalone" -> tab **Compare & Transfer** (today's "Property Transfer" tab, grown). | New UI and joining code under `tabs/cii-workspace/cii-fnr-vnext/ui/property-transfer/` (served copy under `docs/`, §8 "Pages delivery"); gap fixes in §9. |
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
- Anything else is refused with a clear code: not CII, version 15, `#$` section out of order, element count not equal to CONTROL NUMELT,
  or units other than CII native mm (`UNSUPPORTED_OR_MISSING_CII_NATIVE_MM_UNITS`, from `buildOriginalGraph`).
- The two files' `#$ UNITS` sections must be equal; otherwise the pair is refused (`CIIFR_UNITS_DIFFER`). So every value
  is compared as stored in the same units, as Revision 1.0 §5.1 requires ("never compare raw numbers across different units").
- Geometry comes from `buildOriginalGraph` (§8): the element deltas are summed per connected piece, and each piece is placed by its `#$ COORDS` rows.

### 5.2 Frame
- **Plant frame (default):** if both files place their pieces with COORDS rows, they share the plant frame and the pose is "no move" (identity rotation, zero translation). The user types no anchors.
  - M0: EF-05 step 10 CII has 42 COORDS rows; its 617 nodes are all in plant mm, in one connected piece.
- **How the engine is called in the plant frame.** `findMethodCCandidates` needs a pose with at least one anchor and whole-number
  `sourceComponent` / `targetComponent` (it throws `REGISTRATION_ANCHOR_REQUIRED` otherwise). The wrapper calls it once for
  every pair of placed pieces (a SOURCE piece and a TARGET piece), with the identity pose and one placeholder anchor (the first
  node of each piece). The placeholder only satisfies the call: the status the engine gives that row (`OWNER_ANCHOR_EXPERIMENT`)
  is ignored, and the node is mapped by distance like every other node. Candidates from all calls are merged before the rules
  of §5.3 run. This is what M0 did; the engine file is not changed.
- **Frames differ:** if, after pass 1, fewer than 50 % of SOURCE nodes were **mapped** (same place, by rule (a), (b) or (c)), the
  page says so and asks for anchors, as the CIIFR_GEO workbench does.
  - 1 anchor fixes the shift only; 3 non-collinear anchors give the rigid fit (`registerMethodC`, scale 1, determinant +1).
  - Each pose belongs to one connected piece: the anchors of one pose must lie in one SOURCE piece and one TARGET piece
    (`registerMethodC` refuses others with `ANCHORS_CROSS_DISCONNECTED_COMPONENTS`). Each piece that needs moving gets its own
    anchors and pose.
  - A typed anchor row has status **anchor**. A SOURCE or TARGET node may be an anchor only once across all poses
    (`CIIFR_ANCHOR_REPEATED`). A pose whose anchors do not fit one rigid move (residual over 1 mm) is used but flagged on the page.
  - The poses and their anchor residuals are shown and saved in the map.
- A piece without COORDS rows is "relative". Its nodes can map only through anchors of its own pose; until then they are listed.

### 5.3 Pass 1: same place
- Tolerance `samePlaceMm`: **default 7**, editable in the UI (0.1 to 50).
- **Distance is the straight-line 3D distance (SRSS):** d = √(ΔX² + ΔY² + ΔZ²), the "Length" that CAESAR II's Distance tool reports between two nodes. A pair is within tolerance when d ≤ `samePlaceMm` + 1e-6 mm (the 1e-6 mm absorbs rounding at plant coordinates of about 1.4e6 mm, so a node shifted exactly 7.00 mm is same place).
  - It is never checked axis by axis. Example: a node moved 5 mm in X, Y and Z has d = 8.66 mm, so it is **not** same place at 7 mm.
  - How the existing engine is used: Method C's `findMethodCCandidates` filters by a per-axis box. The map wrapper calls it with the box X = Y = Z = tolerance (the box holds the whole sphere), then drops every candidate with d > tolerance and works out claims, rule (a) and rule (b) on what is left. The engine file is not changed.
- For each SOURCE node, list every TARGET node within the tolerance, nearest first.
- **Mapped automatically** when:
  - (a) SOURCE node s has exactly one candidate t, and no other SOURCE node still in play has t as a candidate; or
  - (b) s and t are the **mutual nearest** (t is the only nearest of s, and s is the only nearest of t; an equal distance
    to two nodes is a tie and is never "nearest"), and the runner-up is at least `clearGapMm` farther:
    min(s's second-nearest TARGET candidate, t's second-nearest SOURCE claimant) − d(s, t) ≥ `clearGapMm` − 1e-6 mm.
    A side with no second candidate does not limit. `clearGapMm` defaults to 1, is editable under Advanced (0 to 10).
  - (c) **exact tie only** (Revision 2.1, from M1 on BM2): two nodes at the same place (equal distance within 1e-6 mm,
    e.g. BM2 10 / 40, 860 / 880, joined by a short loop), so geometry alone cannot choose. Rule (c) runs only in a round where
    (a) and (b) map nothing more. Among the tied TARGET candidates of s, the one whose TARGET element neighbours are exactly
    the mapped SOURCE element neighbours of s wins, when it is the only such candidate, no SOURCE node is nearer to it, no
    tied rival SOURCE node fits it too, and the next candidate that is not tied is at least `clearGapMm` farther. Otherwise
    the row stays **your pick** (e.g. two coincident nodes with the same neighbours). Proposed, like rule (b).
- Otherwise the row is held for now. Pass 1 then **repeats on the nodes still left**: once a rival pair is mapped, its TARGET node drops out and a held row may become unique. It repeats until a round maps nothing new.
- A row still held after the last round is **your pick**: all candidates are kept, and nothing is mapped until the user picks.
- Every pair mapped in pass 1 has d ≤ `samePlaceMm` and status **same place**.
- Why rule (b): EF-05 has 6 pairs of nodes 3 mm apart (e.g. 3150 / 10070, 4020 / 10010).
  - With rule (a) alone, 12 of 617 nodes needed a pick on the self-pair.
  - With (a) + (b): 617 of 617 mapped, 0 wrong (M0, §9).

### 5.4 Pass 2: moved
- Runs only on the SOURCE nodes with **no candidate** in pass 1 (including a node whose pass-1 candidates were all taken by
  other pairs during the rounds), against the TARGET nodes nobody claimed in pass 1.
  Pass-1 "your pick" rows stay in pass 1, and their candidate TARGET nodes are reserved for them (not offered in pass 2).
- Tolerance `movedMm`: **default 100**, editable, greater than `samePlaceMm` and at most 1000, measured as SRSS distance like pass 1.
- The same rules (a), (b) and (c) apply, repeated as in pass 1 (a pair of coincident nodes moved together is decided by (c)). A pair found here has d > `samePlaceMm` and status **moved**; its residual is shown.
- Leftovers with candidates are **your pick**.
- M0: a node moved 40 mm was found here as "moved, ΔX +40.00".

### 5.5 Nodes left over
- **Only in SOURCE:** a SOURCE node with no candidate in either pass. If it lies within `samePlaceMm` of a TARGET element
  (the engine's projection, from a call made with the same-place tolerance), at a station more than `samePlaceMm` from both
  ends of that element (the engine clamps the projection to the ends; a station at an end is a TARGET node, not the element),
  it is shown as **element only** with the element and station (Method C `MISSING_TARGET_NODE_BUT_ALIGNED_SEGMENT`; example: a support node removed in B).
- **Only in TARGET:** a TARGET node that no SOURCE node maps to.
- The wrapper turns the engine's own statuses (e.g. `COORDINATE_NEAR_CANDIDATE`) into the statuses of §5.7; the "Selected
  pair" text (`readableSelection`) is shown with both.

### 5.6 Element map (derived, never typed in)
- A SOURCE element FROM->TO maps to the TARGET element whose FROM and TO are the mapped nodes.
- Two elements with the same FROM->TO in one file (Revision 1.0 §4.2: an extra discriminator is needed) are paired by
  their order among those records (the 1st with the 1st, ...). If the two files have a different number of them, they are
  all **ambiguous** and held.

| Case | Status | Transfer of element data |
|---|---|---|
| Both ends map; TARGET element FROM'->TO' exists | mapped | allowed |
| Ends map but TARGET stores TO'->FROM' | reversed | listed; direction-dependent fields held; scalars allowed only with the "reversed" tick |
| Both ends map, there is no direct TARGET element, and the TARGET path between them runs only through nodes only in TARGET (element split in TARGET) | split | (Revision 4.3, M4e) compared and written piece by piece for its element-wide values (below); its end data held |
| The SOURCE path between two mapped nodes runs only through nodes only in SOURCE, and TARGET has one direct element between them (elements merged in TARGET) | merged | listed; held |
| Same FROM->TO repeated a different number of times | ambiguous | listed; held |
| An end not mapped | not mapped | none |

(Revision 4.3, M4e) **Split elements.** Each element block of a CII file holds all its values (ELEMENTS rows 1-11: T1-T9,
P1-P9, densities, hydro pressure, insulation, corrosion, wall; measured: no field holds 9999.99 on EF-05, BM2, RMS-BLOW-1,
T.CII or BM_CII_SOURCE), so a CAESAR break gives each piece its own copy. The report therefore pairs the SOURCE element
with each piece, one 1:1 row per piece for the engine (`report.js` `splitPieces`, `mapToCorrespondence`; no engine change):
- **Compared per piece:** the Process and Pipe size and wall families. A piece row says `split · piece i of n`. Every
  value but OD can be ticked and is written to its piece by Writer 1B; OD is compared, not written
  (`SPLIT_PIECE_OD_NOT_WRITTEN`).
- **Geometry:** the engine's per-piece length and vector rows are left out (and out of the compared count); two rows
  replace them (0.01 mm): "Split pieces add up to the element" (the sum of the piece vectors against the SOURCE vector) and
  (review round 1, S1) "Split break points on the element" (every break point on the SOURCE segment, in order: a dog-leg
  or a piece running past an end and back adds up but is not the same pipe).
- **Held** (`SPLIT_ELEMENT_END_DATA_HELD`, one row per family that either side has on the element): rigids, SIF & tees,
  bends, reducers, flanges, allowables. Each belongs to one end or is carried by a pointer; compared per piece they gave
  false differences (a SIF on piece 2 read as "only in SOURCE" against piece 1).
- **Not affected:** restraints and node names (compared per node by the engine), displacements, forces, hangers, nozzles
  and equipment (per node pair of the map). A node only TARGET has (the break node) is listed as such.
- **The whole element held** (listed under "Not compared" with its code, which the transfer list repeats): pieces of more
  than one OD (`SPLIT_PIECES_SIZE_DIFFERS`, a reducer put in), a piece stored against the element (`SPLIT_PIECE_REVERSED`),
  or (review round 1, S2) a piece that is also a piece of another split element (`SPLIT_PIECE_SHARED`, e.g. a tee moved to
  a new node in TARGET: one TARGET field would get two SOURCE values).
- **Merged and ambiguous** elements stay listed and held: the SOURCE pieces could disagree, and choosing one is a guess.

### 5.7 Map statuses

| Status | Source of the status | Mapped without a click | Used by the report / transfer |
|---|---|---|---|
| same place | pass 1, rule (a) or (b) | yes (the user can untick; an unticked pair is kept as **unticked**, not used) | yes |
| moved | pass 2, rule (a) or (b) | yes (the user can untick) | yes; flagged in the report |
| your pick | several candidates | no; the user picks | only after the pick |
| element only | no node; lies on a TARGET element | no | listed only |
| only in SOURCE / only in TARGET | no candidate / unclaimed | n/a | listed |
| anchor | user-typed pair (frames differ, §5.2) | yes | yes |

### 5.8 Map file (download, `CIIFR.NodeMap.v1`, JSON)

```text
{ schema, createdAt, tool + commit,
  source: { name, sha256, version, nodes, elements }, target: { ... },
  settings: { samePlaceMm, movedMm, clearGapMm, frame: "PLANT" | "ANCHORS",
              poses: [ { sourcePiece, targetPiece, anchors[], rotation, translation, anchorResiduals[] } ] },
  nodes:    [ { source, target|null, status, residual:[dx,dy,dz], distance,
                candidates:[ {target, distance} ], sourceWitness[], targetWitness[],
                decidedBy:"AUTO"|"USER"|"UNTICKED",
                onTargetElement:"40->49"|null, stationMm:number|null } ],      // element only rows
  elements: [ { source:"30->39", target:"40->49"|null, status } ],
  counts:   { samePlace, moved, yourPick, elementOnly, onlyInSource, onlyInTarget, anchor, unticked,
              elements: { mapped, reversed, split, merged, ambiguous, notMapped } } }
```
- The map can be loaded back with the same two files (both shas must match) to keep the user's picks and unticks.
- On load, the saved settings and poses are used and shown. Changing any of them re-runs the map; picks and unticks are
  kept only for rows whose candidates did not change, and the others are listed.

---

## 6. Report specification

### 6.1 Keys
- **Element data** is keyed by the mapped element. The report shows it as `SOURCE FROM->TO  |  TARGET FROM'->TO'`, sorted by TARGET To node.
- **Node data** is keyed by the mapped node.
- **Pointer data** is reached through the owning element's pointer on each side, then compared by its content. Pointer numbers are local and are never compared (rev 1.0 §2).
- **Restraints on one node** are paired record to record by the existing pairing (`pairCiiRestraintRecords`,
  `tabs/cii-workspace/cii-workspace-restraint-pairing.js`), unchanged:
  - one record on each side pairs by count;
  - several records pair by a one-to-one assignment over stable evidence only: exact GUID, then exact tag, then the
    CNode translated through the node map, then exact direction cosines;
  - mutable engineering values (type, stiffness, gap, friction) are never identity evidence, and slot order is never used
    (Revision 1.0 §8.3: "slot order is local");
  - a tied best assignment is refused, and a different number of records on the two sides is blocked
    (`RESTRAINT_RECORD_CARDINALITY_CHANGE`). Those rows are **held** in the report and in Transfer.
- **CNode** holds a node number. It is compared and written through the node map (SOURCE CNode -> its mapped TARGET
  node); an unmapped CNode holds its row. Node numbers themselves are never written (§7.2).

### 6.2 Families and fields

| # | Family | Owner | Fields compared | Existing compare (M0 on EF-05) |
|---|---|---|---|---|
| 1 | Process | element | T1-T9, P1-P9, hydro pressure, fluid density, insulation thickness/density, corrosion | yes: PROCESS (Writer 1B fixed fields). Found T1 x2 and P1 on the test pair; missed T1 on the first element record, see G1 |
| 2 | Pipe size and wall | element | OD, wall | yes: PIPE_SIZE, WALL |
| 3 | Restraints | node | type, stiffness, gap, friction, CNode, direction cosines, per slot | yes: RESTRAINT (found the stiffness change). Type-code meaning not mapped (shown as the code) |
| 4 | Rigids | element | weight (and rigid type where stored) | yes: WEIGHT_RIGID (found the weight change) |
| 5 | SIF & tees | node / element | type code, SIF values per slot | yes: SIF_TEE, partial (raw code) |
| 6 | Node names | node | NodeName text | yes: NODE_NAME |
| 7 | Bends | element | radius, type, angle 1-3, node 1-3, miter points, fitting thickness, K-factor and the three trailing fields, as stored (§6.2.1) | yes (M2b-1): the BEND record reached through each mapped element's pointer, read exactly by `aux-records.js` (not the shared parser, §6.2.1) |
| 8 | Reducers, flanges, expansion joints | element | per-record values | reducers and flanges: yes (M2b-2, §6.2.2); expansion joints: **never compared** (no public record, layout not measured): a file that has any is named |
| 9 | Displacements, forces/moments | node | per vector (9 vectors of 6 values) | compared from exact records since Revision 2.6 (§6.2.3); EF-05, BM2, RMS have none |
| 10 | Hangers, nozzles, equipment | node | per record | compared since Revision 2.7 (§6.2.4): hanger presence and count from the engine, hanger fields, nozzles and equipment from exact records; EF-05, BM2, RMS have none (the engine reads their hangers as QUALIFIED, 0 hangers: the earlier `PARSE_ERROR` no longer happens on main) |
| 11 | Allowables, uniform loads, wind, offsets | element | per record | allowables: yes (M2b-2, §6.2.2); uniform loads, wind, offsets: **never compared** (no public record, layout not measured): a file that has any is named |
| 12 | Geometry | node / element | node position, element length/vector | yes: GEOMETRY. Shown for information; never transferred |

### 6.2.1 BEND record layout (measured 4 Dec 2026, M2b-1)

Measured read only on EF-05 (77 bends), BM2 (65), RMS-BLOW-1 (11), all written by 3DC's CII writer, and on three CAESAR-written
files (`Benchmark/CIICompare/SOURCE 3.CII` 37, `TARGET 3-1.CII` 38, `BM_CII_SOURCE.CII` 7) and S1 v14 (14). The field names are
those of the 3DC writer (`converters/scripts/inputxml_to_cii2019.py` `BendAux`, 3DC main a4de4d87); the CAESAR files fit the
same layout.

- **Pointer:** ELEMENTS block row 12 (0-based; the first pointer row), field 0. It is the 1-based index of a 3-row record in
  `#$ BEND` (the writer sets `len(payload)//3 + 1`), 0 = no bend. The engine's auxiliary reader already reads it as
  `pointers.bend`, but nothing used it.
- **Record:** 3 rows of 6, 6 and 2 numbers (14 fields):

| Row | Fields |
|---|---|
| 1 | radius · type · angle 1 · node 1 · angle 2 · node 2 |
| 2 | angle 3 · node 3 · miter points · fitting thickness · K-factor · (0) |
| 3 | (0) · (0) |

- **Custody, measured:** in all 7 files, the CONTROL bend count (row 2 field 1) equals the number of records; no pointer is
  shared or out of range; every record is used by exactly one element. The 3DC files keep record order equal to element order;
  the CAESAR files do not, so records are always reached through the pointer.
- **Direction:** node 1 is the element's TO node − 1 in 234 of 235 records (CAESAR also numbers node 2 TO − 2); the one exception
  (TARGET 3-1, 7900->7920, node 1 = 7909) shows the number is free. Node 1-3 are never element nodes and occur in no other
  section, so **the node map cannot translate them: they are compared as an offset from the element's TO node** (0 = not set).
  So a model renumbered with its bend nodes compares "same" (shown on RMS-BLOW-1 renumbered by the synthetic generator; the
  pair SOURCE 3 / TARGET 3-1 is not mapped by the default map, so no report shows it, and its one exception above would show
  "changed"). The angles place those nodes along the bend, which
  belongs to the element's TO end, so **the fields of a bend on a reversed element are held** (`AUX_RECORD_ON_REVERSED_ELEMENT`);
  whether the element has a bend does not depend on the direction and is compared (Revision 2.5 review round 1).
- **Not explained, compared as stored:** angle code -2.0202 (all 3DC records and SOURCE 3 / TARGET 3-1; `BM_CII_SOURCE` stores
  45 there); type codes 0/1; radius 0 (every 3DC fixture record: whether CAESAR reads 0 as "default radius" is not known); the
  three trailing fields (0 everywhere; the 3DC writer pads them).
- **Why not the shared parser:** `parser/sections/bends.js` makes one bend per row (EF-05: 231 for 77) and reads field 0 (the
  radius) as an element index, so on the 3DC fixtures every bend lands on `elements[-1]` and on SOURCE 3 the radius 152.4 flags
  element 152, which has no bend. Other tabs use it, so it stays unchanged; the report reads BEND itself.
- **Fail-closed codes** (`aux-records.js`): `AUX_ELEMENT_BLOCK_ROW_COUNT_NOT_MULTIPLE_OF_15`, `AUX_ELEMENT_HEADER_UNREADABLE`,
  `BEND_POINTER_UNREADABLE`, `BEND_SECTION_ROW_COUNT_NOT_MULTIPLE_OF_3`, `BEND_POINTER_OUT_OF_RANGE`, `BEND_POINTER_SHARED`,
  `BEND_RECORD_UNREADABLE` (a row not of the measured shape); (review round 1) `BEND_RECORD_UNREFERENCED` (a record no element
  points to), `BEND_CONTROL_COUNT_MISMATCH` / `BEND_CONTROL_COUNT_UNREADABLE` (CONTROL row 2 field 1), a blank pointer field or a
  pointer row that is not 6 numbers as `BEND_POINTER_UNREADABLE`, and the row-count check even when no element points into the
  section; and in the report `CIIFR_AUX_ELEMENT_ORDER_MISMATCH` when the
  reader and the map name a different FROM->TO. Any of them makes the family "not compared (BLOCKED: side code)".

### 6.2.2 Reducer, flange and allowables layouts (measured 5 Dec 2026, M2b-2)
- **Measured on** every public CII file in the repo that has these records: EF-05, BM2 and RMS-BLOW-1 (fixtures),
  `Benchmark/CIICompare/SOURCE 3`, `TARGET 3-1`, `BM_CII_SOURCE`, `BM_CII_TARGET1` (v11), `Benchmark/S1.CII` and
  `Benchmark/T.CII` (v14). No private model was read. The existing v14 table
  (`cii-workspace-find-replace-v14-aux-authority.js`) gives the same pointer places, record sizes and CONTROL places.
- **Pointer rows:** ELEMENTS block rows 12, 13 and 14 hold 6, 6 and 3 numbers in all 9 files.

| Family | Pointer (block row, field; fields 1-based) | CONTROL count (row, field; 1-based) | v11 record | v14 record | Files with records |
|---|---|---|---|---|---|
| Reducer | row 14 field 1 | row 1 field 5 | 1 row of 5 | 2 rows of 5 | EF-05 3, BM2 9, RMS 1, SOURCE 3 / TARGET 3-1 1, T.CII 9 |
| Flange | row 14 field 2 | row 1 field 6 | not measured (no v11 file has one) | 12 lines: 5, 6, 3 numbers, a name line (text, may be blank), 8 rows of 6 | T.CII 16 |
| Allowables | row 13 field 4 | row 3 field 4 | 26 rows: 25 of 6, 1 of 3 | 28 rows: 25 of 6, 1 of 2, 2 of 6 | SOURCE 3 / TARGET 3-1 3, BM_CII 1, T.CII 8 |

- **Custody, measured:** in every file, the CONTROL count equals the number of records, no pointer is shared or out of
  range, and every record has exactly one element. The same fail-closed codes as BEND apply (`REDUCER_…`, `FLANGE_…`,
  `ALLOWABLE_…`), plus `<KIND>_VERSION_NOT_MEASURED` when a file has records of a family on a version whose layout was not
  measured (any version but 11 and 14; flanges on any version but 14). Bends are now also limited to v11 and v14.
- **Blank lines in FLANGES:** of the 16 flange records in T.CII, 6 have a name and 10 a blank name line, so blank lines
  count inside FLANGES (192 lines = 16 x 12); in every other section they are skipped as before. A FLANGES section of blank
  lines only holds no record (every record has number rows), so a stray blank line in an empty section is not refused as a
  flange; inside a section with records it still breaks the row count (review round 1).
- **Field names:** reducer field 1 far-end OD, field 2 far-end wall, field 3 angle (the 3DC writer writes
  [second diameter, 0, angle, 0, 0]; CAESAR's SOURCE 3 stores 8.1788 as the wall); flange line 4 is the name, any text
  (a name such as "150" is valid; a record out of place is caught by the exact number counts of the rows around it and by
  the section row count, review round 1). Every other
  field is compared as stored and labelled by row and field ("Allowables row 2 field 4"); their meaning is not mapped.
- **Direction:** a reducer's far end and a flange's end change with the element direction, so their fields are held on a
  reversed element (`AUX_RECORD_ON_REVERSED_ELEMENT`); whether the record exists is compared (only in SOURCE / TARGET),
  since it does not depend on the direction (review round 1). Allowables do not depend on the direction and are compared.
- **Versions:** when SOURCE and TARGET use different layouts for a family (reducers and allowables, v11 against v14), the
  family is BLOCKED (`CIIFR_AUX_LAYOUT_DIFFERS_BY_VERSION`), never compared field by field across layouts.
- **Families without a measured layout:** expansion joints (EXPJT), uniform loads (UNIFORM), wind (WIND) and offsets (OFFSETS)
  have no record in any of the 28 CII files in the repo. The Owner decided on 5 Dec 2026 not to guess their layout: a file
  with any row in such a section, an element pointer to it (rows 12-13, as the v14 table places them), a pointer that
  cannot be read (blank, or a pointer row of another length: only a clear 0 means none, review round 1) or a CONTROL count
  other than 0 (or unreadable) is
  named in the report ("not compared (NOT MEASURED: `CIIFR_AUX_LAYOUT_NOT_MEASURED` side section …)"), never "0 differences".
  A family is added when a public file with records exists.

### 6.2.3 Displacement and force records (measured 5 Dec 2026, M2b-3)
Measured on the 27 unique CII files in the repo (`D:/t/m2b3-measure/SURVEY.md`; scripts `survey.mjs`, `shapes.mjs`):
DISPLMNT records only in SOURCE 3 and TARGET 3-1 (1 each, v11), FORCMNT records only in T.CII (6, v14; its copy
TEXPECTED-PARTIALLLYDONE.CII too). EF-05, BM2 and RMS-BLOW-1 have none, so their demos are unchanged.

| Section | Pointer (ELEMENTS block) | CONTROL | Record |
|---|---|---|---|
| DISPLMNT | row 12 field 5 | row 2 field 5 | 20 lines: 2 slots x [node line (1 number), 9 lines of 6 numbers] |
| FORCMNT | row 12 field 6 | row 2 field 6 | the same |

- **The same in v11 and v14** (exact fixed-width decode, 8 of 8 records; the engine's `V14_AUX_BLOCKS`, `cii-index.js` and
  the 3DC writer `cii2019_displmnt_sync.py` agree). Other versions are BLOCKED (`<KIND>_VERSION_NOT_MEASURED`). Custody
  as §6.2.2; a node line that is not a whole number >= 0 makes the record unreadable. v14 writes E-format numbers in fixed
  13-character fields that can touch (`0.000000E+00-2.500000E+03`), so only the fixed-width decoder reads them.
- **Records are reached by pointer** (CAESAR does not keep them in element order: T.CII element 132 -> record 1) and
  **owned by the node they store**: slot 1 holds the owning element's TO node in every public record; slot 2 is never
  used (node 0, values empty). A used slot (node not 0) is one record at that node. A slot with node 0 must hold only
  the empty value (9999.99 in DISPLMNT, 0 in FORCMNT); any other value blocks the family (`<KIND>_UNUSED_SLOT_HAS_VALUES`),
  so data is never read as nothing (review round 1).
- **Compare (vector-compare.js):** per node pair of the map (`nodeCorrespondence`), so the element and its direction do
  not matter, and a renumbered node compares through the map. One presence row, then one row per changed value, labelled
  by vector and value: displacements "Displacement D3 DX" (DX, DY, DZ, RX, RY, RZ as the 3DC writer stores them);
  forces "Force F3 value 2" (by position: no writer confirms the order FX..MZ). Unchanged values are counted (55 compared
  properties per record pair).
- **Values as stored:** 9999.99 means "not set" in DISPLMNT (shown "9999.99 (not set)"); it differs from 0 (held at 0),
  so "not set" against 0 is "changed", shown without a numeric difference (9999.99 is a flag, not a displacement).
  FORCMNT writes unused values as 0.
- **Pairing:** a node with records in more than one slot on one side is held ("Displacement record pairing",
  `VECTOR_RECORD_PAIRING_REFUSED`), never paired by order. A record at a node the map does not pair is "not mapped"
  (named, not compared). Held and not-mapped records are not counted as compared. On screen a not-mapped record stays in
  its own family: the counts line names it ("Displacements 0 (+2 not mapped)", never a bare "0"), and it is listed with
  the "not compared (no pair)" rows, never with the differences (review round 1; the public pair SOURCE 3 / TARGET 3-1
  maps no node, so both its records show this way).
- **Slot 2 (Owner, 5 Dec 2026):** compared like slot 1 when its node is not 0. Its line positions are measured; its use
  is not, because no public file fills it (named in the report's limits).
- **Never used:** `parser/sections/forces.js`, which keeps only the largest force row per node.

### 6.2.4 Hanger, nozzle and equipment records (measured 5 Dec 2026, M2b-4)
Measured on the CAESAR-written files BM_CII_SOURCE (1 hanger, in XCU), and 1001-P (3 hangers, 4 equipment) and
78-SYS_007 (2 nozzles, 2 hangers, 2 equipment), both in the public 3DC benchmarks (read locally, not copied into XCU);
all v11. No public file can be mapped with them (not mm, or the map refuses), and no v14 file holds any, so the report is
tested with synthetic records on RMS-BLOW-1 and the readers against the CAESAR files.
- **MISCEL_1 (`miscel-records.js`), rows in order, blank rows kept:** RRMAT ceil(NUMELT / 6) rows of 6; per nozzle (CONTROL
  NUMNOZ) 4 rows of 6, 6, 4, 4 numbers, value 1 the nozzle's node; if CONTROL NOHGRS > 0: 2 default rows (6, 5), IHGRNODE
  packed 6 a row (the node of each hanger, in order), per hanger HGRDAT 6 + 5 numbers, TAG (text), GUID (text), then
  IHGRFREE 1 row of 4 per hanger, then IHGRNUM, IHGRTABLE, IHGRSHORT, IHGRCN packed; last 4 run-option rows (6, 6, 6, 1).
  The 3DC writer `cii2019_hanger_miscel_control.py` builds and reads the hanger block the same way, row for row, and names
  the 11 HGRDAT values (stiffness, load variation, rigid support, available space, cold load, hot load, operating load,
  max travel, multiple load cases, hardware weight, constant-effort load). The exact row count is required; a row not of
  its shape, a node not a whole number > 0, an unreadable CONTROL count or a version other than v11 with records makes
  nozzles and hanger fields BLOCKED with a code (`MISCEL_ROW_COUNT_MISMATCH`, `MISCEL_ROW_UNREADABLE`,
  `MISCEL_NOZZLE_NODE_UNREADABLE`, `MISCEL_HANGER_NODE_UNREADABLE`, `MISCEL_CONTROL_COUNT_UNREADABLE`,
  `MISCEL_VERSION_NOT_MEASURED`). A file with no nozzle and no hanger holds no record (MISCEL_1 is not read further).
  The row count is computed from the CONTROL counts and checked before anything is read, so a corrupted count is refused
  with `MISCEL_ROW_COUNT_MISMATCH`, never built (review round 1 S1). The section marker is read with any spacing, as the
  engine reads it. The nozzle-only layout (NUMNOZ > 0, NOHGRS = 0) is inferred, not measured: no CAESAR file holds nozzles
  without hangers, but all 25 files with NOHGRS = 0 hold RRMAT + the 4 run-option rows only, and any other layout fails on
  the row count.
- **EQUIPMNT (`aux-records.js`):** reached by ELEMENTS row 14 field 2, count in CONTROL row 3 field 0, with the custody of
  §6.2.2 (CONTROL count, unique pointer, no unreferenced record). A record is 6 rows of 6, 6, 5, 6, 6, 5 = 34 numbers;
  value 1 is a node at one end of the owning element (TO in 5 of the 6 measured records, FROM in 1), so equipment is owned
  by node, like displacements, and a node of 0 is unreadable. A node that is not an end of the owning element means the
  layout was misread: the family is BLOCKED (`EQUIPMNT_NODE_NOT_ELEMENT_END`, review round 1 N1).
- **Hangers (no engine change needed):** presence and record count at a node stay the engine's rows
  (`cii-workspace-hanger.js`, IHGRNODE custody), now shown as the Hangers family; the engine's hanger BLOCKED state is
  named. The 21 fields of each hanger (HGRDAT 11, TAG, GUID, IHGRFREE 1-4, IHGRNUM, IHGRTABLE, IHGRSHORT, IHGRCN) are
  compared per mapped node, TAG and GUID as text, without a presence row of their own. (Revision 2.9, M3b review round 1)
  The node numbers inside a record are compared through the node map, as CNode is (0 = no node; a number the map does not
  pair is compared as stored): hanger IHGRFREE 1-2 (free anchor nodes) and IHGRCN (connecting node), as the 3DC writer
  stores them (`cii2019_hanger_miscel_control.py`: FREEANCHOR1/2, CNODE), and nozzle value 2 (the vessel node). A renumbered
  TARGET then shows no false difference there. They are compared only when the
  engine read the hangers in the CAESAR layout (`CAESAR_SYNCHRONIZER_IHGRNODE_FIRST`, or `MULTIPLE_LAYOUTS_SAME_IHGRNODE`)
  with the same nodes as the reader; otherwise the fields are BLOCKED and named (`HANGER_FIELDS_ENGINE_NOT_QUALIFIED`,
  `HANGER_FIELDS_ENGINE_LAYOUT_DIFFERS`, `HANGER_FIELDS_ENGINE_NODES_DIFFER`). The layout check matters on CAESAR-accepted
  files: with blank TAG and GUID rows the engine's other layout can land on IHGRTABLE and see a hanger at another node
  (tested); the nodes check is a defensive last check.
- **Compare (`vector-compare.js` `compareNodeRecords`):** as §6.2.3, per node pair of the map: presence (nozzles,
  equipment), then one row per changed value; more than one record at a node on a side is held, a record at an unpaired
  node is "not mapped". Nozzle and equipment values are labelled by place ("Nozzle row 2 field 3", "Equipment row 1
  field 6"; the node is field 1), because no writer names them. The run-option rows are not per record and are not
  compared. They all add to "properties compared"; the engine's hanger rows are counted once.
- **3DC writer finding (reported to the Owner, not posted):** current `inputxml_to_cii2019.py` outputs write blank TAG
  and GUID rows and no IHGRNODE row where either engine layout expects it (engine `HANGER_IHGRNODE_LAYOUT_UNRESOLVED`;
  reader `MISCEL_ROW_COUNT_MISMATCH`), and a CONTROL EQUIPMNT count of 4 with no EQUIPMNT rows. Both readers refuse
  these files; the fix belongs in 3DC.

### 6.3 Row outcome
- `same` · `changed` (SOURCE -> TARGET values, and the numeric Δ) · `only in SOURCE` · `only in TARGET` · `not mapped` (the owner node or element has no pair).
- Numbers compare as stored values (same units, §5.1), with the existing engine's absolute tolerance: 1e-9 for values
  (`changedNumber`, `cii-workspace-engineering-delta.js`) and 0.01 mm for geometry. The engine is not changed.
- Every row carries the map status of its owner (same place / moved / anchor, and "picked" when the user decided it), so a "moved" owner stays visible.
- `held` (Revision 2.2): restraint rows of a node whose records cannot be paired one to one (§6.1). The engine's pairing
  gives no pairing row when the record counts differ, so the report holds every changed restraint row of that node itself
  when the two record sets have different sizes (both non-empty), and adds one row naming why
  (`RESTRAINT_RECORD_CARDINALITY_CHANGE (1 → 2)`).
  - (Revision 2.3) With equal counts the engine may still refuse to pair (e.g. three records on one node with nothing to
    tell them apart: `RESTRAINT_RECORD_PAIRING_AMBIGUOUS`). Such a node is held only when something of it changed; two
    identical files never give a held row. The reason row names the engine's blocker codes and is not counted as a
    compared property.
  - (Revision 2.3) A rigid whose RIGID record pointer cannot be bound on one side (engine `CONFLICT`) is held too
    ("Rigid record pairing", with the blocker code), not shown as "same".
  - (Revision 2.4) A bend on a reversed element is held ("Bend record (reversed element)", §6.2.1). The witness gives the
    reason, then the record (BEND record, CII lines). As in Restraints, a held bend is not counted as a compared property.
    (Revision 2.5 review round 1) Its presence row is compared and counted; a bend, reducer or flange on one side only of a
    reversed element is "only in SOURCE / TARGET", not held.
- **Bends (Revision 2.4, M2b-1):** for every mapped or reversed element with a bend on either side: one presence row
  ("Bend presence": same / only in SOURCE / only in TARGET), then, when both sides have one, one row per field of §6.2.1 (15
  compared properties per bend). The report reads them itself (`aux-records.js`, `aux-compare.js`); the engine is not changed.
  The status line's "properties compared" is the engine's count plus these; when the engine gives no count the total is
  not shown as a number ("An unknown number of").
- **Reducers, flanges, allowables (Revision 2.5, M2b-2):** compared the same way as bends (presence, then every field of
  §6.2.2); only changed fields are listed, the others are counted. They add to "properties compared".
- **Displacements, forces (Revision 2.6, M2b-3):** compared per mapped node (§6.2.3): presence, then every value of the 9
  vectors; held when a node has more than one record on a side; "not mapped" when the node has no pair. They add to
  "properties compared".
- **Hangers, nozzles, equipment (Revision 2.7, M2b-4):** compared per mapped node the same way (§6.2.4); hanger presence
  and count are the engine's rows, the hanger fields have no presence row of their own. They add to "properties compared".
- **How the report is computed (Revision 2.2, M2):** the map is handed to the existing engine as its correspondence
  (`report.js` `mapToCorrespondence`: one LOCKED node row per used map pair; one HIGH element row per mapped or reversed
  element, matched by record number and FROM->TO). The engine's own steps then run unchanged: node custody gates,
  component (rigid) rows, correspondence identity, engineering deltas, Writer 1B fields, restraint pairing and slots,
  Writer 1C SIF fields. Only the engine's correspondence search is skipped (Method A/B propagation from every seed:
  about 37 s of the 47 s on EF-05), because the map already is that correspondence.
- **Node position** is compared in the map frame (plant COORDS, or the anchor pose) from the map's residual, not the
  engine's native basis (which starts each file at 0,0,0 and would show every node moved when the first node differs).
  Element length and vector come from the engine (stored deltas, without a pose rotation).
- **Restraint rows** are the data rows of §6.2 row 3 (presence, code set, stiffness, gap, friction, direction cosines).
  The whole record set is listed only when none of those explains the change. The engine's writer-plan rows (slot
  mutation) are not data and are not listed.
  - (Revision 2.3) **Restraint CNode** gets its own row per paired record: the engine's numeric record set leaves CNode
    out, so before this a CNode change gave no row. The SOURCE CNode is read through the map before it is compared (a
    CNode renumbered together with its node is "same"); the row shows the SOURCE number, the TARGET number it maps to,
    and the TARGET CNode.
- **Rigid presence** (Revision 2.3): the engine compares rigid data only when both elements are rigids, so the report
  compares presence itself for every mapped element: a rigid removed or added gives "only in SOURCE" / "only in TARGET".
  (Revision 4.2) These rows are the rigid ticks of M4d (§7.1, §7.2).
- **Families the engine could not compare** (Revision 2.3): when the engine marks the restraint or SIF family BLOCKED or
  LIMITED for the two files (e.g. a custody conflict in one file), that family's count says "not compared" with the
  engine's reason, and the reason is the first line of the limitations list, so "0 differences" is never shown for it.

### 6.4 Outputs
- **Screen:** summary per family (changed / only in S / only in T); a row table with a family filter and a search on node; a details panel showing the "Selected pair" text for the owner node, plus both raw CII lines of the field.
- **CSV:** `family, property, sourceKey, targetKey, mapStatus, outcome, sourceValue, targetValue, delta, sourceWitness, targetWitness`.
- **JSON:** `CIIFR.CompareReport.v1` = the map file's header + the rows + per-family counts + the limitations list (§9).
- (Revision 2.2) `same` rows are counted per family (`compared`, `same`, `changed`, `onlyInSource`, `onlyInTarget`,
  `held`, `notMapped`), not listed. Nodes and elements without a pair are listed in a family "Not compared" (only in
  SOURCE / only in TARGET / not mapped, with the map or element status). The JSON is deterministic for the same two
  files, map and `createdAt`.
- (Revision 2.2) The report runs in a module Worker started when the map is ready, so its engine modules load while the
  user reads the map; if the browser cannot start it, the same module runs on the page.
- (Revision 2.4, N6) The CSV has a 12th column `partial` at the end (so the first 11 stay in place): `partial` when the engine
  marks the row partly qualified (e.g. a SIF raw code whose meaning is not mapped), else empty. The screen shows "(partial)"
  after the outcome and a line in the details panel.
- (Revision 2.4, N4) A Worker job that sends no message for 60 s is stopped and the report runs on the page ("the background
  worker stopped answering"), so the screen never stays at "Comparing…". A map change stops a running Worker job at once, so
  an old job never falls back to the page. The longest silent gap measured in node is 6 s (T.CII, 1614 elements).
- (Revision 2.3) The CSV starts with a UTF-8 byte-order mark (Excel then shows node names with accents right), and a cell
  that starts like a formula (`=`, `+`, `-`, `@`) and is not a number gets a leading `'` so Excel shows it as text. The
  screen loads only the small text module (`report-text.js`); the engine loads in the Worker.

---

## 7. Transfer specification

### 7.1 What the user picks
- Families first (checkboxes: Process, Restraints, Rigids, SIF & tees, Node names, ...).
- Every `changed` and `only in SOURCE` row in a picked family is ticked. Any row can be unticked.
- (Revision 2.8, M3a) Process, Pipe size and wall, Restraints and Rigids start picked; Node names and SIF & tees start
  unpicked, as they also need an opt-in (§7.2). A row of an element stored reversed starts unticked and is written only
  with its own tick. The restraint records of one node pair are one engine operation, so unticking one restraint row of a
  node holds the other rows of that node (`RESTRAINT_GROUP_UNTICKED`). Rows are ticked by a stable key (family, property,
  both keys, the engine delta id), the same on the page, in the Worker and in the proof.
- (Revision 2.8, review round 1) The screen shows every tickable row (no row limit) and sends the list of ticked keys;
  a row not on the list is not written (`UNTICKED`). While Write runs, the ticks, families and opt-ins are locked; a pick
  changed during a run stops that run and its result is never shown. A report is accepted for a transfer only when it is
  of the same map: the two files, and the map's time, settings and counts (`CIIFR_TRANSFER_REPORT_MISMATCH`).
- `only in TARGET` rows are never deleted unless the user ticks "remove from TARGET" for that family. That is M4.
- (Revision 3.0, M4a) Restraints: the restraint presence rows are ticks. A node whose restraint is `only in SOURCE` is
  offered (ticked) as an add; a node whose restraint is `only in TARGET` is offered only when the user ticks "remove
  restraints only TARGET has" (off by default, and off again on every new compare; the count is shown on the box). The
  value rows of that node (code, stiffness, gap, friction, direction) belong to the same change: a restraint is added or
  removed whole, and unticking any of its rows holds the others (`RESTRAINT_GROUP_UNTICKED`). Without the remove box,
  those rows are listed `REMOVAL_NOT_CHOSEN`. Every other presence row (bends, rigids, SIF, hangers, ...) is still
  listed, not written.
- (Revision 4.2, M4d) Rigids: the rigid presence rows are ticks too. A rigid `only in SOURCE` is offered (ticked) as an
  add; one `only in TARGET` only with the same box, now "remove restraints and rigids only TARGET has" (the count on the
  box counts both). Without the box, a rigid only TARGET has is listed `REMOVAL_NOT_CHOSEN`, worded as a rigid.

### 7.2 What is written
- **M3, existing fields:** the TARGET field already exists and only its value changes.
  - Process fixed fields (Writer 1B).
  - Rigid weight (Writer 1A/1B, `CII_WRITER_1A_CARDINALITY_PRESERVING_RIGID_RECORD`). (Revision 2.8) The operation comes
    from the engineering delta of the rigid row once the review input names that row's correspondence (G4);
    `rigidWeightOperations` is an older path M3a does not use.
  - Restraint values of a paired record (§6.1) (Writer 1B / restraint slot writer). (Revision 2.8, review round 1) As
    built, the engine writes the paired record whole as one `COPY` under `CII_WRITER_1A_CARDINALITY_PRESERVING_RESTRAINT_SLOT`.
  - SIF items allowed by Writer 1C. Writer 1C needs both files at v11; with a v14 SOURCE or TARGET, SIF rows are listed,
    not written.
  - Node names (existing name slot). A TARGET name that is not blank is overwritten only when the user ticks "overwrite
    TARGET node names" (the engine's `allowNodeNameOverwrite`; otherwise `TARGET_NODENAME_NONBLANK`).
  - SIF values need the user's statement that both files use the same piping code, with the two codes (the engine's
    `sifEngineeringContext`, authority `ENGINEER_ATTESTED_SAME_ACTIVE_PIPING_CODE`); the SIF raw payload row is never
    written (`SIF_TEE_FIELD_SEMANTICS_UNQUALIFIED`) and stays listed.
  - OD only where Writer 1B allows it (plain pipe, no reducer authority needed); elsewhere the engine's
    `OD_WRITER_1B_PLAIN_PIPE_REQUIRED` is listed.
  - (Revision 2.8) How M3a calls the engine (`property-transfer/transfer.js`, engine files unchanged): the ticked rows ->
    the review input (the correspondence rows that own their engine deltas, G4) -> `createCiiTransferPreview` with writer
    1C (the composite of 1A, 1B and 1C) -> transfer scope: APPLY the operations of the ticked rows, EXCLUDE every other ->
    `applyCiiWorkspaceTargetWriter1C`. Only a `COPY` under an existing-field authority is applied
    (review round 1: an explicit list of eight, `CII_WRITER_1A_CARDINALITY_PRESERVING_ELEMENT_FIELD`, `_RESTRAINT_SLOT`
    and `_RIGID_RECORD`, `1B_CARDINALITY_PRESERVING_ELEMENT_FIELD`, `1B_CONDITIONAL_OD_FIXED_FIELD`,
    `1C_NODENAME_EXISTING_ROW_FIELD`, `1C_SIF_IN/OUT_PLANE_EXISTING_BLOCK`; `1B_EXISTING_BLOCK_FIXED_SLOT` comes only with
    CREATE and DELETE and is not on it, nor is any authority the engine adds later); any other ready operation is
    structure (`STRUCTURAL_M4`), and an operation the engine blocks is listed with the engine's own codes.
- (Revision 2.9) **M3b, existing record fields** (`property-transfer/record-writer.js`, `record-spans.js`; the engine has no
  writer for these records and stays unchanged; survey `D:/t/m3b-measure/SURVEY.md`):
  - the number fields of the records TARGET already has: Bends, Reducers, Flanges, Allowables, Displacements, Forces,
    Hangers. (Review round 1) Nozzles and Equipment are compared, not written: no CAESAR record in XCU names their fields,
    so which of them are node numbers or codes is not known (the nozzle record holds the vessel node and a type code; the
    3DC writer's nozzle layout differs by kind). They are written once a CAESAR record names their fields.
    (Revision 4.12) **Equipment is written by place** (`equipment-rule.js`). No CAESAR record names its 33 values (the
    1001-P Input XML has no equipment element; the 3DC converter copies EQUIPMNT lines verbatim), but every CAESAR-written
    record in reach (1001-P 4, now a fixture; 78-SYS_007 2, in the 3DC benchmarks) has the same pattern: value 1 the
    node (an end of the owning element), values 2-7 numbers that look like load limits (all six non-zero in 5 of the 6
    records; 1001-P's record at node 110 holds 0, 8000, 0, 0, 0, 0), values 8-12 0/1 flags, values 13-34 zero, and no
    value after the node equal to a node number of its file. So values 2-34 are written
    as values, labelled "Equipment row r field f", into the record TARGET already has at the mapped node; a record that
    holds, after its node, a whole number that is a node number has none of its fields written
    (`EQUIPMENT_VALUE_LOOKS_LIKE_NODE`): a TARGET record checked against TARGET's nodes, a SOURCE record against SOURCE's and
    TARGET's nodes (so every file written passes the rule again; review round 1, N1); 0 is never a node, and a 1 is exempt
    only at values 8-12, where the flags were measured (N2). So a node number is never copied unmapped or overwritten. Nozzles
    stay compared, not written (1001-P has none; only 78-SYS_007 does). The record readers give each value its byte span (fixed columns 15, 13, 13, …; a row whose
    fixed columns do not give the values read has no spans, and nothing in it is written); each report row carries its
    TARGET span and the SOURCE number, so no label is parsed;
  - never written: bend nodes 1-3 (node numbers), the node of a vector, nozzle or equipment slot, the node numbers inside a
    hanger (IHGRFREE 1-2, IHGRCN; review round 1), text fields (flange name, hanger TAG and GUID), pointers and CONTROL
    counts; no record is added or removed (M4: the engine's "Hanger record count at node" row is listed `STRUCTURAL_M4`);
  - the value is printed in the style of the field it replaces: E-format with the field's digits (CAESAR's own text in 100 %
    of the measured v14 fields), a whole number in an integer field (the hanger I13 fields IHGRFREE 3-4, IHGRNUM, IHGRTABLE,
    IHGRSHORT; a value that is not whole is not written; review round 1), or the engine's 6-significant print
    (`formatCiiWriterSig6`) in a fixed decimal field; a value of the same length goes where the old one sat, otherwise it is
    right-aligned; a value never touches the number before it when the field had a space (one digit fewer when still exact);
    a value the field cannot hold exactly is not written;
  - (review round 1) a TARGET field CAESAR wrote touching the number before it (§13.8) is not given a space: the engine's
    reader skips that record, and a space would make it read it, so the re-read would differ. Such a row is listed
    `RECORD_TARGET_NUMBERS_TOUCH`, not offered;
  - (review round 1) the report marks every changed record row the writer would not write with its reason, so the screen
    offers a tick only for rows that can be written, and a row it never offers is listed with its own reason, never
    "unticked";
  - after writing, every changed row must read back, by the reader's own decoder, with the written value in its field;
  - with engine fields in the same transfer, the engine writes first, then the record fields are patched into its new
    TARGET (other sections, same length); one audit (rule `CIIFR_M3B_EXISTING_RECORD_FIELD`) and one proof.
  - the record families start unpicked on the screen.
- **M4, structure:**
  - A restraint that exists only in SOURCE:
    - into a free slot of the TARGET node's existing block: existing slot writer, `CREATE`;
    - on a node with no block: a new block with pointer and CONTROL count, gap G8.
  - A restraint removed in SOURCE: Writer 2 delete with compaction.
  - A rigid that exists only in SOURCE: gap G8.
- (Revision 3.0) **M4a, restraints in existing blocks** (`property-transfer/transfer.js`; engine files unchanged; plan
  `step7/mct/M4-PLAN.md`, measured on seven public pairs):
  - the engine's own restraint slot operations through the same Writer 1C chain as M3a: Writer 1B, rule
    `CII_WRITER_1B_EXISTING_BLOCK_FIXED_SLOT`. `CREATE` copies the SOURCE restraint into a free slot of the one restraint
    block TARGET has at that node (its connecting node through the map); `DELETE` (mode `CLEAR`) writes the empty-slot
    values over a TARGET restraint. The file keeps its length; no block, pointer or CONTROL count is added or removed
    (a cleared slot stays in its block, as an empty slot);
  - the engine plans a slot operation only where the node's restraint count differs by exactly one; M4a applies it only
    from the node's presence row (0 to 1 restraint, or 1 to 0). A node with restraints on both sides whose count
    differs stays held by the report (§6.1);
  - only the slot operation of the row's own action and mode is applied (`CREATE` for an add, `DELETE`/`CLEAR` for a
    removal); the engine refuses, with its own codes, a node TARGET has no single restraint block at
    (`RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED`: a new block is a later step), a block with no free slot,
    a restraint with a TAG or GUID, a connecting node the map does not pair, and a node where it cannot tell which
    restraint is new or gone (`..._AMBIGUOUS`);
  - (review round 1) the engine plans each add on its own and gives it the block's first free slot, so two adds into one
    block (the two ends of one element) would take the same slot: the first in the report keeps it, the other is listed
    `RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER` (write, compare the new file again, then add it);
  - (review round 1) the engine clears the slot number of TARGET's record in the block of the node's own element; when
    TARGET keeps that record in another element's block, that slot may hold another node's restraint. A removal is
    applied only when the slot it clears holds the node being removed; otherwise it is listed
    `RESTRAINT_RECORD_NOT_IN_NODE_BLOCK`. (Revision 4.6, engine fix F2: the engine now refuses such a clear itself,
    `RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK`; the row keeps this reason, and this check stays as a second guard, §13.15);
  - (M4 plan §4) a value row takes the slot operation only together with its restraint's presence row; the value rows of
    every other restraint node map only to the node's record pairing (`COPY`); M3a took the node's first restraint
    operation, which could have been a slot operation (held then, so nothing was written);
  - measured: of the restraints only in SOURCE, 2 of 11 (EF-05 step10 to source) and 2 of 10 (BM2 step10 to source)
    fit a free slot; the rest need a new block (M4c, an engine change; Owner's word). Of those only in TARGET, 9 of 11
    (EF-05 source to step10) and 5 of 10 (BM2 source to step10) can be cleared.
- (Revision 4.0) **M4c, a new restraint block** (`property-transfer/transfer.js` `planNewBlocks`; engine change E2, new
  modules `cii-workspace-writer2-restraint-block-append-plan.js`, `-write.js`, `-validation.js`; plan
  `step7/mct/M4C-PLAN.md`):
  - when the engine refuses a ticked restraint add only because TARGET has no restraint block at its node
    (`RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED`, with the policy's `RESTRAINT_SLOT_MUTATION_AUTHORITY_REQUIRED`),
    the engine's Writer 2 rule `CII_WRITER_2_RESTRAINT_BLOCK_APPEND` appends an empty block for it into a copy of TARGET,
    as CAESAR II does (measured on 27 public files and one CAESAR-edited pair): after the last RESTRANT block; its pointer
    into the element whose TO node the restraint is at (else, at a run start, the one whose FROM node it is); the CONTROL
    restraint block count (row 2, field 4) + 1 per block; each block six copies of TARGET's own first clean empty slot
    (its exact bytes). New pointers run N+1, N+2, ... in element order. Nothing else in the file changes;
  - the copy is compared and planned again, and Writer 1B adds the restraint into slot 1 of its new block exactly as in
    M4a (so the values go through the qualified slot rule). A new block is kept only when its add is then written into it
    and every row the first plan wrote is still written; otherwise the copy is made again without it;
  - E2 gives a node a block only when no element at the node has a restraint block, TARGET has no restraint record for it,
    its owner element is the only one and has pointer 0, and after this append it touches exactly one block: a node at the
    other end of an element that gets a new block in the same transfer waits (`RESTRAINT_BLOCK_APPEND_NEXT_TO_ANOTHER_NEW_BLOCK`,
    or `RESTRAINT_NEW_BLOCK_NEXT_ROUND` when the block would make another add of the transfer unclear): write, compare the new
    file again, then add it (a chain of neighbours takes one round per link). CII v11 only; exact pointer custody; CONTROL
    must equal the block count;
  - measured: EF-05 step10 to source 9 new blocks and 2 free slots in one transfer (all 11); BM2 step10 to source 5 new
    blocks and 2 free slots, the last 3 (a chain of three neighbours) in two more rounds; BM2 source to step10 node 3379 new
    block and node 579 free slot; EF-05 supports-edits to source node 240 (SOURCE keeps its record in another element's
    block; the new file keeps it in its own TO element's block, with the same values);
  - the delete path's block-create refusal (`WRITER_2_RESTRAINT_BLOCK_CREATE_ALLOCATION_NOT_QUALIFIED`) is unchanged.
- (Revision 4.1) **M4b, a restraint block taken out** (`property-transfer/transfer.js` `planBlockDeletes`; the engine's
  existing Writer 2 delete `CII_WRITER_2_RESTRAINT_BLOCK_DELETE_COMPACTION_PLAN`, plan, write and validator, used as they
  are: no engine file changes; plan `step7/mct/M4B-PLAN.md`):
  - with the remove box ticked, when the removals of the transfer clear every occupied slot of a block and no add of the
    transfer goes into it, the engine's delete takes the block out of a copy of TARGET (a scope that applies only those
    removals): the 24 rows go, each later block moves up, an element pointer goes down by one for each block taken out
    before it, the emptied block's element points at 0, and the CONTROL count goes down. No file CAESAR II wrote has an
    empty restraint block; M4a's slot clear left one;
  - the copy is mapped (same node pairs), compared and planned again; the removals done are carried into that plan. A
    block taken out can let another removal through (its node no longer touches two blocks); when that one empties its
    block too, the same is done again on the copy (rounds, at most 6). A round is kept only when the engine plans exactly
    its blocks, its validator passes, the audit's changes give the copy byte for byte, every row written before is written
    again, and the rows still different are those before less the removals done; otherwise its removals stay slot clears
    (M4a) and say why. With new blocks too, the order is: take out, then add (M4c on the copy), then the values;
  - (review round 1) an engine refusal that names its block (a TAG or GUID left in an empty slot, a slot not of the
    expected shape, ...) keeps that block only, with its own code, and the round goes on with the others; a refusal of
    the whole file keeps them all. When the rounds run out with a block still emptied, its removals clear their slots
    and say so (`RESTRAINT_BLOCK_DELETE_NEXT_ROUND`: write, compare the new file again, then remove); (review round 2) a
    block kept in an earlier round keeps its reason, and is not tried again. A block taken out
    can let an add or a value through too (its node no longer touches two blocks); it goes into the node's other block;
  - a removal whose block keeps another restraint stays a slot clear (M4a); none on the public pairs. A removal at a node
    touching two blocks stays refused, as before;
  - measured: EF-05 source to step10 9 blocks out (203 -> 194, 178 pointers moved), 800 and 4650 still refused; EF-05
    supports-edits to source block of 90 out and node 240 into a new block; BM2 source to step10 8 blocks out in 3 rounds
    (5, then 3420 and 3590, then 3410) and node 3379 into a new block, 720 and 3140 still refused; BM2 step10 to source
    579 and 3379 out, 6 new blocks. No output has an empty block. M4a's EF-05 source to supports-edits file is unchanged
    (sha b096c474), as is M4c's EF-05 step10 to source (0058b8f6).
- (Revision 4.2) **M4d, a rigid added or removed** (`property-transfer/transfer.js` `planRigids`, `carryRigids`; engine
  change E3, new Writer 2 rule `CII_WRITER_2_RIGID_ADD_DELETE`: `cii-workspace-writer2-rigid-plan.js`, `-write.js`,
  `-validation.js`; no existing engine file changes; plan `step7/mct/M4D-PLAN.md`):
  - a rigid only SOURCE has is added on the paired TARGET element: a new RIGID row is written after the last one (CAESAR
    II's own files keep the rows out of element order, so no other pointer moves), holding SOURCE's weight and type code
    printed by Writer 1A's number format into TARGET's own last row's layout and line ending (a value that format cannot
    print exactly is refused, never rounded); the element's rigid pointer (ELEMENTS row 13, field 2) becomes the new row's
    number; CONTROL's rigid count (row 2, field 2) goes up;
  - with the remove box, a rigid only TARGET has is removed: its row goes, its element's pointer goes to 0, every rigid
    pointer above it goes down by one, and the CONTROL count goes down; as many added as removed leaves CONTROL as it was
    (not a change);
  - E3 refuses: a TARGET not CII v11; its RIGID section not read exactly (missing, a blank row), its CONTROL count not
    the row count or not right-justified, element pointers not read exactly, or rigid pointers not exactly 1..N one element
    each (the whole file); an element added that is already rigid or has a bend (no CAESAR file measured holds both), an
    element removed that is not rigid, an element listed twice, no row to copy the layout from (per element);
  - order: rigids first, on a copy of TARGET (they touch no restraint byte); then M4b's blocks taken out and M4c's new
    blocks on that copy, then the values. The copy is mapped (same node pairs), compared and planned again; it is kept only
    when E3's validator passes, the audit's changes (at TARGET's byte offsets) give it byte for byte, every row written
    before is written again and the rows still different are those before less the rigid rows done; otherwise no rigid is
    written and each says why (`RIGID_NOT_PLANNED`). An element pair that is not one element on each side
    (`RIGID_ELEMENT_NOT_UNIQUE`) or a SOURCE row that cannot be read (`RIGID_SOURCE_ROW_REQUIRED`) is listed;
  - a rigid's weight that differs (both rigid) is written by Writer 1B as before (M3a);
  - measured (synthetic, node): EF-05 with two rigids deleted and two plain elements made rigid in TARGET, SOURCE's two with
    their own weight and type: 2 added (rows 210, 211), 2 removed (TARGET rows 210, 211), CONTROL 211 as it was, about 11
    s; without the box, 2 added (rows 212, 213), CONTROL 211 -> 213; BM2 source to a step 10 with one rigid deleted and one
    added, with restraints: the rigid stage, then M4b's eight blocks in three rounds, then node 3379's new block, then 143
    rigid weights and the restraint values, proof all green, about 28 s. The files of M4a, M4b and M4c are unchanged.
- **Never written:** node numbers, coordinates and deltas, topology, OD where Writer 1B protects it (reducers), material ids, units, CONTROL options; also any row whose owner is `your pick` (unpicked), `unticked`, `element only`, `merged`, `ambiguous` or
  `reversed` without the tick, and restraint rows the pairing held (§6.1). (Revision 4.3, M4e) On a split element: its OD,
  its end data, and every row of a split held for OD or direction (§5.6).

### 7.3 Custody
- SOURCE and TARGET stay byte-equal.
- Before writing, the TARGET's sha is re-read and must equal the sha used for the map. Otherwise the result is "stale TARGET" and nothing is written (existing `CII_*_STALE_TARGET_HASH`).
- The new file is named `<TARGET name>_from_<SOURCE name>.cii` and is offered as a download, with:
  - an audit JSON (`CIIFR.TransferAudit.v1`): every changed field with its byte range, before and after, rule and owner;
    (Revision 2.8, review round 1) the rule is the operation's writer authority, and the audit also records the user's
    choices (families, the tick list, the reversed ticks and the two opt-ins); (Revision 3.0) also the remove choice and
    how many restraints were added and removed;
  - the map file. (Revision 2.8, review round 1) The map offered is the one the proof loaded: SOURCE and the new TARGET,
    so the map screen accepts it with the new file.

### 7.4 Proof after writing (automatic, shown on the page)
1. The new TARGET re-reads with the same intake: same version, same element count, CONTROL counts as planned.
2. Comparing SOURCE against the new TARGET with the same map shows **0 differences in the picked families**, except rows the user unticked.
3. Byte check: every byte outside the audited ranges equals TARGET (M3); in M4, outside the audited blocks and counts.
4. The existing round-trip validators pass (`validateCiiWriterRoundTrip`, `validateCiiWriter1CRoundTrip`).

(Revision 2.8, M3a) As built: the proof hashes the new bytes itself and compares them with the audit's sha; it re-reads
the new TARGET with the map reader and the engine intake (version and every record count of the intake summary as
before); it loads the saved map on the new TARGET and requires the same node pairs; the re-compare must show every
written row `same` and no row that was `same` before now different (rows the engine refused stay listed, not counted as
a failure); every changed byte must lie in an audited span and the length must not change. A new file the reader, the
map or the report refuses is a failed proof, never a thrown error. SOURCE and TARGET are compared with copies taken
before the run (custody). The checks are shown on the page with ✔ / ✘.

(Revision 2.9, M3b) For a record field the `owners` check requires the change to be the planned change of its one ticked
row, at the same bytes and with the planned text (TARGET held its `before` there, the new file holds its `after`), with no
engine operation, and exactly one audited change per written record row (review round 1). The validators line covers the engine's fields; when only record fields
are written it reads "not used", and it fails when the engine wrote anything the plan did not ask for. The re-read with the
engine intake also guards the record sections (it caught a full-width negative value touching its neighbour, which the
engine's reader then drops; see §13.8). When the re-read fails it names the counts that changed ("bendCount 28 -> 29"),
and each failing line says what failed (review round 1).

(Revision 3.0, M4a) Restraints added or removed: the re-read allows the two restraint counts of the intake
(`restraintNodeCount`, `restraintRecordCount`) to move by exactly the restraints added less those removed, and nothing
else to move ("record counts as planned (restraints: 1 added, 0 removed): restraintNodeCount 193 -> 194, ..."); the
re-compare requires the presence row and every value row of each added restraint to be `same`; the rows of a removed
restraint leave the compare (no restraint on either side), and the restraint family may be compared less than before by
exactly those rows, no more; each restraint added brings its one CNode row (compared once its record is paired, §6.1),
so the allowance is one row less per add (review round 1). The re-read also checks node by node: each restraint added is
one more record at its node, each removed one less, and no other node changes ("restraints not at the planned nodes:
node 80 0 -> 0 (planned 1), ..."; review round 1). The byte check is unchanged: the length stays, every changed byte
lies in an audited slot field of the operation, and the engine's round-trip validator passes.

(Revision 4.0, M4c) With new restraint blocks the proof still starts from TARGET: E2's audited changes (the CONTROL field,
the pointer fields and the appended rows, at TARGET's byte offsets) applied to TARGET must give exactly the copy the slots
were written into, and each must be one of those three kinds; the slot changes are then checked against the copy (every
changed byte in an audited span, same length). Each E2 change belongs to the ticked rows and slot operations of its nodes
(`owners`). The re-read also checks that each restraint added with a new block sits in that block and that the elements
own exactly the planned new blocks ("node 240 not in block 194, new block pointers 193"); the validators line adds E2's own
validator, which compares TARGET and the copy line by line without the writer's byte list (old rows the same, new rows the
empty-slot template, only field 4 of CONTROL row 2 and of the owners' pointer rows changed, records and counts as before).

(Revision 4.1, M4b) With blocks taken out, the proof starts from TARGET too: the block delete's audited changes (all
rounds, at TARGET's byte offsets: the CONTROL field, one change per element whose restraint pointer differs between TARGET
and the copy, one per block taken out) applied to TARGET must give exactly that copy, and E2's changes, if any, are then
proved against it. The validators line adds the engine's delete validator, run again round by round on each copy read from
its own bytes, and the copy's sha. (Review round 1) The copy the new file is built on must be that last copy, byte for
byte, and every check after it (the pointer count, the new blocks, E2's validator) reads the copy read again there, never
the planner's own; each block taken out must be cut where TARGET's block of the number listed starts. The re-read also
checks the block count (TARGET's, less those taken out, plus the new ones), that the element that owned a block taken out
points at no block (or at its own new block), and that every restraint the transfer does not write is exactly as it was,
node by node and element by element (its rows and slot; only its block number may move), so an element pointer moved to
the wrong block fails. A field moved in more than one round is one audited change, owned as in one round: the CONTROL
count and a pointer moved down by the removals of every block taken out before it, a pointer that goes to 0 by its own
block's removals only. (Review round 2) CONTROL and each element pointer is one 13-character integer field, so two moves
audited as one change, or a part of a block audited as a pointer, fail; each block listed must be owned in TARGET by the
element listed, and its rows and the audit must name that element too.

(Revision 4.2, M4d) With rigids added or removed, the proof starts from TARGET too: E3's audited changes (at TARGET's byte
offsets: the CONTROL count unless as many are added as removed, one change per element whose rigid pointer differs between
TARGET and the copy, each one 13-character integer field, one per row taken out, cut where TARGET's row of the number listed
starts, and one for the rows appended, at the end of TARGET's RIGID section) applied to TARGET must give exactly the copy;
the copy's sha must be the one audited and the one the rest of the transfer read; E3's validator is run again on the copy;
the rigids listed in the plan and in the audit must be the same; the node pairs of the copy's map must be TARGET's. The
other stages are then proved against the copy. The re-read checks every element against TARGET itself: an element added
holds SOURCE's weight and type, an element removed is not rigid, every other rigid keeps TARGET's row values (less the
weight Writer 1B wrote, proved by the re-compare), so a pointer that points at another rigid's row fails.
(Review round 1) An added rigid must also be exactly SOURCE's own row, read from SOURCE in the proof: two values, the
weight and the type of the paired SOURCE element. Each stage's audited changes are at the byte offsets of the file that
stage read (`stage` names it): the rigids at TARGET's; with rigids done, the blocks taken out (M4b) at those of the rigid
copy, then M4c's at those of the copy before it; so `audit.changes` replays stage by stage, not in one pass on TARGET.

(Revision 2.8, review round 1) Two more checks: every audited change must belong to a ticked row and to an operation the
plan applied (`owners`), and every written family must be compared at least as much as before, with the same limits
(part of the re-compare), so a row cannot pass as "same" by going uncompared. A file whose proof failed is not offered for
download; its audit is, to see why. When nothing can be written, no row says it was.

### 7.5 Listed, not written
- Rows held by §7.2, each with its reason code, appear in a "Not transferred" list (screen + CSV).
- (Revision 2.8) Codes: `UNTICKED`, `RESTRAINT_GROUP_UNTICKED`, `NO_WRITER_FAMILY` (bends to equipment: compared, not
  written in M3a), `GEOMETRY_NEVER_WRITTEN`, `ONLY_IN_TARGET_M4`, `STRUCTURAL_M4`, `HELD_PAIRING`, `NOT_MAPPED`,
  `OWNER_REVERSED_NOT_TICKED`, `NO_TRANSFER_OPERATION`, or the engine's own blocker codes. The screen shows them in words.
- (Revision 2.9, M3b) Record fields: `RECORD_NODE_FIELD_NEVER_WRITTEN`, `RECORD_TEXT_FIELD_NOT_WRITTEN`,
  `RECORD_FIELD_NOT_FIXED_WIDTH`, `RECORD_VALUE_NOT_EXACT_IN_FIELD`, `RECORD_TARGET_NUMBERS_TOUCH` (review round 1);
  nozzles `NO_WRITER_FAMILY` (equipment too before Revision 4.12); (Revision 4.12) an equipment record holding a node-like
  value: `EQUIPMENT_VALUE_LOOKS_LIKE_NODE`, every field of it. A write that cannot be done safely is refused whole:
  `CIIFR_M3B_STALE_TARGET_HASH` (records only; the engine's own check otherwise), `CIIFR_M3B_TARGET_FIELD_CHANGED`,
  `CIIFR_M3B_FIELDS_OVERLAP`, `CIIFR_M3B_ROW_NOT_REREADABLE`.
- (Revision 3.0, M4a) `REMOVAL_NOT_CHOSEN` (a restraint only TARGET has, and the remove box is off), and the engine's
  restraint slot codes (`RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED`,
  `RESTRAINT_TARGET_FREE_SLOT_REQUIRED`, `RESTRAINT_SLOT_CREATE_SOURCE_RECORD_AMBIGUOUS`,
  `RESTRAINT_SLOT_CLEAR_TARGET_RECORD_AMBIGUOUS`, `RESTRAINT_SLOT_CLEAR_METADATA_OR_CUSTODY_INVALID`,
  `RESTRAINT_CONNECTING_NODE_CORRESPONDENCE_REQUIRED`, ...), shown in words. `ONLY_IN_TARGET_M4` stays for the other
  families. (Review round 1) `RESTRAINT_FREE_SLOT_TAKEN_IN_THIS_TRANSFER` and `RESTRAINT_RECORD_NOT_IN_NODE_BLOCK`
  (§7.2); a refused removal is worded as a removal ("... so it is not removed"), not as an add that needs a new block.
- (Revision 4.0, M4c) E2's own refusals: `RESTRAINT_BLOCK_APPEND_V11_REQUIRED`, `..._POINTER_CUSTODY_REQUIRED`,
  `..._RESTRANT_SECTION_INVALID`, `..._CONTROL_COUNT_MISMATCH`, `..._CONTROL_COUNT_NOT_RIGHT_JUSTIFIED` (review round 1: the
  count is only overwritten in CAESAR II's own right-justified layout), `..._EMPTY_SLOT_TEMPLATE_REQUIRED`, `..._POINTER_OVERFLOW`,
  `..._NODE_INVALID`, `..._NODE_HAS_BLOCK` (blocks on two elements at the node), `..._NODE_HAS_RECORD`, `..._OWNER_NOT_UNIQUE`
  (a branch), `..._OWNER_HAS_BLOCK`, `..._NEXT_TO_ANOTHER_NEW_BLOCK`; and `RESTRAINT_NEW_BLOCK_NEXT_ROUND`,
  `RESTRAINT_NEW_BLOCK_NOT_PLANNED` (the copy's map, validator or re-plan disagreed, or the engine refused on the copy path:
  nothing appended, and the rest of the transfer is still written; review round 1, S2). All in words. The
  result lists each new block ("node 910 on element 909-910 (block 193)"); the audit adds `newBlocks` (rule, blocks,
  validator, the copy's sha) and names TARGET, not the copy.
- (Revision 4.1, M4b) A removal that empties its block but keeps it (written as a slot clear) says why:
  `RESTRAINT_BLOCK_KEPT_FOR_ADD` (an add of this transfer goes into that block), `RESTRAINT_BLOCK_DELETE_NOT_PLANNED` (the
  copy's map, validator, byte replay or re-plan disagreed, or the engine refused on that path), or the engine's own delete
  code (`WRITER_2_RESTRAINT_SHARED_POINTER_ALIAS_UNQUALIFIED`, `..._DELETE_UNIQUE_OWNER_REQUIRED`, `..._BLOCK_METADATA_RESIDUE`,
  `..._CONTROL_BLOCK_COUNT_MISMATCH`, ...), all in words; (review round 1) `RESTRAINT_BLOCK_DELETE_NEXT_ROUND` (the rounds
  ran out); TARGET not read exactly enough (`..._TARGET0_SHA256_MISMATCH`, `..._TARGET0_BYTE_CUSTODY_REQUIRED`, ...) has one
  sentence, with its code (review round 2), and any other engine delete code is shown in a sentence with its code. The result lists each block taken out
  ("node 910 on element 909-910 (block 26)", TARGET's block numbers); the audit adds `deletedBlocks` (rule, blocks, rounds with each copy's sha
  and validator, bytes removed, pointers moved) and (review round 2) `blocksKept`: each removal whose emptied block stays,
  node by node, with its code, also when no block is taken out.
- (Revision 4.3, M4e) On a split element: `SPLIT_ELEMENT_END_DATA_HELD` (its rigid, SIF, bend, reducer, flange or
  allowables) and `SPLIT_PIECE_OD_NOT_WRITTEN`; a split held whole: `SPLIT_PIECES_SIZE_DIFFERS`, `SPLIT_PIECE_REVERSED`,
  `SPLIT_PIECE_SHARED`. The proof adds one line when the map has split elements: every split
  element has the same pieces (numbers, FROM and TO, in order) on the new TARGET, or `SPLIT_PIECE_NOT_AS_PLANNED`; each
  written piece row is proved "same" by the re-compare and every other byte by the byte check (§7.4).
- (Revision 4.2, M4d) A rigid not added or removed says why: `REMOVAL_NOT_CHOSEN` (only TARGET has it, the box is off;
  worded as a rigid), `RIGID_NOT_PLANNED` (the copy's map, validator, byte replay or re-plan disagreed, or the stage is off),
  `RIGID_ELEMENT_NOT_UNIQUE`, `RIGID_SOURCE_ROW_REQUIRED`, or E3's own code (`RIGID_E3_V11_REQUIRED`,
  `..._RIGID_SECTION_INVALID`, `..._CONTROL_COUNT_MISMATCH`, `..._CONTROL_COUNT_NOT_RIGHT_JUSTIFIED`,
  `..._POINTER_CUSTODY_REQUIRED`, `..._POINTERS_NOT_ONE_PER_ROW`, `..._ROW_TEMPLATE_REQUIRED`, `..._POINTER_OVERFLOW`,
  `..._ELEMENT_INVALID`, `..._ELEMENT_LISTED_TWICE`, `..._ELEMENT_ALREADY_RIGID`, `..._ELEMENT_NOT_RIGID`,
  `..._ELEMENT_HAS_BEND`, `..._VALUE_NOT_PRINTED_EXACTLY`, and (review round 1) `..._ROW_TEMPLATE_NOT_TWO_FIELDS`: TARGET's
  last rigid row holds text after its two fields, which a new row would carry; `..._TYPE_NOT_KNOWN`: a type that is not a
  whole number 0-4), all in words. (Review round 1) SOURCE's rigid row must hold exactly two values (else
  `RIGID_SOURCE_ROW_REQUIRED`); a row that already says why keeps its reason if a later step fails. The result lists each rigid added (for example
  "element 40-50 (weight 250, type 2, row 210)") and removed ("element 150-160 (row 210)", TARGET's row numbers); the audit adds
  `rigids` (rule, added, removed, validator, the copy's sha, bytes changed, pointers moved) and names TARGET, not the copy.

---

## 8. Existing logic used, and how

| Need | Existing logic (XCU main a1af1560) | How it is used | Change |
|---|---|---|---|
| Read CII bytes, sha, families | `tabs/cii-workspace/cii-workspace-intake.js` `intakeCiiWorkspaceDocument` -> `parser/caesar-parser.js` `parse` + `parser/sections/*` | Both files, once; shared by Map, Report, Transfer | Fix G1 |
| Geometry in plant mm | `cii-workspace-method-c-original-geometry.js` `buildOriginalGraph` | Map input (deltas + COORDS) | none |
| Candidates, residuals, witnesses, statuses | `cii-workspace-method-c-candidates.js` `findMethodCCandidates` | Pass 1 and pass 2 with the identity pose, once per pair of placed pieces with a placeholder anchor (§5.2); the wrapper merges the candidates and adds the SRSS cut, rules (a)/(b) and the repeats | none to the engine; new wrapper module |
| Rigid fit when frames differ | `cii-workspace-method-c-registration.js` `registerMethodC` (+ `-rigid-fit.js`) | Anchors (1 or 3+) | none |
| "Selected pair" text | `prototypes/ciifr-map/view.js` `readableSelection` (layout) | Details panel for any map or report row | M1: `map.js` `selectedPairText` writes the same lines from a map row (`readableSelection` needs the CIIFR_GEO result object) |
| Element pairing, deltas, compare model | `cii-workspace-core.js` `createCiiWorkspacePreview` with `anchorPairs` = the node map and `anchorPairMode: 'INDEPENDENT_SEEDS'`; `-engineering-delta.js`, `-writer1b-deltas.js`, `-restraint-transfer.js`, `-restraint-slot-transfer.js`, `-writer1c-sif-deltas.js`, `-compare-review.js` | Report rows. M0: authority `READY INDEPENDENT_MANUAL_SEEDS_READY`; 19 935 compared properties; 16 changed rows on the test pair | Fix G1, G3, G4 |
| Transfer plan and writers | `createCiiTransferPreview` (`-transfer-plan.js`), `applyCiiWorkspaceTargetWriter1B/1C/2`:<br>• Writer 1B: fixed fields.<br>• 1C: SIF items 3/4 on v11.<br>• Restraint slot transfer: copy into an existing slot, or add into a free slot of the node's existing block.<br>• Writer 2: restraint delete with compaction, hanger delete, node-name relocation, composite.<br>• v11/v14 bridge. | Transfer: the user's picks become the review input; the matching writer writes | Fix G4 (review input from the picks; this also gives rigid weight its operation); a brand-new restraint block (node without one), new SIF and new hanger are blocked today (G8) |
| Round-trip validation | `cii-workspace-writer-validation.js`, `-writer1c-validation.js` | §7.4 step 4 | none |
| Restraint record pairing | `cii-workspace-restraint-pairing.js` `pairCiiRestraintRecords` | §6.1 | none |
| Tab host and file intake UI | `cii-fnr-vnext/ui/app.js` (tab list), the tab buttons in `docs/cii-fnr-vnext.html`, `property-transfer/panel.js` | The "Property Transfer" tab becomes "Compare & Transfer" | Version gate: accept 11 and 14 (G6) |
| Pages delivery | The VNext page is served from `docs/`; its UI files have served copies there. The engine copies under `docs/tabs/cii-workspace/` are **not** current (22 files differ from `tabs/cii-workspace/`, e.g. the served `cii-workspace-core.js` has no `INDEPENDENT_SEEDS`), and `prototypes/ciifr-map/view.js` has no served copy | The new tab imports the engine from the repo-root `tabs/cii-workspace/` and `prototypes/ciifr-map/`, as CIIFR_GEO's `geo-tab.js` does; only the new tab's own UI files get served copies (byte-equal). The old served engine copies are not used and not refreshed here | none to the engine; browser check that the seed path (`INDEPENDENT_SEEDS`) runs on Pages |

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
- Scripts: scratch scripts, not committed (`make_pair.py` writes the edited TARGET and an edits manifest; two small node scripts ran the map and the compare). M1 commits `make_pair.py`'s logic as the synthetic pair generator test helper (§12.1), so M0 can be rerun from the repo.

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
- **G1** The shared parser drops the first element record on EF-05. **Closed in M2.**
  - Cause: EF-05's first element (10->30) stores OD 0. `parser/sections/elements.js` checked every 15-row block header
    with `OD > 10` (a guess needed only by the legacy scan that looks for element starts), so it gave up the fixed 15-row
    layout, and the legacy scan then skipped that first record: 615 of 616.
  - Fix: in the fixed 15-row layout the row position marks the header, so OD only needs to be a finite number ≥ 0; an
    element with OD 0 is flagged `odNotStored`, and `parser/validator.js` lists it as a warning instead of the "DIAMETER
    absent" error (which stays for the XML path). Served copies under `docs/parser/` are kept byte-equal.
  - Effect on other tabs: they now see EF-05's first element (OD 0) where before they did not; the regression set (the
    tests that use the parser or the CII Workspace) is run on main and on M2 and compared: no test result changed.
  - Effect on every CII file in the repo (40 tracked .cii files, parser output before and after, M2 review):
    - the EF-05 family (EF05 source, broken-pipe, supports-edits, EF05-on shared-points, step10): +1 element (10->30);
      every element position moves by (0, 25.4, 152) because node 10 is now the first node (origin); the legacy-fallback
      warning is gone;
    - `output.cii` and `docs/output.cii`: 0 -> 65 elements, all with OD 0, so the file now reads with 65 "OD stored as 0"
      warnings where before it gave "no element blocks";
    - every other file: the same elements and nodes.
  - Kept as a warning, not an error: an all-OD-0 file is still read; the warning tells the user why sizes are missing.
- **G2** Same-place ambiguity at 7 mm: closed by rule (b), §5.3.
- **G3** Closed in Revision 2.7: hangers, nozzles and equipment compared since M2b-4 (§6.2.4; the hanger `PARSE_ERROR` once seen on EF-05 no longer happens on main, so no engine change was needed). Expansion joints, uniform loads, wind and offsets are never compared (layout not measured, named when present). Bends: compared since M2b-1 (§6.2.1); reducers, flanges, allowables since M2b-2 (§6.2.2); displacements and forces since M2b-3 (§6.2.3). Still open: none of the row 10 families is measured on v14 (a v14 file with any is BLOCKED, named).
- **G4** Process and rigid differences produce no transfer operation unless the review input selects them. The review input is to be built from the user's picks. The writers exist (Writer 1B writes rigid weight too).
- **G5** Closed in review round 1: the rigid-weight writer is Writer 1B (`WEIGHT_RIGID | Rigid weight`); only the review input is missing (G4).
- **G6** The Property Transfer tab's version gate (v14 only).
- **G7** Speed: about 16-18 s per compare for 617 nodes in node (55 s measured on 3 Dec with the map as 617 seeds).
  - M2: with the map as the correspondence (§6.3), EF-05 map + report takes about 0.6 s + 3.4 s in the browser, in a
    Worker with progress. The Writer 1B step (about 2 s: one pass over all rows per element, then a sort) is the largest
    part left; it is engine code and unchanged.
  - Measured 3 Dec (self-pairs, every property compared; node, quiet machine): EF-05 0.5 s + 2.7 s, BM2 0.4 s + 1.9 s,
    RMS-BLOW-1 0.05 s + 0.5 s; the demo pair in the browser 2.5 s for the report. WSW once the Owner confirms it is public.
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
All numbers in the mock-ups below are illustrative. (In the map mock-up, 3150's runner-up is 0.5 mm farther, under the 1 mm clear gap, so it waits for a pick.)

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
│ same place 604 · moved 1 · your pick 1 · element only 2 · only in SOURCE 3 · only in TARGET 26  │
│ Filter [all ▾]  Find node [     ]                       [Download map JSON]  [Load map JSON]    │
├──────┬──────────┬──────────┬────────────┬────────┬────────┬────────┬──────────────────────────┤
│  ✓   │ SOURCE   │ TARGET   │ status     │ ΔX mm  │ ΔY mm  │ ΔZ mm  │ other candidates          │
│  ✓   │ 2910     │ 3000     │ same place │  0.00  │  0.00  │  0.00  │ —                         │
│  ✓   │ 2920     │ 3010     │ moved      │ 40.00  │  0.00  │  0.00  │ —                         │
│  ○   │ 3150     │ ?        │ your pick  │        │        │        │ 3240 (2.5) · 10170 (3.0)  │
├──────┴──────────┴──────────┴────────────┴────────┴────────┴────────┴──────────────────────────┤
│ Selected pair · candidates, residuals and witnesses                                            │
│ SOURCE NODE 2920 → TARGET NODE 3010   moved                                                    │
│ ΔX 40 · ΔY 0 · ΔZ 0 mm    Other NODE candidates: none                                          │
│ SOURCE ELEMENT witnesses: ELEMENTS#216:15rows:3226-3240 · ELEMENTS#217:15rows:3241-3255        │
│ TARGET ELEMENT witnesses: ELEMENTS#231:15rows:3451-3465 · ELEMENTS#232:15rows:3466-3480        │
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
│           [ ] remove restraints and rigids only TARGET has (M4a, M4d)                            │
│           Ticked: restraints and rigids only TARGET has are removed. A restraint block left      │
│           empty is taken out, and the later blocks and rigids are renumbered, as CAESAR II does. │
│ Rows: 8 ticked · 0 unticked · 2 not transferable (see list)                                    │
│ Structural: 1 restraint to add (into a free slot, or a new block where the node has none) ·    │
│             1 rigid to add · 2 split pieces to write                                           │
│                                                            [ Write new TARGET CII ▶ ]           │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ✔ Written EF05_revB_from_EF05_revA_edited.cii · 8 fields · 112 bytes changed                   │
│ Rigid(s) added: element 40-50 (weight 250, type 2, row 212)                                    │
│ Restraint(s) added into a free slot: 1 (node 240 ...)                                          │
│ Split element(s) written per piece: 10->30 -> 10->90000, 90000->30 (T1, P1)                    │
│ ✔ Re-read: v11 · 639 elements · CONTROL counts as planned                                      │
│ ✔ Re-compare: Process 0 · Restraints 0 · Rigids 0 differences                                  │
│ ✔ Bytes outside the 8 fields equal TARGET                                                      │
│ [Download CII]  [Download audit JSON]  [Download map JSON]   Not transferred (2) ▸            │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

(Revision 4.4, U3) Before Write, the "Structural" line counts, from the ticked rows, the restraints and rigids to add, those
to remove (only with the remove box; with it off it says how many only TARGET has), and the split pieces to write; whether an
add goes into a free slot or a new block, and whether a removal empties its block, the engine decides when writing, so the
line says "or". A restraint is written whole: one unticked row of it holds it, and the line says how many are held. After Write, one line per kind of structural change, in the order the transfer makes them: rigids added and
removed (M4d), restraint blocks taken out (M4b), new blocks (M4c), restraints added into a free slot and removed, with how
(M4a, M4b), split elements written per piece (M4e). A hint under the remove box says what the box does.

### 10.6 UI roadmap

| UI step | Screens | Delivered with |
|---|---|---|
| U0 | Screen 1 + 2 (load, settings, map table, Selected pair, map download, demo pair button) | M1 |
| U1 | Screen 3 (report, filters, CSV/JSON, details) | M2 |
| U2 | Screen 4 for existing fields (families, rows, write, proof panel, downloads) | M3 |
| U3 | Screen 4 structural options ("remove what is only in TARGET", new blocks) | M4; **delivered 15 Dec** (Revision 4.4): the structural line before Write, one result line per structural change, the remove-box hint |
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
| **M1** | Map: wrapper module (passes, rules (a)/(b), anchors, element map, map JSON) + U0; synthetic pair generator committed as a test helper | XCU `property-transfer/map.js` (new), `panel.js`, `app.js` and `docs/cii-fnr-vnext.html` tab label, served copies of the new UI files; version gate 11 + 14 | G2, G6 | §12 M1 tests pass; demo pair maps 617/617 on itself |
| **M2** | Report: the CII Workspace fed with the map; G1 fixed; families of §6.2 rows 1-6 + 12; U1 | XCU `property-transfer/report.js` (new); the parser file where G1's cause is found (to be found first) with regression | G1, G7 (Worker) | test pair: exactly the expected rows of the edits manifest, nothing else. Each field edit gives 1 row in its family; a moved node gives GEOMETRY rows only (its position and the vectors of the elements touching it), all listed in the manifest |
| **M2b** | Report: remaining families (rows 7-11) | XCU parser sections + delta modules | G3 | per-family synthetic edits shown exactly |
| **M3** | Transfer into existing fields + proof panel; U2 | XCU `property-transfer/transfer.js` (new); review input from picks (Writer 1B, incl. rigid weight) | G4 | §7.4 proof passes on the test pair, BM2 and RMS-BLOW-1 (WSW once confirmed public); Owner opens the result in CAESAR II |
| **M3a** | (Revision 2.8) M3 for the engine-written families (process, wall, restraint values, rigid weight, node names, SIF values) | XCU `property-transfer/transfer.js`, `transfer-worker.js`, `transfer-view.js` (new, served copy), `report-view.js` (`onReport`, N4), page section | G4 | **Built 6 Dec**: proof on the demo pair, BM2, RMS-BLOW-1, S1 (v14); CAESAR II check open (§12.6) |
| **M3b** | Transfer of auxiliary record fields (bends, reducers, flanges, allowables, displacements, forces, hangers; nozzles and equipment compared, not written, until their fields are named; (Revision 4.12) equipment written by place, `equipment-rule.js`, §7.2) | XCU `property-transfer/record-writer.js`, `record-spans.js` (new); spans in `aux-records.js`, `miscel-records.js`; rows in `aux-compare.js`, `vector-compare.js`; `transfer.js`, `report-text.js`, `transfer-view.js`, page | — | **Built 6 Dec** (Rev 2.9): proof on RMS-BLOW-1 (v11), S1 (v14), SOURCE 3 (v11), synthetic hangers (review round 1: node fields, integer fields, touching rows) |
| **M4** | Structural transfer (add/remove restraint, rigid, …) and the split-element decision (§5.6); U3 | XCU, existing slot writer + Writer 2 routes; new-block writer | G8 | **Done 15 Dec** (Revision 4.4): M4a, M4c, M4b, M4d, M4e merged and live (rows below in delivery order); U3 delivered; one CAESAR II pack for M4 (`step7/mct/caesar-pack-m4-all`, outside the repo; §12.6): BM2 with every stage in one transfer, EF-05 in two transfers (blocks taken out and a new block; free slots and new blocks) |
| **M4a** | (Revision 3.0) Restraints added into, or removed from, the existing restraint blocks of TARGET (engine slot writer, Writer 1B) | XCU `property-transfer/transfer.js`, `report-text.js`, `transfer-view.js` (served copy), page (remove box) | G8 (part) | **Built 6 Dec**: proof on EF-05 source/supports-edits/step10 and BM2 source/step10, both ways; CAESAR II check open (§12.6). Next: M4c new restraint block (engine change E2, Owner's word) |
| **M4c** | (Revision 4.0) A restraint added where TARGET has no restraint block: the engine appends a new, empty block (E2), then Writer 1B fills it | XCU engine (new): `cii-workspace-writer2-restraint-block-append-plan.js`, `-write.js`, `-validation.js`; `property-transfer/transfer.js`, `transfer-view.js` (served copy) | G8 (restraints) | **Built 7 Dec**: proof on EF-05 step10/supports-edits to source and BM2 both ways; CAESAR II check before merge (§12.6) |
| **M4b** | (Revision 4.1) A removal that empties its restraint block takes the block out (the engine's existing Writer 2 delete, as it is) | XCU `property-transfer/transfer.js`, `transfer-view.js` (served copy), page intro | G8 (restraints) | **Built 7 Dec**: proof on EF-05 and BM2, both ways, with M4c; CAESAR II check before merge (§12.6) |
| **M4d** | (Revision 4.2) A rigid added (a new RIGID row after the last one, SOURCE's weight and type) or removed (with the remove box; later rigids renumbered): engine change E3 | XCU engine (new): `cii-workspace-writer2-rigid-plan.js`, `-write.js`, `-validation.js`; `property-transfer/transfer.js`, `report-text.js`, `synthetic-pair.js` (RIGID), `transfer-view.js` (served copy), page (box and intro) | G8 (rigids) | **Built 8 Dec** on synthetic EF-05 and BM2 pairs (no public pair has one): proof all green; CAESAR II check before merge (§12.6) |
| **M4e** | (Revision 4.3) Elements split in TARGET (§5.6): element-wide values per piece, one geometry sum row, end data held | XCU `property-transfer/report.js`, `report-text.js`, `transfer.js`, `synthetic-pair.js` (SPLIT_ELEMENT), `transfer-view.js` (served copy), page (hints) | G8 (split elements) | **Built 11 Dec** on synthetic EF-05 and RMS-BLOW-1 splits (no public pair has one): proof all green; no engine change |

---

## 12. Test requirements

### 12.1 Fixtures
- **Public models:** EF-05, BM2, RMS-BLOW-1, as step 10 CII v11 (XCU holds BM2 and RMS-BLOW-1 as XML; their CII is made
  by 3DC step 10). WSW (3DC `Benchmarks/WSW-2-RE-AFC*`) joins only after the Owner confirms it is public.
  - v14 copies are made with XCU's existing v11->v14 converter (`converters/scripts/cii-v11-v14-upstream`), so mixed pairs are tested.
  - Private Owner models are used only on the Owner's machine and never committed.
- **Synthetic pair generator** (test helper, from `make_pair.py`):
  - takes a CII and an edit list;
  - writes TARGET plus an edits manifest.
  - Edit kinds: field value (any family), node moved by d mm (a pair of DX changes), component deleted / added (renumbering), restraint added / removed, frame shift (all COORDS + d).
- The demo pair button loads EF-05 + a fixed edit set, shipped under the tab's served folder. Public data only.
  - M1: the edit set is `property-transfer/demo-pair.json`; the SOURCE is the repo fixture `fixtures/uxml-v2-transfer/EF05-on/step10.cii`
    (served by Pages, not copied); the page builds TARGET with the generator (`property-transfer/synthetic-pair.js`, shared by
    the tests and the demo), byte-equal to the node run.

### 12.2 Unit tests (node --test), per step
- **M1 Map:**
  - self-pair of each fixture: all same place, 0 to pick (BM2 needs rule (c) for its 6 pairs of coincident nodes);
  - rule (c): coincident nodes with different neighbours map; with the same neighbours they stay your pick;
  - moved 5 mm -> same place with residual 5; moved 40 mm -> moved;
  - two nodes 3 mm apart -> rule (b) maps both correctly; runner-up 0.5 mm farther -> your pick;
  - SRSS: node shifted (5, 5, 5) = 8.66 mm -> moved; shifted (4, 4, 0) = 5.66 mm -> same place; shifted exactly 7.00 mm -> same place;
  - deleted component -> its nodes "only in SOURCE", and the pairs after it keep the right partners although their numbers shifted;
  - frame shifted 1000 mm -> anchor request; with 3 anchors, all same place;
  - reversed, split and merged elements -> their statuses;
  - map JSON round trip, and refusal when a sha does not match; reload with different settings re-runs and lists changed picks;
  - an unticked auto pair stays unticked through the JSON and is not used;
  - tolerance limits enforced (`movedMm` > `samePlaceMm`, ranges of §5.3 and §5.4);
  - pass 2 never offers a TARGET node reserved by a pass-1 "your pick" row;
  - refusals of §5.1: version 15, `#$` section out of order, NUMELT mismatch, non-mm units, UNITS differ;
  - element only: a SOURCE node removed in TARGET but on a TARGET element -> element only with element and station;
  - relative piece without COORDS -> listed until anchored; one anchor -> shift only; anchors across two pieces refused;
  - duplicate FROM->TO elements: same count paired in order; different count -> ambiguous;
  - restraints: several records paired by GUID / tag / CNode / direction; tie or different count -> held;
  - CNode compared through the map; unmapped CNode -> held.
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
  - (Revision 4.3, M4e, `ciifr-property-transfer-m4e.test.mjs`, on splits made by the generator's `SPLIT_ELEMENT`): the
    generator's pieces, CONTROL and RRMAT read back on their own, and its refusals; T1, P1 and wall per piece on EF-05;
    SIF, rigid and reducer held once with no false "only in SOURCE"; pieces of different OD and a reversed piece held;
    the geometry sum row; merged still listed; T1, P1 and wall written to 2 pieces (EF-05) and 3 pieces (RMS-BLOW-1) and
    proved; one piece unticked; OD and end data not written, with words; proof failing on a piece put back, a piece
    split again and a piece vector changed.
- **M4:** CONTROL counts and pointers re-read; deleting then re-adding gives the original values. (Revision 3.0, review
  round 1) Not the original bytes in M4a: the slot writer prints in its own format (`1.000000` is written `1.00000`),
  risk 7.
  (Revision 4.0, M4c) Engine (E2): the plan's owner, order and refusals; the write's three kinds of change, rebuilt
  independently; the validator naming a moved old block, a wrong pointer, a wrong count, a stray byte and a non-template
  row. Transfer: the four public pairs above with the engine's read of the new file (SOURCE's values at every added node, each
  new-block restraint in slot 1 of its block) and a line-by-line check against TARGET; BM2 step10 to source round by round
  until nothing waits; a new block that would make another add unclear waits; `newBlocks: false` keeps M4a exactly.
  (Revision 4.1, M4b) Transfer: the four public pairs with removals that empty their block (EF-05 source to step10,
  supports-edits to source; BM2 both ways), each with the engine's read of the new file (no empty block, every other
  restraint as in TARGET), the rounds of BM2 source to step10, a block an add goes into kept, a refused round kept as M4a,
  `blockDelete: false` keeping M4a exactly, and the files of M4a and M4c unchanged.
  (Review round 1) A per-block engine refusal among nine blocks (eight taken out), the rounds limit
  (`RESTRAINT_BLOCK_DELETE_NEXT_ROUND`), BM2 with the ticks the screen sends (the same eight blocks), the owners of a
  pointer moved in three rounds, and a copy that is not the rounds' last (an aliased owner pointer) failing the proof.
  (Review round 2) The rounds limit keeping an engine code; `blocksKept` in the audit; and, failing the proof, a pointer
  audited as moved that did not move, two moves audited as one change, and a block named as another element's (in the
  plan, its rows and the audit; in the audit alone; in the rows alone).
  (Revision 4.2, M4d) Engine (E3, `cii-workspace-writer2-rigid.test.mjs`): the plan's rows, pointers and CONTROL on EF-05;
  each element refusal and each whole-file refusal (v14, CONTROL count, CONTROL not right-justified, two elements on one
  row, no row to copy); the write's four kinds of change line by line and read again; as many added as removed (no CONTROL
  change); BM2; the writer's sha and plan checks; the validator failing on a stray byte in a kept row, a new row, a new
  row's line ending, CONTROL, a pointer, another line, and the writer's lists. Transfer (`ciifr-property-transfer-m4d.test.mjs`):
  the synthetic EF-05 pair with and without the box, the stage off, a bend refused, BM2 with restraints (the stage order),
  each line read again by the engine, the proof's tampers (a pointer audited as another value, as two changes, or left
  out; another copy's sha; the writer's plan naming another element; an added rigid's values; the plan and the audit
  disagreeing; a removal at another row; no stage given; an untouched rigid changed), the screen's ticks and words.

### 12.3 Deliberate breaks (each must make a test fail)
- Rule (b) off.
- Rule (a) without the "no other SOURCE node claims it" check.
- Clear gap check removed from rule (b).
- Pass-1 "your pick" TARGET nodes not reserved in pass 2.
- Restraint records paired by slot order.
- Pass 2 run on all nodes instead of the leftovers.
- Tolerance applied per axis instead of SRSS distance (the (5, 5, 5) test must fail).
- Pass 1 run once instead of repeated.
- Rule (c) off; rule (c) without the neighbour check.
- Element map ignoring direction.
- Pointer number compared.
- G1 reverted.
- One family's rows dropped.
- Writer writing outside the audited range.
- Stale-sha check removed.
- Re-compare skipped.
- (Revision 4.0) E2: the owner taken from the FROM end; the neighbour check off; the template not checked as empty; the
  CONTROL or pointer preimage not checked; the validator's line, template or pointer check off. Transfer: the new-block
  request not limited to the engine's own refusal; a new block kept although its add was not written into it; E2's
  changes not proved against TARGET; the new-block pointer check off; E2's validator ignored.
- (Revision 4.1) M4b: a block taken out although a restraint stays in it; a block an add goes into taken out; the rounds
  stopped after one; the carried removals dropped or not counted; the audit's changes not proved against TARGET; the
  pointer count or the block count not checked; the delete validator ignored; the check of untouched restraints off.
- (Revision 4.1, review round 1) M4b: the copy not tied to the rounds' last copy; the planner's document used for the
  pointer count or the new blocks; the owner of a block taken out not checked; the block numbers not checked against the
  cuts; a per-block refusal keeping every block; the rounds limit not worded; a pointer to 0 owned by every round.
- (Revision 4.1, review round 2) M4b: a block kept before tried again; the codes of blocks kept not in the audit; the
  change fields, the owners in TARGET, the audit's blocks or the rows' element not checked; TARGET's codes without the code.

- (Revision 4.3) M4e: see `step7/mct/ledger-m4e` for the list (split element compared as one row, geometry per piece kept,
  an end family not held, the size or direction check removed, OD tickable on a piece, the proof's split line removed,
  the generator's pointers not moved to the last piece, and more).
- (Revision 4.2) M4d: E3 adds a row in element order, or anywhere but the end; a removal leaves its row, or moves no
  pointer above it, or moves those below too; CONTROL not moved, moved when as many are added as removed, or moved by
  one whatever the count; a value rounded; a bend or an already rigid element accepted; the validator blind to a kept row,
  to the line ending or to another pointer; the transfer's adds from TARGET's row, or its removals without the box; the
  stage after M4b; the copy not checked against the audit or its validator; the proof's cut, append, owner, re-read or
  sha checks off.

### 12.4 Browser (local copy, then live Pages)
- The tab opens; the other six tabs are unchanged.
- The demo pair loads, maps, reports and transfers.
- Downloads are byte-equal to the node test outputs.
- No console errors.

### 12.5 Performance
- EF-05 map + report under 5 s in the browser (Worker, progress shown).
- BM2 and RMS-BLOW-1 (and WSW once confirmed public) are measured and recorded. Regressions over 20 % fail.
- (Revision 2.8) Transfer, measured 6 Dec: EF-05 demo pair about 10 s in the browser (Worker, progress shown: compare
  again about 4 s, write about 2 s, proof about 5 s); RMS-BLOW-1 about 1-2 s, S1 under 1 s in node. No target is set yet;
  reusing the report's engine run in the same Worker would save about 4 s (open point §13).
- (Revision 4.9) **Engine fix F4 (17 Dec 2026).** Measured on main (plan `step7/mct/speed-plan/SPEED-PLAN.md`): a compare
  costs 3-4 s and a transfer runs one after each structural stage, one per block-delete round and one in the proof (BM2
  with every stage: 7); five engine sorts of the delta rows took about 30% of it, as each comparison built two key strings
  and called `localeCompare(…, undefined, { numeric: true })`. Each now builds one key per row and compares with a
  cached `Intl.Collator(undefined, { numeric: true })`, one per file (what `localeCompare` with those arguments uses; the sort is stable),
  so the order is the same. Same delta sets and reports on four public pairs (recorded sha256 of main, test
  `ciifr-engine-f4-row-order.test.mjs`); same NEW file, rows, proof and new map on the three M4 pack inputs. Transfer in
  node, main to F4: BM2 with every stage 32.6 s to 25.5 s (-22%), EF-05 blocks out and a new block 24.9 s to 17.8 s (-29%), EF-05 free slots and new blocks 22.6 s to 16.3 s (-28%); the report alone (speed.mjs, a file against
  itself): EF-05 2.9 s to 1.6 s, BM2 1.9 s to 1.0 s, RMS-BLOW-1 0.46 s to 0.27 s. Next (S1, CIIFR code only): fewer compares
  per transfer.
- (Revision 4.10) **S1 (17 Dec 2026), CIIFR code only.** (a) The block-delete rounds stay. BM2 with every stage needs three
  (nodes 120, 210, 280, 3430, 3600; then 3420, 3590; then 3410), because the engine plans a removal only where the
  node's restraint block is unique (`RESTRAINT_TARGET_EXISTING_BLOCK_UNIQUE_POINTER_REQUIRED`), and a node between two
  restrained elements gets there only when its neighbour's block is out. Each round needs the engine's plan on the new
  copy. (b) `loadNodeMap` (`map.js`) made the map twice, once to check the saved picks and unticks and once to apply
  them. A transfer reloads the user's map once per stage copy and in the proof; when the user picked or unticked no pair
  (as on the M4 packs), nothing is carried and the first map is used; otherwise the map is made again, as before (test
  `ciifr-property-s1-map-reload.test.mjs`, which counts the calls). Same NEW file, rows, proof and new map on the three
  M4 pack inputs. Transfer in node, main to S1, two runs: BM2 with every stage 26.8 s to 24.8 s and 26.3 s to 22.8 s
  (-8%, -13%), EF-05 blocks out and a new block 22.0 s to 19.2 s and 17.1 s to 15.9 s (-13%, -7%), EF-05 free slots and
  new blocks 20.1 s to 18.0 s and 16.2 s to 14.6 s (-11%, -10%); the machine varies between runs by more than that. The rest is in the engine (profile, BM2): the review `Set`s rebuilt for every
  operation (`cii-workspace-transfer-plan.js`, about 3.4 s), the scope sort with `localeCompare` (`-transfer-scope.js`,
  2.3 s), the nearest-node sort for every SOURCE node (`-method-c-candidates.js`, about 4.4 s), and the pure-JS sha256 and
  byte copy on every intake (3.4 s). F5 would fix the first three with the same results, on the Owner's word.
- (Revision 4.11) **Engine fix F5 (17 Dec 2026).** (1) `cii-workspace-transfer-plan.js`: the review's rejected, locked and
  reviewed id sets are made once per call of an operation builder (`reviewAuthorityFor`, `rowAuthorityFor`; the builders
  are synchronous); they were made again for every row. (2) `cii-workspace-transfer-scope.js`: the operations are ordered
  with one key each and a cached `Intl.Collator(undefined, { numeric: true })` (as F4). (3)
  `cii-workspace-method-c-candidates.js`: the nearest TARGET node of each SOURCE node is found in one pass under the same
  `rank` (distance, then id), keeping the first of equals, where every TARGET node was sorted. Served copies the same.
  Same node maps on four public pairs, same method-c rows on three pairs and two tolerances, same transfers (rows, NEW
  file, proof, audit, new map) on the EF-05 demo pair and BM2; the authority lookups answer as the rules they replace for
  every combination (test `ciifr-engine-f5-speed.test.mjs`). Transfer in node, main (with F4) to S1 + F5: BM2 with every stage 24.4 s to 16.0 s (-35%), EF-05 blocks out 17.1 s to 13.9 s (-19%), EF-05 free slots 16.1 s to 10.9 s (-32%).

### 12.6 Owner checks
- The new TARGET opens in CAESAR II without errors.
- Spot values match the report.
- (Revision 4.4) M4: the pack `step7/mct/caesar-pack-m4-all` (outside the repo). BM2 uses every M4 stage in one transfer; EF-05
  needs two (no EF-05 pair has both a block taken out and a restraint added into a free slot), and neither has a rigid or a
  split element.
- (Revision 4.8) **Passed 17 Dec 2026** (Owner: "works proceed"). Three packs, all outside the repo in `step7/mct/`:
  `caesar-pack-f1` (BM2 Process values in E-format, NEW sha256 1121ec33), `caesar-pack-m4-all` (BM2 every stage in one
  transfer; EF-05 in two) and `caesar-pack-m4e` (EF-05 and RMS-BLOW-1 split elements). Every TARGET and NEW file opens in
  CAESAR II and passes its error check, and the values read as each pack's README lists. Before the check, every pack file
  was confirmed byte-equal to the sha256 in its README.

---

## 13. Risks and open points
1. **G1 sits in the shared parser.** A fix changes what other XCU tabs read. Mitigation: the full XCU suite runs as a regression in M2, and any tab whose results change is listed for the Owner.
2. **Restraint type codes** are shown as codes (their meaning is not mapped in the existing code); naming the types is a later nicety. Restraint records pair by stable evidence only (§6.1); a node whose records cannot be paired is held, never guessed.
3. **Process values are stored values**, not effective load-case meanings (rev 1.0). The report says "stored".
4. **Speed on large models** (G7) may need the map pass split into pieces. To be measured in M1/M2.
5. **Nodes 3 mm apart** (support/steel nodes next to pipe nodes): rule (b) handles EF-05. A model where the runner-up is closer than 1 mm will show "your pick"; that is intended.
6. (Revision 2.8) **Transfer time.** The transfer runs the compare again in its own Worker before writing (about 10 s on
   EF-05). Sharing the report Worker's engine run would save about 4 s; left until the Owner asks for it.
7. (Revision 2.8) **Rewritten numbers.** The writers print a written value in their own format (for example `150.000000`
   becomes `120.000`); the value is the SOURCE value, the text width is kept. CAESAR II opening the file is the Owner's check
   (§12.6). A mixed v11/v14 pair is transferred only where the writers allow it (SIF: v11 on both sides).
   (Review round 1) A SOURCE value the writer cannot print exactly in the field (more than its 6 significant digits, for
   example 150.123456) is refused by the writer's own check and nothing is written; the screen says which value to untick.
   CAESAR-made files fit the format (the four public fixtures were scanned).
8. (Revision 2.9) **Touching numbers in v14 records.** CAESAR writes v14 record rows in E-format and lets a negative number
   touch the one before it (`0.000000E+00-2.020200E+00`). The CII Workspace intake then misses such a record (S1: 28 bends
   read, 29 when a space is put back). The compare reads records by fixed columns and is not affected; M3b never makes a number
   touch, but it leaves CAESAR's own rows as they are, and (review round 1) it does not write a positive value into a field
   CAESAR left touching: the space it needs would make the intake read the record, so the re-read would differ (listed
   `RECORD_TARGET_NUMBERS_TOUCH`). Whether the intake should read fixed columns there is an engine question for the Owner
   (engine files unchanged here).
   (Revision 4.7) **Closed for CIIFR (F3, 17 Dec 2026), no code change.** Measured on main dac527e0 over 27 repo CII files
   (11 with touching numbers; plan and probes in `step7/mct/eng-fixes-plan/f3/`, outside the repo): putting a space back
   between touching numbers in the shared parser makes no output more correct. The parser's BEND, FORCMNT and RESTRANT
   readers do not read CAESAR II's block layout: the BEND reader takes column 0 as an element number (a bend is 3 rows),
   so it flags no real bend in any file (BM2 0 of 65, EF-05 0 of 77, T 0 of 317); with the space, T would get 13 flags, 3
   right by chance. The FORCMNT reader reads each row as "node fx fy fz", and the RESTRANT reader takes the type code as a
   degree of freedom; the space only moves those wrong values. Elements, nodes, rigids, CONTROL and units are read by fixed
   fields and do not change. CIIFR reads every record through the fixed-field decoders, so its compare and transfer are
   not affected, and the writer refusal `RECORD_TARGET_NUMBERS_TOUCH` stays as it is. Rebuilding those readers on the
   fixed-field block layout would put BEND types into the XML graph for every CII file with bends, a visible change in
   XML compare, the CII Workspace counts and pcf2glb: a separate task with the lanes that own those tabs, on the Owner's
   word; not planned here.
9. (Revision 2.9) **Nozzle and equipment records** are in no public XCU file, and no CAESAR record in XCU names their fields.
   M3b compares them and does not write them (review round 1); they can be written once a CAESAR record names which fields
   are node numbers or codes, for example the 3DC benchmarks with such records, if they may be copied into XCU (Owner
   question).
   (Revision 4.12) The Owner said "Yes, copy 1001-P": `fixtures/ciifr-property-transfer/1001-P.cii` and `1001-P.input.xml`,
   byte-equal to 3DC main a4de4d87 (`SOURCES.md`, test `ciifr-fixture-1001p.test.mjs`). 1001-P has 4 equipment records, 3
   hangers and no nozzle. The map refuses it: its UNITS section names no unit system (lengths in mm, other factors not the
   SI (mm) set) and the engine's geometry reader needs "SI (mm)"; that rule is kept. So equipment is written by place
   under the measured rule (§7.2), tested on synthetic records on RMS-BLOW-1, with 1001-P's own records checked against
   the rule. Nozzles need 78-SYS_007 in XCU. (17 Dec 2026) The Owner had it saved with the client prefix removed from its name:
   `fixtures/ciifr-property-transfer/78-SYS_007.cii`, the header's user name blanked, every other byte as the source
   (`SOURCES.md`, test `ciifr-fixture-78-sys007.test.mjs`); its Input XML is not copied (it names the client), only CAESAR
   II's field names of its two API 650 nozzles are recorded. The map refuses this file too (`CII_SIGNED_VECTOR_CYCLE_CONFLICT`).
   Known limit (review round 1 of PR #353): in a model whose node numbers reach the thousands, a whole-number limit such as
   8000 may equal a node number, and that record is then refused (`EQUIPMENT_VALUE_LOOKS_LIKE_NODE`), listed, not written.
   It fails safe; naming the values from CAESAR II (the pack `caesar-pack-eq` asks the Owner) would let the rule check only
   the values that can hold a node.
10. (Revision 3.0) **A cleared restraint slot stays in its block.** M4a removes a restraint by writing the empty-slot
    values over it (the engine's qualified template); the block, its pointer and the CONTROL count stay. A block whose
    every slot is then empty is still pointed to. Whether CAESAR II reads such a block as "no restraint" is the Owner's
    check (§12.6); if not, M4b moves those removals to the engine's Writer 2 block delete (engine change E1: an excluded
    restraint CREATE today blocks the whole Writer 2 plan). (Revision 4.1) Done by M4b without E1: the delete runs alone on
    a copy, before the other writes, so no CREATE is in its plan.
11. (Revision 4.0) **A new block on an element that had none.** Every block CAESAR II itself added in the public files was on
    a new element; none on an existing element whose pointer was 0, as M4c does. The Owner opens the M4c pack in CAESAR II
    before merge (§12.6). A new block also makes the element's other end touch it: a later add or removal at that node then
    meets two blocks and is refused by the engine (`..._UNIQUE_POINTER_REQUIRED`), as with CAESAR's own files.
    (Revision 4.1) M4b takes such a block out when its removals empty it, so no empty block is left; CAESAR II reading a
    file whose later blocks are renumbered (EF-05: 178 pointers) is the Owner's check (§12.6), with the M4b pack.
12. (Revision 4.0) **Time.** A transfer with new blocks compares the copy again before writing: EF-05 step10 to source about
    23 s in node (about 10 s without new blocks). (Revision 4.1) Each round of blocks taken out compares a copy again too:
    EF-05 source to step10 about 19 s, BM2 source to step10 (3 rounds and a new block) about 21 s in node.
13. (Revision 4.2) **Rigids on synthetic pairs only.** No public pair, and no pair CAESAR II wrote, has a rigid added or
    removed, so M4d is built and proved on pairs the synthetic maker made in CAESAR II's layout. A new row goes after the
    last one, as CAESAR II's own files keep rows out of element order, and an added rigid's type code is SOURCE's as it is
    (0-4 in the CAESAR II-written benchmark files measured locally; the public files hold 0 only; any other type is refused,
    review round 1). A rigid is added only to a TARGET that already has a rigid row of exactly two fields (its layout is
    copied). Whether CAESAR II reads such a file as expected is the Owner's check (§12.6), with the
    M4d pack. An element with a bend is never made rigid (no CAESAR file measured holds both). A transfer with rigids
    compares a copy again before the other stages: the synthetic EF-05 pair about 11 s in node.
14. (Revision 4.5) **Numbers the writers could not print exactly (engine fix F1).** The engine's writers print a number
    with 6 decimals below 1 and 6 significant digits above (`formatCiiWriterSig6`). BM2's SOURCE holds a fluid density of
    1.099000E-04 (and 1.030000E-06), which that print gave as 0.000110; read back it is another number, so the writer's own
    after-write check refused the whole Writer 1B write and no Process value could be transferred on BM2. F1 (16 Dec 2026):
    when the after-write checks would refuse the 6-decimal token (it reads back more than 1e-9, and more than a 1e-12 share,
    away from the value), the print uses CAESAR II's own E-format (as in the SOURCE file), if that reads back exactly. A
    token the checks accepted before is printed the same, so no byte any writer wrote before changes (the 290-file
    regression is the same as main's); a value such as 0.005505999, written as 0.005506 within that tolerance, is still
    written so. A negative value keeps its old token, refused only where it was refused before: its E token is 13
    characters and would touch the number before it in a 13-column field (§13.8). A 7-digit value such as 1234.567, refused
    before, is now written as 1.234567E+03, and a SIF value such as 1.234567 as 1.234567E+00 (Writer 1C's own after-write
    check mirrors the print). A record field (M3b) keeps its own style: a fixed field still refuses a value its 6 decimals
    (below 1) or 6 significant digits (above) cannot hold. The Owner opens the F1 pack in CAESAR II (§12.6).
15. (Revision 4.6) **The engine's restraint clear in the record's own block (engine fix F2).** The engine's restraint clear
    took the block from the node's own element and the slot number from TARGET's record. When TARGET keeps the record in
    the block of an element not at the node, that slot of the node's block can hold another node's restraint; CIIFR
    refused such a removal (M4a review round 1, S2), but the CII Workspace screens call the same engine code without that
    guard: they offered the clear as qualified and, if applied, would have cleared the other node's restraint. F2 (16 Dec
    2026): the engine clears only where the record is: the record's own block must be the node's block and its slot must
    hold the node; otherwise the clear is refused
    (`RESTRAINT_SLOT_CLEAR_RECORD_NOT_IN_NODE_BLOCK`) and nothing is written. On the public pairs every plan is the same as
    before (26 clears, 6 adds, byte-equal plans; the 290-file regression is the same as main's), so no CAESAR II pack is
    needed. CIIFR shows its own reason for the refused row, as before.

---

## 14. Change log
- **4.12 (17 Dec 2026, equipment write; review round 1 (PR #353): approved with nits, wording fixed, SOURCE values checked
  against TARGET's nodes too, a 1 exempt only at the flag places, §11 row and a known limit in §13.9):** 1001-P in XCU as a fixture; equipment values 2-34 written by place into
  TARGET's existing record, the node, pointer and count never; `EQUIPMENT_VALUE_LOOKS_LIKE_NODE` (§7.2, §7.5, §13.9, §0).
  Header and status.
- **4.11 (17 Dec 2026, engine fix F5, speed; review round 1 (PR #351): approved with nits, wording fixed):** review id sets once per builder, the scope order with a cached collator, the
  nearest node in one pass; same results; with S1: BM2 with every stage 24.4 s to 16.0 s (-35%), EF-05 blocks out 17.1 s to 13.9 s (-19%), EF-05 free slots 16.1 s to 10.9 s (-32%) (§12.5, §0). Header and status.
- **4.10 (17 Dec 2026, S1, speed; review round 1 (PR #350): approved with nits, wording and test fixed):** `loadNodeMap` maps once when no pick or untick is carried (transfer -7 to -13%, same bytes); the
  block-delete rounds are the engine's rule and stay; the engine's remaining costs are listed for F5 (§12.5, §0). Header and status.
- **4.9 (17 Dec 2026, engine fix F4, speed; review round 1 (PR #349): approved with nits, wording fixed):** the five engine delta sorts use one key per row and a cached collator; same
  order and bytes; BM2 with every stage 32.6 s to 25.5 s (-22%), EF-05 blocks out and a new block 24.9 s to 17.8 s (-29%), EF-05 free slots and new blocks 22.6 s to 16.3 s (-28%) (§12.5, §0). Header and status.
- **4.8 (17 Dec 2026, CAESAR II packs passed):** the Owner's CAESAR II check of the F1, M4 and M4e packs passed: every
  TARGET and NEW file opens and passes the error check, values as listed (§12.6, §0). Header and status. No code change.
- **4.7 (17 Dec 2026, F3 closed):** touching v14 numbers closed for CIIFR without a code change (§13.8, §0): a space between
  touching numbers in the shared parser makes no reader output correct; CIIFR reads by fixed fields; `RECORD_TARGET_NUMBERS_TOUCH`
  stays; a rebuild of the parser's BEND, FORCMNT and RESTRANT readers is a separate task across tabs. Header and status.
- **4.6 (16 Dec 2026, engine fix F2):** the engine's restraint clear is refused when TARGET keeps the record in another
  element's block (§13.15, §7.2 M4a); public plans unchanged; no CAESAR II pack. Review round 1 (PR #346): approved,
  nits only: the refusal names the record's block and slot (not the wrong one), the second check is a reader guard, and
  the wording "an element not at the node" and "offered ... if applied".
- **4.5 (16 Dec 2026, engine fix F1):** the writers' number print falls back to CAESAR II's E-format when its 6 decimals
  would not read back, so BM2's process values can be transferred (§13.14); M3b record fields unchanged; one CAESAR II pack
  (`step7/mct/caesar-pack-f1`, outside the repo).
- **4.5, review round 1 (16 Dec 2026, PR #345):** M1 the E-format only where the after-write checks would refuse the old
  token, so every token they accepted is printed the same (0.005505999 stays 0.005506); M2 Writer 1C's own after-write
  check mirrors the print, so a SIF value is written exactly too; N1 a negative value is refused only where it was before;
  N3 the record-writer comment; N4 the pack path.
- **4.4 (15 Dec 2026, Close M4):** M4 done (§0, §11 rows in delivery order); U3 delivered: the structural line before Write
  and one result line per structural change, in stage order, and the remove-box hint (§10.5, §10.6); one CAESAR II pack for
  M4 (§12.6): BM2 with every M4 stage in one transfer, EF-05 in two. No engine file, no transfer code changed. Review round 1
  (PR #344): S1 the structural line holds a restraint with an unticked row (it is written whole), as the transfer does; N1
  this pack wording.
- **4.3, review round 1 (11 Dec 2026, PR #343):** S1 the break points of a split must lie on the element, in order (a
  second geometry row); S2 a piece of two split elements holds both (`SPLIT_PIECE_SHARED`); N1 a split held whole names
  its code in the transfer list, with words; N2 the limitation text; N3 the generator keeps the allowables pointer on the
  first piece and refuses displacements, forces and equipment; N4 tests; N5 §0 wording.
- **4.3 (11 Dec 2026, M4e):** split elements (§5.6): element-wide values compared and written per piece, one geometry
  sum row, end data held, splits of more than one OD or with a reversed piece held whole; merged and ambiguous unchanged;
  never written (§7.2); codes and the proof's split line (§7.4, §7.5); M4e in §11; tests and breaks (§12.2, §12.3). No
  engine change.
- **4.2, review round 1 (8 Dec 2026, PR #342):** E3 refuses a template row with text after its two fields, a type that is
  not a whole number 0-4, a value that is not a number, and a tiny value printed as 0; its validator works every rigid
  pointer out itself and requires an added rigid of exactly two values; CIIFR requires SOURCE's row of two values, owns a
  pointer move only by rows done, and keeps a row's own reason if a later step fails; the proof checks an added rigid
  against SOURCE's own row; each stage's audit offsets are those of the file it read (§7.4); words (§7.5); risk 13.
- **4.2 (8 Dec 2026, M4d):** a rigid only SOURCE has is added (a new row after the last, SOURCE's weight and type) and, with
  the remove box, one only TARGET has is removed (later rigids renumbered), by engine change E3 (a new Writer 2 rule and
  three new engine files; no existing engine file changed), first, on a copy of TARGET (§7.1, §7.2); the proof proves E3's
  changes against TARGET, re-runs its validator, and checks each rigid against TARGET (§7.4); new codes, the box's new name
  and the result lines (§7.5, §10.5); M4d in §11; tests and breaks (§12.2, §12.3); risk 13 (§13).
- **4.1 (7 Dec 2026, M4b):** a removal that empties its restraint block takes the block out, with the engine's existing
  Writer 2 delete (no engine change; E1 not needed), in rounds, before M4c's new blocks (§7.2); the proof proves the
  delete's changes against TARGET, re-runs its validator per round, and checks the block count and every restraint not
  written (§7.4); new codes and the list of blocks taken out (§7.5); M4b in §11; tests and breaks (§12.2, §12.3); risks 10,
  11 and 12 (§13).
- **4.1 review round 2 (8 Dec 2026, PR #341):** the second review approved round 1 with three notes, all fixed. N1: a
  block kept in an earlier round keeps its reason, so the rounds limit no longer words an engine refusal as one more round
  (§7.2). N2: each pointer and CONTROL change one 13-character field; each block listed owned in TARGET by the element
  listed, as its rows and the audit say (§7.4). N3: TARGET's four codes keep the code in their sentence, and the audit's
  `blocksKept` names each code (§7.5).
- **4.1 review round 1 (7 Dec 2026, PR #341):** S1: the proof ties the copy the file is built on to the last copy the
  delete validator read again (byte for byte and sha), reads that copy for the pointer count, the new blocks and E2's
  validator, checks each block's cut against TARGET's block start and each emptied block's owner pointer (§7.4). N1: an
  engine refusal naming its block keeps that block only (§7.2). N2: the rounds limit gives
  `RESTRAINT_BLOCK_DELETE_NEXT_ROUND` (§7.2, §7.5). N3: a pointer that goes to 0 is owned by its own block's removals only,
  across rounds too (§7.4). N4: §7.5 example. N5: tests (§12.2). N6: words for the engine's other delete codes (§7.5).
- **4.0 review round 1 (7 Dec 2026, PR #340):** S1: on E2's copy, the adds TARGET could not take that get no new
  block in this round stay unwritten (they keep their own reason), so a refused neighbour can no longer take the free slot of
  a new block (§7.2). S2: a CONTROL count not right-justified is refused by E2's plan
  (`..._CONTROL_COUNT_NOT_RIGHT_JUSTIFIED`), and any engine refusal on the copy path lists the adds
  (`RESTRAINT_NEW_BLOCK_NOT_PLANNED`) instead of stopping the transfer (§7.5). N1: E2's validator compares the RESTRANT marker
  line. N2: the proof runs E2's validator again on the copy, checks the copy's sha against E2 and the audit, and counts E2's
  changes (one CONTROL, one pointer per block, one insertion) (§7.4). N3: the §0 table. N5: tests for `NOT_PLANNED` and the
  rounds limit (blocks still open when the rounds run out are listed as `RESTRAINT_NEW_BLOCK_NEXT_ROUND`). N6: page wording.
- **4.0 (7 Dec 2026, M4c):** a restraint added where TARGET has no restraint block: engine change E2 (Owner: "Yes, start
  M4c"), Writer 2 rule `CII_WRITER_2_RESTRAINT_BLOCK_APPEND` (plan, write, validator) appends an empty block as CAESAR II
  does, then Writer 1B fills it (§7.2); the proof proves E2's changes against TARGET and the slot changes against the copy,
  and the re-read checks each new block (§7.4); new codes and the list of new blocks (§7.5); M4c in §11; tests and breaks
  (§12.2, §12.3); risks 11 and 12 (§13).
- **3.0 review round 1 (7 Dec 2026, PR 339):** two adds into one block: the first keeps the free slot, the other is
  listed (§7.2); a removal only where the slot it clears holds that node (§7.2); refused removals worded as removals
  (§7.5); the re-read checks restraints node by node and the re-compare allowance counts the CNode row each add brings
  (§7.4); §12.2: the M4a round trip gives the original values, not the original bytes.
- **3.0 (6 Dec 2026, M4a):** restraints added into a free slot of TARGET's existing restraint block and, with the remove
  box, restraints only TARGET has cleared, by the engine's Writer 1B slot rule (§7.1, §7.2); presence rows are the ticks
  and a restraint is written whole; a restraint value row takes the slot operation only with its presence row, otherwise
  the record pairing (§7.2); the proof allows the restraint counts to move by exactly the planned amount (§7.4); new
  reasons (§7.5); M4a in §11; risk 10 (§13).
- **2.9 review round 1 (6 Dec 2026, PR 338):** node numbers inside hangers (IHGRFREE 1-2, IHGRCN) and the nozzle vessel
  node compared through the map and never written (§6.2.4, §7.2); nozzles and equipment compared, not written, until their
  fields are named (§7.2, §13.9); hanger integer fields written as whole numbers only; a TARGET field CAESAR left touching
  is listed, not written (§7.2, §13.8); record reasons decided before the tick, and the screen offers only writable record
  rows (§7.2, §7.5); the owners check compares the audit's text with the bytes, one change per row; failing proof lines say
  what failed (§7.4).
- **2.9 (6 Dec 2026, M3b):** transfer into the number fields of the records TARGET already has (§7.2 M3b, §7.4, §7.5):
  `record-spans.js` (each value's byte span), `record-writer.js` (style-matched print, exactness, no touching numbers,
  re-read of each row), spans in the record readers, field place and SOURCE number on the record rows, record families on
  the transfer screen (unpicked at start). §13.8 (touching numbers and the engine intake) and §13.9 (no public nozzle or
  equipment record) added. M3b row of §11 marked built.
- **2.8 review round 1 (6 Dec 2026, PR 337):** the screen shows every tickable row and sends the tick list; inputs locked
  while Write runs, a pick changed during a run stops it; a failed-proof file is not downloadable (§7.1, §7.4). The proof
  adds the owners check and the compared-counts check; the audit names the writer rule and the user's choices; the map
  download is bound to the new TARGET (§7.3, §7.4). The existing-field authorities are an explicit list of eight, without
  `1B_EXISTING_BLOCK_FIXED_SLOT` (§7.2); restraints are written whole per paired record (§7.2). The report-of-this-map
  check also compares the map's time, settings and counts (§7.1). N11: every limit state is named in the counts line.
  §13.7: values the writer cannot print exactly are refused.
- **2.8 (6 Dec 2026, M3a):** transfer into existing TARGET fields (§7.1, §7.2, §7.4, §7.5 as built): `transfer.js`
  (plan, write through Writer 1C, automatic proof), `transfer-worker.js`, U2 screen `transfer-view.js` (families, rows
  with ticks, node-name overwrite and SIF piping-code opt-ins, Write, proof lines, downloads of the new CII, the audit
  JSON `CIIFR.TransferAudit.v1`, the map JSON and the not-transferred CSV). The report's engine run is shared through
  `buildCompareContext`; the report screen tells the transfer screen of each report (`onReport`). §7.2 rigid-weight
  wording corrected. N4: a family compared in part shows its count and "(part not compared: STATE)". M3 split into M3a and
  M3b (§11). Measured transfer times (§12.5).
- **2.7 (6 Dec 2026, M2b-4):** hanger, nozzle and equipment layouts measured (§6.2.4: MISCEL_1 nozzle and hanger blocks,
  EQUIPMNT 6 rows by element pointer; v11 only). The engine's hanger rows shown as the Hangers family, its BLOCKED state
  named; hanger fields compared when the engine read the same IHGRNODE; nozzles and equipment compared per mapped node
  (`compareNodeRecords`). G3 closed; the stale EF-05 hanger `PARSE_ERROR` line corrected. Synthetic generator: EQUIPMNT
  records, MISCEL_SET (nozzle and hanger rows, CONTROL NUMNOZ / NOHGRS), RENUMBER aux moves their nodes. Review round 1
  (PR #336): row count checked before the plan (S1), engine-layout guards tested (S2), equipment node must be an end of
  its element (N1), section marker with any spacing (N2), nozzle-only layout stated as inferred (N5).
- **2.6 (5 Dec 2026, M2b-3):** displacement and force layouts measured (§6.2.3: 20 lines, 2 node slots of 9 vectors x 6,
  v11 = v14) and compared per mapped node from exact records (`vector-compare.js`); pairing held when a node has more than
  one record on a side; records at unpaired nodes "not mapped"; slot 2 compared like slot 1 (Owner, 5 Dec); force values
  labelled by position. Synthetic generator: DISPLMNT, FORCMNT records with node fields (RENUMBER aux). G3 now hangers,
  nozzles, equipment only.
  Review round 1 (PR #335): not-mapped records named in the counts line and listed as not compared; a slot with node 0
  that holds values blocks the family; no numeric difference against "not set".
- **2.5 (5 Dec 2026, M2b-2):** reducer, flange and allowables layouts measured (§6.2.2) and compared from exact records;
  layouts keyed by CII version (v11, v14), other versions BLOCKED; flange name line kept (blank lines count in FLANGES);
  reducers and flanges held on reversed elements; v11 against v14 layouts BLOCKED; expansion joints, uniform loads, wind
  and offsets named when present, never compared (Owner, 5 Dec). Synthetic generator: REDUCERS, FLANGES, ALLOWBLS records
  (version-aware record sizes).
- **2.5 review round 1 (5 Dec 2026):** a blank or unreadable pointer of an unmeasured family names it (only a clear 0 is
  none); presence of a bend, reducer or flange on a reversed element is compared, only its fields held; a flange name may
  read as numbers; a FLANGES section of blank lines only is empty; an unreadable CONTROL row reads "CONTROL unreadable";
  the page hint lists the families compared now. Tests: flanges through the report, reversed flange, CONTROL-only detection.
- **2.4 review round 1 (5 Dec 2026):** the reader now also refuses a record no element points to, a CONTROL bend count
  not equal to the records, a blank pointer and a short pointer row; a held bend is not counted as compared and keeps its
  record witness; a map change stops the running Worker job; the total is not shown as a number without the engine count.
  Synthetic generator: AUX_RECORD_DELETE (a bend removed as a writer would).
- **2.4 (4 Dec 2026, M2b-1):** BEND layout measured and written down (§6.2.1); the Bends family compared from the exact
  records (presence + 14 fields; node fields as an offset from TO; reversed held; BLOCKED named); N4 (silent Worker → page)
  and N6 (`partial` CSV column, screen marker) closed; "properties compared" includes the bends. Synthetic generator: edit
  kinds for an auxiliary record field, pointer set / swap, record add, a reversed element, and RENUMBER with bend nodes.
- **2.3 (4 Dec 2026, M2 review round 1):** restraint CNode row (the engine's record set leaves CNode out); records that
  cannot be paired are held only when something changed, with the engine's blocker code; rigid presence and rigids held on
  pointer conflict; families the engine could not compare are named; CSV byte-order mark and formula guard; G1 effect on
  every CII file in the repo (§9). Known limits: a Worker that dies without an error event leaves "Comparing…" until
  Compare is pressed again; rows marked partial by the engine are not flagged on screen or in the CSV yet.
- **2.2 (3 Dec 2026, with M2):** G1 cause and fix (§9); the report hands the map to the engine as its correspondence and
  runs the engine's compare steps unchanged (§6.3); node position in the map frame; held restraint rows when record counts
  differ; restraint data rows only; same rows counted, not listed; "Not compared" family; Worker (G7); details panel shows
  the Selected pair text of the owner nodes and rows 1-6 of the element record on each side. Known limits: families of
  §6.2 rows 7-11 (M2b); a v11-vs-v14 pair of one real public model is still not in the repo.
- **2.1 (3 Dec 2026, with M1):** rule (c) for exact ties (BM2 has 6 pairs of nodes at the same place); "Selected pair" text
  written by `map.js` in `readableSelection`'s layout; demo pair built in the page from the fixture and the edit set.
  Review round 1 of PR 331: rule (c) also in pass 2 and in the 50 % trigger; pass 2 includes nodes whose pass-1 candidates
  were all taken; element only needs a station inside the element; an anchor node once across poses; a blank or non-decimal
  setting is refused. Known limits (unchanged): unticks are applied after the passes, so rule (c) may rely on a neighbour pair
  the user later unticks (re-map to see it); duplicate FROM->TO elements stored in both directions count as ambiguous; a
  merged pair stored reversed in TARGET shows as merged without a reversed flag (M4 decides).
- **2.0 (2 Dec 2026):**
  - Owner decisions §0.
  - Geometry map as the basis (Method C, plant frame, two passes, 7 mm configurable, rule (b)).
  - Same-place and moved tolerances are SRSS 3D distance (Owner, 2 Dec), with pass 1 repeated on leftovers and status taken from distance; M0 rerun recorded in §9.
  - One flow Map -> Compare | Transfer on two CII files, v11 and v14.
  - Report families keyed by the mapped To node / node.
  - Reuse table; M0 measurements and gaps G1-G8; ASCII UI; roadmap M1-M4 / U0-U4; test requirements.
  - Replaces from Revision 1.0: TARGET0 / TARGET1 become TARGET / New TARGET; the v14-only scope becomes v11 + v14.
  - Review round 1 (3 Dec): restraint records pair by the existing stable-evidence pairing (not by type or order);
    CNode through the map; units must match; how the engine is called in the plant frame (placeholder anchor, per piece
    pair) and per-piece poses; exact pass rules (rule (b) runner-up, ties, 1e-6 mm, reserved your-pick nodes, ranges);
    element map rules for split, merged and duplicate FROM->TO; map file fields for unticks, element only, poses and
    counts; numeric tolerance as the engine (absolute 1e-9); served-copy policy for Pages; G5 closed (Writer 1B writes
    rigid weight); Writer 1C needs v11 on both sides; rule (b) marked as proposed; M0 scripts not in the repo; more tests
    and deliberate breaks.
- **1.0 (28 Oct 2026):** concept and functional specification (two paths: node -> element -> data, node -> data), P0-P6 phases, R0 read-only tab.
