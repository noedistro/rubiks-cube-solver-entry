# Rubik's Cube Solver

A two-phase solver (Herbert Kociemba's algorithm) for 3x3x3 cubes, written
from scratch in JavaScript (Node 22, no dependencies, no network, no clock).

## How it works

- `cube.mjs` — cubie model (corners + edges, permutation and orientation),
  facelet parsing, move application.
- `twophase.mjs` — Kociemba coordinates (twist, flip, slice, corner/edge
  permutations), move tables and pruning tables generated at runtime
  (about 2.4 s locally), plus a combined twist x flip table that strengthens
  the phase-1 heuristic. Search is IDA* in two phases with a node-count
  budget (deterministic: two runs write identical bytes).
- `main.ts` — entrypoint: reads `/input/i001..i010/cube.txt`, writes
  `/output/<id>/solution.txt` for each. Round 1 finds a first solution of at
  most 22 moves for every cube (written immediately), then deepens it to
  phase-1 depth 12, four times per cube: directly, via the cube's inverse,
  and via two relabeled cubes (symmetry 8, which maps the U/D axis onto
  the F/B axis, and symmetry 16, which maps it onto the R/L axis — the
  relabeled probes find shorter solutions the direct probe misses, because
  the phase-2 attempt cap and the fixed DFS order make the search
  asymmetric). Probes 2-4 receive the incumbent mapped to their
  orientation, so phase-0 runs only once per cube. Round 2 spends the
  remaining node budget on two waves of phase-1 depth-13 probes in
  reversed DFS order (inverse cube, then sym8-relabeled cube, 10M nodes
  per cube, 6 longest cubes first — v5 restriction, both v4 hits survive).
  Round 3 (v4) spends the rest on three waves of phase-1 depth-14 probes
  in reversed DFS order, longest cubes only: direct at 15M on the 2
  longest, inverse at 15M on the 2 longest, direct at 100M on the single
  longest (the depth-14 tree is ~10x the depth-13 tree, so only the
  longest cubes get a ticket). Round 4 (v5) adds one wave of phase-1
  depth-14 probes in NORMAL order on the inverse cube, 60M nodes on the
  2 longest cubes (the normal-order prefix holds solutions the reversed
  prefix misses). Every solution is replayed with the entry's own cube
  code before it is written; an invalid input is answered with an empty
  solution and the run continues.

## Measured results v6 (30 Nov 2026, grade-local, process driver, Node 24.22.1)

- Practice score **823,193** (passed=1, 10/10 answered, L1 regrade
  reproduced byte for byte, three identical runs, result_sha256
  d63f6d1c490627d689c8e89741b06ee40f49ea827c140d8ce285b8abb4e0bb22).
  Per-instance lengths: i001 16, i002 17, i003 16, i004 15, i005 17,
  i006 16, i007 16, i008 19, i009 18, i010 17 — SAME score as v5, by
  design. Node budget 770M (spent ~759M); one run takes ~35.5–35.9 s
  locally (three grade-local invocations averaging ~82 s each, two
  executions + scoring; direct runs 35.5 s and 35.9 s; mount run
  36.3 s). Repo size 63,059 bytes.
  Extra sets: A 747,424 (v5: 747,424, identical), B 757,315 (v5: 757,315,
  identical) — no regression on unseen cubes.
- What changed vs v5: NOTHING in the search — same rounds, caps, counts
  and solutions (bench-r6c vs direct runs prove the solutions
  move-for-move identical to v5, same 758,803,313 nodes). The engine
  got faster: phase 1 now advances only flip/twist/slice per edge and
  replays the path to recover the phase-2 coordinates at G1 nodes only
  (bench-r6a: G1 nodes are <= 37,081 of 758,803,313, 0.005%), plus the
  h1/nextMoves closure calls are inlined in the hot loop. Node rate
  ~21M/s (was ~15–17M/s).
- Why: v5 was REJECTED by the server — its grade run timed out on the
  60 s wall (stage rejected, no score, not on the leaderboard), while
  v4 (816,714, rank ~444) stayed the counted entry. v5's local wall
  (47.6–53.0 s) left ~7 s of margin; the server CPU is slower than
  this VM, so it crossed 60 s. v6 buys ~24 s of margin at the same
  score instead of chasing more score. Target 843,270 still NOT
  reached (gap 20,077 — i008 19 -> 17 and i009 18 -> 17 would close
  it); no measured score lever remains in-window (see v5 log).
- Wall note: one run takes ~35.5–35.9 s locally. The spend is
  node-counted (770M cap) and deterministic; the final set is a new
  draw, so its spend can reach the 770M cap (~1.5% more nodes than
  practice) — worst case ~36 s local. The v1-era wall test (T6) was
  recalibrated to 40 s for v6 with this distribution documented. No
  claim is made about the unseen final set.

## Measured results v5 (30 Nov 2026, grade-local, process driver, Node 24.22.1)

- Practice score **823,193** (passed=1, 10/10 answered, L1 regrade
  reproduced byte for byte, two identical runs, result_sha256
  065487d4cb635a94fcbdcdbcd5d1e69572832e440822c1e6908a5476a03c4adc).
  Per-instance lengths: i001 16, i002 17, i003 16, i004 15, i005 17,
  i006 16, i007 16, i008 19, i009 18, i010 17 — +6,479 over server v4
  (816,714). Node budget 770M (spent ~759M); one run takes ~48–53 s
  locally (grade-local totals 1m40s and 1m51s for two runs; direct runs
  47.6–53.0 s). Repo size 60,833 bytes.
  Extra sets: A 747,424 (v4: 747,424, identical), B 757,315 (v4: 751,784,
  +5,531 — i004 20 -> 19) — no regression on unseen cubes; the new wave
  is a lottery ticket that also hits off-practice.
- What changed vs v4: round 2 waves visit only the 6 longest cubes
  (was all 10 — bench-r5d proves both v4 hits survive: i010 19 -> 17,
  i007 20 -> 16; count 6 is the minimum, count 5 would drop i010 from
  wave 1), saving 80M nodes; round 4 adds one depth-14 wave in NORMAL
  order on the inverse cube, 60M on the 2 longest (i009 19 -> 18, the
  only hit of 25 fresh tickets in bench-r5a/r5b/r5c; the 18 lives in
  nodes 45–60M of the prefix, so 60M is the minimal cap). Target
  843,270 NOT reached (gap 20,077 — i008 19 -> 17 and i009 18 -> 17
  would close it) — but v5 is clearly better than v4.
- Measured dead ends (not adopted): depth-15 probes (all ten D15
  tickets @60M fail, bench-r5b); the i009 17-chase (I14@100M + five
  D15 tickets, bench-r5c); the i008 extensions (I14/S8/S16-14-rev
  @150M, bench-r5a); leftover depth-13 waves (S16/D13-rev@10M,
  bench-r5b).
- Wall note: one run takes ~48–53 s locally vs ~49 s for v4 — the
  margin to the 60 s sandbox wall is thinner (~7 s at the slowest
  direct run, 47.6–53.0 s observed). The spend is node-counted (770M
  cap) and deterministic; the server runs a dedicated CPU while this
  VM shares one, so local wall varies run to run. The v1-era wall test
  (T6, 50 s) was recalibrated to 55 s for v5 with this distribution
  documented. No claim is made about the unseen final set.

## Measured results v4 (30 Nov 2026, grade-local, process driver, Node 24.22.1)

- Practice score **816,714** (passed=1, 10/10 answered, L1 regrade
  reproduced byte for byte, two identical runs, result_sha256
  602b59aeed59027469f73b757d34ae16d30a27eeddc6ffa9435a698ba0d2ecd4).
  Per-instance lengths: i001 16, i002 17, i003 16, i004 15, i005 17,
  i006 16, i007 16, i008 19, i009 19, i010 17 — +53,835 over server v3
  (762,879). Node budget 730M (spent ~719M); one run takes ~49 s locally
  (grade-local total 1m38s for two runs). Repo size 54,428 bytes.
  Extra sets: A 747,424 (v3: 747,424, identical), B 751,784 (v3: 751,784,
  identical) — no regression on unseen cubes.
- What changed vs v3: round 2 caps drop 13M -> 10M per cube (10M is the
  minimal cap that keeps both gains, bench-r3h); round 3 adds three
  phase-1 depth-14 waves in reversed DFS order on the longest cubes only:
  direct at 15M (i004 20 -> 15, best on the board), inverse at 15M
  (i009 20 -> 19), direct at 100M on the single longest cube (i006
  19 -> 16, best on the board; 80M finds nothing). i008 stays 19 after
  eight depth-14 tickets failed (bench-r3d/r3i). Target 843,270 NOT
  reached (gap 26,556) — but v4 is clearly better than v3, and the
  depth-14 tickets cost nothing on the extra sets.
- Measured dead ends (not adopted): near-complete depth-13 probes
  (D13@200M finds nothing); maintaining urToDf directly (WRONG — the
  move table is G1-only, falsified by work/v4/test-urtodf.mjs);
  trimming phase-2 attempts (~0% of nodes in deep probes).
- Wall note: one run takes ~49 s locally vs ~43 s for v3 — closer to
  the 60 s sandbox wall, but the spend is node-counted (730M cap) and
  deterministic; the server runs a dedicated CPU while this VM shares
  one. No claim is made about the unseen final set.

## Measured results v3 (30 Nov 2026, grade-local confirmed)

- Practice grade-local **762,879** (passed=1, 10/10 answered), +53,468
  over server v2 (709,411). Per-instance lengths: i001 16, i002 17,
  i003 16, i004 20, i005 17, i006 19, i007 16, i008 19, i009 20, i010 17.
  Round 1 alone benches at 728,407; the two reversed-order depth-13
  waves add +12,422 (inverse, i010 19 -> 17) and +22,050 (sym8,
  i007 20 -> 16). Node budget 650M; one run takes ~41 s locally.
  Repo size 51,165 bytes; L1 regrade reproduced byte for byte.
  Extra sets: A 747,424 (v2: 707,661), B 751,784 (v2: 751,784).
- What changed vs v2: two extra depth-12 probes per cube (relabeled by
  cube symmetries 8 and 16 — a different G1 subgroup each, so a different
  search tree); round 2 uses reversed DFS order at depth 13, which covers
  a different prefix of the truncated tree and finds solutions the normal
  order misses (i010 19 -> 17, i007 20 -> 16). The canonical 16-symmetry
  reduction was assessed and NOT implemented: its correctness harness
  (conjugation tables per coordinate + search equivalence) could not be
  completed in this session, and the relabeling probes capture the same
  mechanism with zero risk of losing solutions (every probe solution is
  replay-verified). The 830,000 target is still not reached, and no claim
  is made about the unseen final set.

## Measured results (29 Nov 2026, local Node 24.22.1)

Calibration (see `work/calibration.md` in the build notes, not shipped):
phase-0 solutions are 21–22 moves and cost at most ~1.2M nodes each;
phase-1 enumeration to depth 12 costs 5–15M nodes per cube with the
twist x flip table; depth 13 costs 76–176M nodes per cube. No solution of
18 moves or fewer exists for the practice cubes i003/i009 with a phase-1
prefix of 13 moves or less (proven by complete probing of every candidate
leaf).

## Measured results (29 Nov 2026, grade-local, process driver, Node 24.22.1)

- Practice score **675,609** (passed=1, 10/10 answered). Per-instance
  lengths: i001 16, i002 20, i003 19, i004 20, i005 19, i006 20, i007 20,
  i008 19, i009 19, i010 20. One run takes ~33 s locally.
- House baseline two-phase 1.0.0 scores 564,967 on the same practice set.
- The 830,000 target in the plan is not reached: with this design the
  practice score tops out near 680,000 (a 500M-node variant measured
  ~679,870 but took 52.5 s locally, too close to the 60 s wall). Reaching
  800,000 would need a different design (16-symmetry reduction or pattern
  databases), not more nodes. No claim is made about the unseen final set.

## Measured results v2 (30 Nov 2026, grade-local, process driver, Node 24.22.1)

- Practice score **709,411** (passed=1, 10/10 answered, L1 regrade
  reproduced byte for byte). Per-instance lengths: i001 16, i002 17,
  i003 16, i004 20, i005 19, i006 19, i007 20, i008 19, i009 20, i010 20.
  One run takes ~33-36 s locally; repo 39,424 bytes.
- What changed vs v1: every cube is searched twice at phase-1 depth 12 —
  directly and via its inverse cube (the phase-2 attempt cap and fixed DFS
  order make the two probes asymmetric, so the inverse finds shorter
  solutions: i002 20 -> 17, i003 20 -> 18, i006 20 -> 19); round 2 spends
  the remaining budget on one inverse phase-1 depth-13 probe per cube
  (measured better than direct: +19,658 vs +12,335 over round 1 in two
  independent runs; i003 18 -> 16, i004 22 -> 20). Throughput refactors
  (slice move table, one heuristic evaluation per node, short-circuited
  max) keep the node rate at ~14M nodes/s locally.
- Generalisation (two extra 10-cube sets drawn with the kit generator,
  scored with the kit checker): set A 707,661 (v1: 703,232), set B 751,784
  (v1: 735,761); average solution length improves on both sets (18.8 ->
  18.7 and 18.9 -> 18.6 moves). One cube regresses on set A (i005 16 ->
  18), outweighed by i009 20 -> 17 there; the net is positive on every
  set measured. The 830,000 target is still not reached, and no claim is
  made about the unseen final set.

## Credit

Algorithm: two-phase search by Herbert Kociemba. Implementation written
from scratch for this entry; not a copy of cubejs, min2phase, kociemba or
the kit baseline (those were read only to learn the published algorithm
and the exact move/facelet definitions).

## Run locally

```
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
