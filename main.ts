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
// v2 design (measured 29-30 Nov 2026, local Node 24, practice set; see
// work/grade-log-v2.md for the full bench log):
//   Round 1: every cube is solved twice at phase-1 depth 12 (a complete
//     enumeration, 5-14M nodes each) — once directly, once via its inverse
//     cube (invertState; the inverse solution is inverted back). The two
//     probes find different solutions: the phase-2 attempt cap and the fixed
//     DFS order make the search asymmetric, so the inverse probe finds
//     shorter solutions the direct probe misses (practice: i002 20 -> 17,
//     i003 20 -> 18, i006 20 -> 19). Round 1 costs ~166M nodes, ~13 s.
//   Round 2: the remaining budget goes to one phase-1 depth-13 probe per
//     cube, in the inverse orientation (measured better than direct on the
//     practice set in two independent runs: inverse +19,658 vs direct
//     +12,335 over round 1; practice i003 18 -> 16, i004 22 -> 20).
//     Cubes are ordered longest-solution-first (measured on this run's own
//     results, never from practice pars — the final set's pars are unknown).
// Budget (measured): init+TF tables ~2.4 s local; total 500M nodes in
// ~35 s local on the practice set (measured 30 Nov 2026). Grade-local
// --driver process --worktree, 30 Nov 2026: practice score 709,411
// (passed=1, 10/10 answered), lengths 16,17,16,20,19,19,20,19,20,20,
// repo 39,424 bytes, L1 regrade reproduced byte for byte.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCube, applyMove, cloneState, isSolved, moveName, invertState, invertMoves } from './cube.mjs';
import { buildTables, solveCube } from './twophase.mjs';

// Paths only — never search parameters. Defaults are the sandbox paths.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed instance list, in order. The input directory is never listed: the
// order of files on disk must not affect the search or the output.
const IDS = ['i001', 'i002', 'i003', 'i004', 'i005', 'i006', 'i007', 'i008', 'i009', 'i010'];

// Total node budget for the whole set (see the header comment for its basis).
const TOTAL_NODE_BUDGET = 500000000;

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
for (const id of IDS) {
  try {
    const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    states[id] = parseCube(text);
  } catch {
    states[id] = null;
  }
  invStates[id] = states[id] === null ? null : invertState(states[id]);
  if (states[id] === null) writeSolution(id, []);
}

let spentTotal = 0;
const results = {};
// Round 1: every valid cube gets two complete depth-12 searches — direct
// and inverse. The phase-0 (<=22) solution is written as soon as it exists,
// so every cube has a valid answer from the start.
for (const id of IDS) {
  const state = states[id];
  if (state === null) continue;
  const share = Math.floor((TOTAL_NODE_BUDGET - spentTotal) / (IDS.length - Object.keys(results).length));
  const r = solveCube(tables, state, {
    nodeCap: share,
    depth1: 12,
    hardTarget: 20,
    onFirst: (moves) => { if (replaysSolved(state, moves)) writeSolution(id, moves); },
  });
  spentTotal += r.nodes;
  let moves = r.moves && replaysSolved(state, r.moves) ? r.moves : null;
  const ri = solveCube(tables, invStates[id], {
    nodeCap: share,
    depth1: 12,
    hardTarget: 20,
  });
  spentTotal += ri.nodes;
  if (ri.moves) {
    const back = invertMoves(ri.moves);
    if (replaysSolved(state, back) && (moves === null || back.length < moves.length)) moves = back;
  }
  results[id] = moves;
  writeSolution(id, moves);
}

// Round 2: spend what is left on one phase-1 depth-13 probe per cube, in
// the inverse orientation. The incumbent passed to the probe is the inverse
// of the current best solution (the probe solves the inverse cube). Order
// is longest solution first, derived from round 1 results only, so it is
// the same on every run. Each cube gets an equal share of what remains
// when its turn comes.
const order = IDS.filter((id) => states[id] !== null && results[id] !== null)
  .sort((a, b) => (results[b].length - results[a].length) || (a < b ? -1 : 1));
for (let k = 0; k < order.length; k++) {
  const id = order[k];
  if (spentTotal >= TOTAL_NODE_BUDGET) break;
  const share = Math.floor((TOTAL_NODE_BUDGET - spentTotal) / (order.length - k));
  if (share <= 0) break;
  const r = solveCube(tables, invStates[id], {
    nodeCap: share,
    depth1: 13,
    hardTarget: 20,
    incumbent: invertMoves(results[id]),
  });
  spentTotal += r.nodes;
  if (!r.moves) continue;
  const moves = invertMoves(r.moves);
  if (replaysSolved(states[id], moves) && moves.length < results[id].length) {
    results[id] = moves;
    writeSolution(id, moves);
  }
}
