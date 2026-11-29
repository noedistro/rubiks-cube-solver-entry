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
  reversed DFS order (inverse cube, then sym8-relabeled cube, 13M nodes
  per cube, longest solution first). Every solution is replayed with the
  entry's own cube code before it is written; an invalid input is answered
  with an empty solution and the run continues.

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
