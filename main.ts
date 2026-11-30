// main.ts — Rubik's Cube solver entry (Node 22, plain JavaScript in a .ts file:
// erasable syntax only, no types, no enums, no namespaces).
//
// Two-phase search (Kociemba), implemented from scratch in cube.mjs /
// twophase.mjs. One run answers all 10 instances, i001..i010, in one wall
// budget that is spent by NODE COUNT, never by the clock: the program reads
// no clock, no randomness, no environment value except the two directory
// overrides below (paths only, never search parameters), and no file outside
// /input, /output, /bot and /tmp. Two runs therefore write identical bytes.
//
// v6 design (measured 30 Nov 2026, local Node 24, practice set; the v5
//   design below it is UNCHANGED — same rounds, caps, counts and score):
//   the engine got faster instead of the search getting bigger. twophase.mjs
//   now computes only flip/twist/slice per phase-1 edge and replays the path
//   to recover the phase-2 coordinates at G1 nodes only (bench-r6a: G1 nodes
//   are <= 37,081 of 758,803,313, 0.005%), plus inlines the h1/nextMoves
//   closure calls in the hot loop. The search tree is identical — bench-r6c
//   vs direct runs prove the solutions move-for-move identical to v5, same
//   lens [16,17,16,15,17,16,16,19,18,17], same 758,803,313 nodes, score
//   823,193 — but one run takes ~35.5–35.9 s local (was 47.6–53.0 s). This
//   is the fix for v5's server rejection: v5's grade run TIMED OUT on the
//   60 s server wall (stage rejected, no score), so v6 buys ~24 s of margin
//   instead of more score. See work/grade-log-v6.md for the full bench log.
// v5 design (measured 30 Nov 2026, local Node 24, practice set; builds on
//   the v4 design below it — see work/grade-log-v5.md for the full bench log):
//   Round 2 is restricted to the 6 longest cubes per wave (was all 10):
//     bench-r5d proves both v4 R2 hits survive the restriction (I13-rev@10M
//     still finds i010 19 -> 17, S8-13-rev@10M still finds i007 20 -> 16;
//     count 6 is the minimum that keeps them — count 5 would drop i010
//     from wave 1). Every R2 hit in every bench so far landed on a longest
//     cube. The restriction saves 80M nodes, which funds the new wave.
//   Round 4 (NEW): one wave of phase-1 depth-14 probes in NORMAL order on
//     the inverse cube, 60M nodes, 2 longest cubes (bench-r5a: the only
//     hit of 25 fresh tickets — I14@60M finds i009 19 -> 18, +6,478;
//     the 18 lives in nodes 45-60M of the prefix, bench-r5c bisect, so
//     60M is the minimal cap; the wave's i008 ticket finds nothing, as
//     expected — I14@100M already failed there, bench-r3i). Depth-15 is
//     NOT a lever: all ten D15 tickets @60M failed (bench-r5b); the i009
//     17-chase (I14@100M, five D15 tickets) also failed (bench-r5c).
//     Predicted practice: lens [16,17,16,15,17,16,16,19,18,17], 823,193.
// the v3 design below it — see work/grade-log-v4.md for the full bench log):
//   Round 1: every cube is solved four times at phase-1 depth 12 (a
//     complete enumeration, 5-17M nodes each) — directly, via its inverse
//     cube, and via two relabeled cubes (symmetry 8, which maps the U/D
//     axis onto the F/B axis, and symmetry 16, which maps it onto the R/L
//     axis). The four probes find different solutions: the phase-2 attempt
//     cap and the fixed DFS order make the search asymmetric, so the
//     relabeled probes find shorter solutions the direct probe misses
//     (practice bench: sym8 i005 19 -> 17; sym16 i003 18 -> 16, i004 22 -> 20,
//     i010 20 -> 19; direct alone is still the only probe finding i001 16).
//     Probes 2-4 receive the incumbent mapped to their orientation, so
//     phase-0 runs only once per cube. Round 1 costs ~356M nodes.
//   Round 2: two waves of phase-1 depth-13 probes in REVERSED DFS order
//     (a truncated search only covers a prefix of the tree, and the
//     reversed prefix holds different solutions): first the inverse cube,
//     then the sym8-relabeled cube, 10M nodes per cube, longest solution
//     first (practice bench: inverse-reversed i010 19 -> 17; sym8-reversed
//     i007 20 -> 16; 10M is the minimal cap — 5M/8M find nothing, bench-r3h).
//     Round 2 costs 200M nodes.
//   Round 3 (v4): three waves of phase-1 depth-14 probes in REVERSED DFS
//     order, longest solution first only (the depth-14 tree is ~10x the
//     depth-13 tree, so only the longest cubes get a ticket): D14-rev@15M
//     on the 2 longest (practice bench: i004 20 -> 15, the best value on
//     the board; the 15 is found inside the first 15M nodes, bench-r3c),
//     I14-rev@15M on the 2 longest (i009 20 -> 19, also inside 15M),
//     D14-rev@100M on the single longest (i006 19 -> 16, the best value
//     on the board; 80M finds nothing, the full 100M is needed, bench-r3c).
//     Round 3 costs 160M nodes. i008 stays 19: eight depth-14 tickets
//     (D/I/S8/S16, normal + reversed, up to 150M) all failed to improve it
//     (bench-r3d/r3i) — accepted, not chased further.
//   NOT adopted (measured dead ends, work/v4): near-complete depth-13
//     probes (D13@200M finds nothing — the targets need phase-1 depth 14,
//     bench-r3a); maintaining urToDf directly instead of urToUl+ubToDf+merge
//     (WRONG: urToDfOf ranges to 665,279 outside G1 while the move table
//     has only 20,160 entries, so the search returns solutions that do not
//     replay — falsified by work/v4/test-urtodf.mjs, 3,330/3,600 mismatches;
//     the merge design stays); trimming phase-2 attempts (they are ~0% of
//     nodes in deep probes, bench-r3g).
// Budget (measured): init+TF tables ~2.4 s local; node rate ~21M/s local
// (v6 lazy coordinates; was ~15-17M/s). Grade-local --driver process
// --worktree, 30 Nov 2026 (see work/grade-log-v5.md): practice score
// 823,193 expected (measured in benches r5d/r6b/r6c: lens
// 16,17,16,15,17,16,16,19,18,17), total ~759M nodes. Round 1 alone benches
// at 728,407; round 2 adds +34,472; round 3 adds +53,835; round 4 adds
// +6,479. Target 843,270 NOT reached (i008 stays 19, gap 20,077) — v6
// keeps v5's score and buys wall margin instead (see the v6 note above).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCube, applyMove, cloneState, isSolved, moveName, invertState, invertMoves, SYMMETRIES, relabelState, mapMove, mapMovesBack } from './cube.mjs';
import { buildTables, solveCube } from './twophase.mjs';

// Paths only — never search parameters. Defaults are the sandbox paths.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed instance list, in order. The input directory is never listed: the
// order of files on disk must not affect the search or the output.
const IDS = ['i001', 'i002', 'i003', 'i004', 'i005', 'i006', 'i007', 'i008', 'i009', 'i010'];

// Total node budget for the whole set (see the header comment for its basis).
// v6: 770M (unchanged from v5); measured spend ~759M, wall ~35.5 s local
// (was ~52 s in v5 — the lazy-coordinate engine) — margin to the 60 s
// sandbox wall ~24 s. v5's server grade run timed out at ~50 s local wall,
// so this margin is the point of v6.
const TOTAL_NODE_BUDGET = 770000000;
// Round-1 ceiling: the four complete depth-12 probes cost ~356M nodes
// measured; 420M leaves headroom for harder final-set cubes while bounding
// a pathological set. A per-probe cap of 60M bounds any single probe
// (complete depth-12 trees are 5-17M nodes).
const R1_NODE_BUDGET = 420000000;
const R1_PROBE_CAP = 60000000;
// Round-2 cap per cube per wave: 10M (measured: the reversed-order
// improvements live inside the first 10M nodes — 5M/8M find nothing,
// 10M finds i010 17 and i007 16; bench-r3h). v5 visits only the 6 longest
// cubes per wave (bench-r5d: both hits survive; count 6 is the minimum).
const R2_CAP = 10000000;
const R2_COUNT = 6;
// Round-3 (depth-14) caps: 15M per cube for the two short waves (measured:
// i004 15 and i009 19 are both found inside the first 15M nodes, bench-r3c),
// 100M for the single big wave (measured: i006 16 needs the full 100M —
// 80M finds nothing; bench-r3c/r3d). The short waves visit only the 2
// longest cubes, the big wave only the single longest cube.
const R2_14_CAP = 15000000;
const R2_14_COUNT = 2;
const R2_14BIG_CAP = 100000000;
const R2_14BIG_COUNT = 1;
// Round-4 (v5, depth-14 normal order on the inverse cube): 60M per cube
// (measured: i009 19 -> 18 lives in nodes 45-60M of the prefix — 15/30/45M
// all fail, bench-r5c). Visits only the 2 longest cubes.
const R2_14NEW_CAP = 60000000;
const R2_14NEW_COUNT = 2;

// The two relabeling symmetries used as probes. S8 maps the U/D axis onto
// the F/B axis (faceMap [2,1,0,5,4,3], det -1); S16 maps it onto the R/L
// axis (faceMap [1,0,2,4,3,5], det -1). Indices are fixed by the
// deterministic SYMMETRIES table in cube.mjs (tests S1-S5 pin the table).
const S8 = SYMMETRIES[8];
const S16 = SYMMETRIES[16];

function writeSolution(id, moves) {
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}

// Replays a solution on its cube with this entry's own cube code. A solution
// that does not replay to solved is never written; the incumbent (or an
// empty answer) is written instead.
function replaysSolved(state, moves) {
  if (!moves) return false;
  const st = cloneState(state);
  for (const m of moves) applyMove(st, m);
  return isSolved(st);
}

const tables = buildTables();
const states = {};
const invStates = {};
const rel8States = {};
const rel16States = {};
for (const id of IDS) {
  try {
    const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    states[id] = parseCube(text);
  } catch {
    states[id] = null;
  }
  if (states[id] === null) {
    invStates[id] = null;
    rel8States[id] = null;
    rel16States[id] = null;
    writeSolution(id, []);
  } else {
    invStates[id] = invertState(states[id]);
    rel8States[id] = relabelState(states[id], S8);
    rel16States[id] = relabelState(states[id], S16);
  }
}

let spentTotal = 0;
const results = {};
// Round 1: every valid cube gets four complete depth-12 searches — direct,
// inverse, sym8-relabeled, sym16-relabeled. The phase-0 (<=22) solution is
// written as soon as it exists, so every cube has a valid answer from the
// start. Probes 2-4 receive the incumbent mapped to their orientation, so
// phase-0 runs only once per cube (test S6: fewer nodes, no worse).
for (const id of IDS) {
  const state = states[id];
  if (state === null) continue;
  const cap1 = Math.min(R1_PROBE_CAP, R1_NODE_BUDGET - spentTotal);
  if (cap1 <= 0) { results[id] = null; writeSolution(id, []); continue; }
  const r = solveCube(tables, state, {
    nodeCap: cap1,
    depth1: 12,
    hardTarget: 20,
    onFirst: (moves) => { if (replaysSolved(state, moves)) writeSolution(id, moves); },
  });
  spentTotal += r.nodes;
  let moves = r.moves && replaysSolved(state, r.moves) ? r.moves : null;
  const probes = [
    { st: invStates[id], toInc: (m) => invertMoves(m), fromRes: (m) => invertMoves(m) },
    { st: rel8States[id], toInc: (m) => m.map((x) => mapMove(x, S8)), fromRes: (m) => mapMovesBack(m, S8) },
    { st: rel16States[id], toInc: (m) => m.map((x) => mapMove(x, S16)), fromRes: (m) => mapMovesBack(m, S16) },
  ];
  for (const p of probes) {
    if (moves === null) break;
    if (spentTotal >= R1_NODE_BUDGET) break;
    const cap = Math.min(R1_PROBE_CAP, R1_NODE_BUDGET - spentTotal);
    if (cap <= 0) break;
    const rp = solveCube(tables, p.st, {
      nodeCap: cap,
      depth1: 12,
      hardTarget: 20,
      incumbent: p.toInc(moves),
    });
    spentTotal += rp.nodes;
    if (!rp.moves) continue;
    const back = p.fromRes(rp.moves);
    if (replaysSolved(state, back) && back.length < moves.length) moves = back;
  }
  results[id] = moves;
  writeSolution(id, moves);
}

// Round 2: two waves of phase-1 depth-13 probes in reversed DFS order.
// Each wave visits the 6 longest cubes (v5 restriction — bench-r5d proves
// both v4 hits survive; see the header), with a fixed 10M-node cap per
// cube. Wave 1 solves the inverse cube, wave 2 the sym8-relabeled cube;
// each probe's incumbent is the current best solution mapped to that
// orientation, and its result is mapped back.
// Round 3: three waves of phase-1 depth-14 probes in reversed DFS order,
// longest solution first, but only the longest `count` cubes per wave
// (the depth-14 tree is ~10x the depth-13 tree — a full wave is unaffordable).
// Each wave re-sorts longest-first from the current results.
// Round 4 (v5): one wave of phase-1 depth-14 probes in NORMAL order on the
// inverse cube, 2 longest cubes, 60M cap (bench-r5a/r5c/r5d).
function runWave(stateFor, toInc, fromRes, cap, count, depth1, moveOrder) {
  const order = IDS.filter((id) => states[id] !== null && results[id] !== null)
    .sort((a, b) => (results[b].length - results[a].length) || (a < b ? -1 : 1))
    .slice(0, count);
  for (const id of order) {
    if (spentTotal >= TOTAL_NODE_BUDGET) break;
    const c = Math.min(cap, TOTAL_NODE_BUDGET - spentTotal);
    if (c <= 0) break;
    const r = solveCube(tables, stateFor(id), {
      nodeCap: c,
      depth1,
      hardTarget: 20,
      incumbent: toInc(results[id]),
      moveOrder,
    });
    spentTotal += r.nodes;
    if (!r.moves) continue;
    const moves = fromRes(r.moves);
    if (replaysSolved(states[id], moves) && moves.length < results[id].length) {
      results[id] = moves;
      writeSolution(id, moves);
    }
  }
}
runWave((id) => invStates[id], (m) => invertMoves(m), (m) => invertMoves(m), R2_CAP, R2_COUNT, 13, 'reversed');
runWave((id) => rel8States[id], (m) => m.map((x) => mapMove(x, S8)), (m) => mapMovesBack(m, S8), R2_CAP, R2_COUNT, 13, 'reversed');
runWave((id) => states[id], (m) => m, (m) => m, R2_14_CAP, R2_14_COUNT, 14, 'reversed');
runWave((id) => invStates[id], (m) => invertMoves(m), (m) => invertMoves(m), R2_14_CAP, R2_14_COUNT, 14, 'reversed');
runWave((id) => states[id], (m) => m, (m) => m, R2_14BIG_CAP, R2_14BIG_COUNT, 14, 'reversed');
// Round 4 (v5): one wave of depth-14 probes in NORMAL order on the inverse
// cube, longest first (bench-r5a/r5d: i009 19 -> 18; i008 finds nothing).
runWave((id) => invStates[id], (m) => invertMoves(m), (m) => invertMoves(m), R2_14NEW_CAP, R2_14NEW_COUNT, 14, 'normal');
