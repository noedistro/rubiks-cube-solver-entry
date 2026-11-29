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
// v3 design (measured 29-30 Nov 2026, local Node 24, practice set; see
// work/grade-log-v3.md for the full bench log):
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
//     then the sym8-relabeled cube, 13M nodes per cube, longest solution
//     first (practice bench: inverse-reversed i010 19 -> 17; sym8-reversed
//     i007 20 -> 16). Round 2 costs 260M nodes.
// Budget (measured): init+TF tables ~2.4 s local; node rate ~15-17M/s
// local. Grade-local --driver process --worktree, 30 Nov 2026 (see
// work/grade-log-v3.md): practice score 762,879 (passed=1, 10/10
// answered), lengths 16,17,16,20,17,19,16,19,20,17, repo 51,165 bytes,
// L1 regrade reproduced byte for byte, one run ~41 s local. Round 1
// alone benches at 728,407; round 2 adds +34,472.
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
const TOTAL_NODE_BUDGET = 650000000;
// Round-1 ceiling: the four complete depth-12 probes cost ~356M nodes
// measured; 420M leaves headroom for harder final-set cubes while bounding
// a pathological set. A per-probe cap of 60M bounds any single probe
// (complete depth-12 trees are 5-17M nodes).
const R1_NODE_BUDGET = 420000000;
const R1_PROBE_CAP = 60000000;
// Round-2 cap per cube per wave: 13M (measured: the reversed-order
// improvements live inside the first 13M nodes; 23M adds nothing).
const R2_CAP = 13000000;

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
// Each wave visits every cube once, longest solution first (order derived
// from this run's own results only, so it is the same on every run), with
// a fixed 13M-node cap per cube. Wave 1 solves the inverse cube, wave 2
// the sym8-relabeled cube; each probe's incumbent is the current best
// solution mapped to that orientation, and its result is mapped back.
function runWave(stateFor, toInc, fromRes) {
  const order = IDS.filter((id) => states[id] !== null && results[id] !== null)
    .sort((a, b) => (results[b].length - results[a].length) || (a < b ? -1 : 1));
  for (const id of order) {
    if (spentTotal >= TOTAL_NODE_BUDGET) break;
    const cap = Math.min(R2_CAP, TOTAL_NODE_BUDGET - spentTotal);
    if (cap <= 0) break;
    const r = solveCube(tables, stateFor(id), {
      nodeCap: cap,
      depth1: 13,
      hardTarget: 20,
      incumbent: toInc(results[id]),
      moveOrder: 'reversed',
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
runWave((id) => invStates[id], (m) => invertMoves(m), (m) => invertMoves(m));
runWave((id) => rel8States[id], (m) => m.map((x) => mapMove(x, S8)), (m) => mapMovesBack(m, S8));
