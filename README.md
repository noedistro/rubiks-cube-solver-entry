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
  phase-1 depth 12; round 2 spends the remaining node budget on depth 13
  for the cubes that gain most per move saved. Every solution is replayed
  with the entry's own cube code before it is written; an invalid input is
  answered with an empty solution and the run continues.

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

## Credit

Algorithm: two-phase search by Herbert Kociemba. Implementation written
from scratch for this entry; not a copy of cubejs, min2phase, kociemba or
the kit baseline (those were read only to learn the published algorithm
and the exact move/facelet definitions).

## Run locally

```
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
