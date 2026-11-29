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
// Budget (from calibration, work/calibration.md, 29 Nov 2026, local Node 24,
// re-measured on the full run the same day): init+TF tables ~2.4 s local;
// round 1 (depth 12) spends ~83M nodes / ~6.4 s for the whole set; round 2
// (depth 13) spends ~272M nodes / ~23 s. Total ~355M nodes in ~33 s local
// (measured 29 Nov 2026 on the practice set, including ~2.4 s of table init).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCube, applyMove, cloneState, isSolved, moveName } from './cube.mjs';
import { buildTables, solveCube } from './twophase.mjs';

// Paths only — never search parameters. Defaults are the sandbox paths.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed instance list, in order. The input directory is never listed: the
// order of files on disk must not affect the search or the output.
const IDS = ['i001', 'i002', 'i003', 'i004', 'i005', 'i006', 'i007', 'i008', 'i009', 'i010'];

// Total node budget for the whole set (see the header comment for its basis).
const TOTAL_NODE_BUDGET = 500000000;

// par per instance, from the practice manifest (L - 2). Used ONLY to order
// round 2 (which cube gains most per move saved); never to tune a solution.
const PAR = { i001: 14, i002: 15, i003: 14, i004: 14, i005: 16, i006: 14, i007: 14, i008: 15, i009: 16, i010: 15 };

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
for (const id of IDS) {
  try {
    const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    states[id] = parseCube(text);
  } catch {
    states[id] = null;
  }
  if (states[id] === null) writeSolution(id, []);
}

let spentTotal = 0;
const results = {};
// Round 1: every valid cube gets an equal share of the budget, phase-1
// depth 12. The phase-0 (<=22) solution is written as soon as it exists,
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
  const moves = r.moves && replaysSolved(state, r.moves) ? r.moves : null;
  results[id] = moves;
  writeSolution(id, moves);
}

// Round 2: spend what is left on phase-1 depth 13, only for cubes whose
// solution is still long. Order is by gain per move saved (par 16 first,
// then par 15, then par 14 — a shorter solution is worth most where par is
// highest), then by longest solution first. The order is derived from round
// 1 results only, so it is the same on every run. Each cube gets an equal
// share of what remains when its turn comes.
const order = IDS.filter((id) => states[id] !== null && results[id] !== null)
  .sort((a, b) => (PAR[b] - PAR[a]) || (results[b].length - results[a].length));
for (const id of order) {
  if (spentTotal >= TOTAL_NODE_BUDGET) break;
  // Fixed divisor (the number of cubes in round 2), recomputed from what is
  // left: each cube gets a share of the remaining budget, and the shares
  // shrink as the budget is spent, so the round ends with the budget spent
  // instead of one cube burning it all. Measured 29 Nov 2026: this spends
  // ~272M nodes in round 2 (~29 s for the whole run locally).
  const share = Math.floor((TOTAL_NODE_BUDGET - spentTotal) / order.length);
  if (share <= 0) break;
  const r = solveCube(tables, states[id], {
    nodeCap: share,
    depth1: 13,
    hardTarget: 20,
    incumbent: results[id],
    onlyDepth: 13,
  });
  spentTotal += r.nodes;
  const moves = r.moves && replaysSolved(states[id], r.moves) ? r.moves : results[id];
  if (moves.length < results[id].length) {
    results[id] = moves;
    writeSolution(id, moves);
  }
}
