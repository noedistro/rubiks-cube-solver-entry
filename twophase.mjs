// twophase.mjs — Herbert Kociemba's two-phase algorithm, implemented from scratch
// from the published description of the algorithm (coordinates, move tables,
// pruning tables, IDA* in two phases). No code is copied from any existing
// solver: the coordinate ranking, table builders and search below are written
// here, in this file, for this entry.
//
// Phase 1 searches for a prefix that takes the cube into the subgroup
// G1 = <U, D, R2, F2, L2, B2> (corners and edges oriented, slice edges in the
// middle slice). Phase 2 then solves inside G1. Coordinates:
//   twist (3^7 = 2187), flip (2^11 = 2048), FRtoBR (11880),
//   URFtoDLF (20160), URtoDF (20160, only meaningful inside G1),
//   URtoUL (1320), UBtoDF (1320), corner parity (2).
// The extra combined table twistFlip (2187 x 2048) strengthens the phase-1
// heuristic: h1 = max(TF, sliceTwist, sliceFlip). It is generated at runtime
// (about 0.7 s locally, measured 29 Nov 2026) and never shipped in the repo.

import { solvedState, applyFace } from './cube.mjs';

// ---- sizes (from the coordinate definitions) ----
const N_TWIST = 2187; // 3^7
const N_FLIP = 2048; // 2^11
const N_FRTOBR = 11880;
const N_SLICE1 = 495; // C(12,4)
const N_SLICE2 = 24; // 4!
const N_URFTODLF = 20160; // C(8,6) * 6!
const N_URTODF = 20160; // inside G1: C(8,6) * 6!
const N_URTOUL = 1320; // C(12,3) * 3!
const N_UBTODF = 1320;
const N_PARITY = 2;

// Phase 2's moves: U U2 U' R2 F2 D D2 D' L2 B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

// ---- small combinatorics ----
function binom(n, k) {
  if (n < k || k < 0) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; }
  return s;
}
function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

// ---- partial-permutation ranking (colex combination rank + Lehmer order) ----
// Items are the cubies lo..hi (q of them) among n positions. rank =
// comboRank * q! + permRank, where comboRank is the colex rank of the set of
// positions holding the items and permRank is the Lehmer code of the items
// in position order. rank/unrank are exact inverses; the range is C(n,q)*q!.
function permRank(perm, lo, hi, n) {
  const q = hi - lo + 1;
  const fact = factorial(q);
  let combo = 0;
  let x = 0;
  const seq = new Array(q);
  for (let j = 0; j < n; j++) {
    const v = perm[j];
    if (v >= lo && v <= hi) {
      combo += binom(j, x + 1);
      seq[x] = v;
      x++;
    }
  }
  let prank = 0;
  const rest = [];
  for (let v = lo; v <= hi; v++) rest.push(v);
  for (let i = 0; i < q; i++) {
    const idx = rest.indexOf(seq[i]);
    prank = prank * (q - i) + idx;
    rest.splice(idx, 1);
  }
  return combo * fact + prank;
}

function permUnrank(index, lo, hi, n, perm) {
  const q = hi - lo + 1;
  const fact = factorial(q);
  let combo = (index / fact) | 0;
  let prank = index % fact;
  for (let j = 0; j < n; j++) perm[j] = -1;
  // Unrank the combination (colex): largest positions first.
  const pos = new Array(q);
  let rem = combo;
  for (let i = q - 1; i >= 0; i--) {
    let p = i;
    while (binom(p + 1, i + 1) <= rem) p++;
    pos[i] = p;
    rem -= binom(p, i + 1);
  }
  // Unrank the permutation (Lehmer code, most significant digit first).
  const rest = [];
  for (let v = lo; v <= hi; v++) rest.push(v);
  for (let i = 0; i < q; i++) {
    const f = factorial(q - 1 - i);
    const idx = (prank / f) | 0;
    prank -= idx * f;
    perm[pos[i]] = rest[idx];
    rest.splice(idx, 1);
  }
  return perm;
}

// ---- coordinate access on the flat state (see cube.mjs) ----
function twistOf(s) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + s[8 + i];
  return v;
}
function setTwist(s, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const o = v % 3;
    v = (v / 3) | 0;
    s[8 + i] = o;
    parity += o;
  }
  s[15] = (3 - (parity % 3)) % 3;
}
function flipOf(s) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + s[28 + i];
  return v;
}
function setFlip(s, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const o = v % 2;
    v = (v / 2) | 0;
    s[28 + i] = o;
    parity += o;
  }
  s[39] = (2 - (parity % 2)) % 2;
}
const _perm = new Int8Array(12);
function urfToDlfOf(s) {
  for (let i = 0; i < 8; i++) _perm[i] = s[i];
  return permRank(_perm, 0, 5, 8);
}
function urToUlOf(s) {
  for (let i = 0; i < 12; i++) _perm[i] = s[16 + i];
  return permRank(_perm, 0, 2, 12);
}
function ubToDfOf(s) {
  for (let i = 0; i < 12; i++) _perm[i] = s[16 + i];
  return permRank(_perm, 3, 5, 12);
}
function urToDfOf(s) {
  for (let i = 0; i < 12; i++) _perm[i] = s[16 + i];
  return permRank(_perm, 0, 5, 12);
}
function frToBrOf(s) {
  for (let i = 0; i < 12; i++) _perm[i] = s[16 + i];
  return permRank(_perm, 8, 11, 12);
}
function setUrfToDlf(s, v) {
  permUnrank(v, 0, 5, 8, _perm);
  for (let i = 0; i < 8; i++) s[i] = _perm[i];
}
function setUrToUl(s, v) {
  permUnrank(v, 0, 2, 12, _perm);
  for (let i = 0; i < 12; i++) s[16 + i] = _perm[i];
}
function setUbToDf(s, v) {
  permUnrank(v, 3, 5, 12, _perm);
  for (let i = 0; i < 12; i++) s[16 + i] = _perm[i];
}
function setFrToBr(s, v) {
  permUnrank(v, 8, 11, 12, _perm);
  for (let i = 0; i < 12; i++) s[16 + i] = _perm[i];
}
function setUrToDf(s, v) {
  permUnrank(v, 0, 5, 12, _perm);
  for (let i = 0; i < 12; i++) s[16 + i] = _perm[i];
}

/** Corner parity: 0 for an even corner permutation, 1 for odd. */
export function cornerParity(s) {
  let inv = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) if (s[j] > s[i]) inv++;
  }
  return inv % 2;
}

// A quarter turn is a 4-cycle (odd), so it flips corner parity; a half turn
// is even and keeps it. parityMove(p, m) is the parity after move m.
function parityMove(p, m) {
  return (m % 3 === 1) ? p : 1 - p;
}

// ---- move tables ----
// For each coordinate, table[value * 18 + m] = value after move m. Built by
// setting a state to each value, turning each face 1/2/3 times, and reading
// the coordinate back. The URtoDF table is only built for the 20160 values
// that occur inside G1 (see the note in the file header).
function moveTable(size, setFn, getFn) {
  const table = new Int32Array(size * 18);
  const st = solvedState();
  for (let i = 0; i < size; i++) {
    setFn(st, i);
    for (let face = 0; face < 6; face++) {
      for (let k = 0; k < 3; k++) {
        applyFace(st, face);
        table[i * 18 + face * 3 + k] = getFn(st);
      }
      applyFace(st, face);
    }
  }
  return table;
}

// ---- pruning tables (breadth-first search from the solved state) ----
// Built with a frontier queue: each state is processed once. table[i] is the
// fewest moves from the solved state to i in the projected space, so it never
// overestimates the true distance (admissible for IDA*).
function pruningTable(size, moves, nextFn, start) {
  const table = new Uint8Array(size).fill(255);
  const root = start === undefined ? 0 : start;
  table[root] = 0;
  let frontier = new Int32Array(1);
  frontier[0] = root;
  let done = 1;
  let depth = 0;
  while (done < size) {
    depth++;
    const next = new Int32Array(frontier.length * moves.length);
    let nlen = 0;
    for (let fi = 0; fi < frontier.length; fi++) {
      const i = frontier[fi];
      for (let k = 0; k < moves.length; k++) {
        const j = nextFn(i, moves[k]);
        if (table[j] === 255) {
          table[j] = depth;
          next[nlen++] = j;
          done++;
        }
      }
    }
    frontier = next.subarray(0, nlen);
    if (nlen === 0) break; // unreachable states (should not happen here)
  }
  return table;
}

/** Builds every table once. ~2.4 s locally (29 Nov 2026), ~8.7 MB of RAM. */
export function buildTables() {
  const t = {};
  t.twist = moveTable(N_TWIST, setTwist, twistOf);
  t.flip = moveTable(N_FLIP, setFlip, flipOf);
  t.frToBr = moveTable(N_FRTOBR, setFrToBr, frToBrOf);
  t.urfToDlf = moveTable(N_URFTODLF, setUrfToDlf, urfToDlfOf);
  t.urToDf = moveTable(N_URTODF, setUrToDf, urToDfOf);
  t.urToUl = moveTable(N_URTOUL, setUrToUl, urToUlOf);
  t.ubToDf = moveTable(N_UBTODF, setUbToDf, ubToDfOf);
  // Slice-1 move table: sliceMove[slice * 18 + m] is the slice1 (which four
  // positions hold the middle-slice edges) after move m. It replaces the
  // per-node frToBr lookup plus division in the phase-1 hot loop: slice1
  // only depends on the old slice1, never on the slice2 order, so the
  // representative with slice2 = 0 (index slice * 24) gives the same value.
  // Uint16Array, NOT Uint8Array: slice1 is a combination rank 0..494 and
  // does not fit in a byte (a Uint8Array silently truncates it mod 256).
  // Size: 495 * 18 * 2 = 17,820 bytes.
  t.sliceMove = new Uint16Array(N_SLICE1 * 18);
  for (let slice = 0; slice < N_SLICE1; slice++) {
    for (let m = 0; m < 18; m++) t.sliceMove[slice * 18 + m] = (t.frToBr[slice * 24 * 18 + m] / 24) | 0;
  }
  // Merge: (URtoUL, UBtoDF) -> URtoDF, for the 336 x 336 pairs that occur
  // inside G1 (in G1 both coordinates are < 336). -1 when the pair is
  // inconsistent (two edges claiming one position).
  t.merge = new Int32Array(336 * 336);
  const a = solvedState();
  const b = solvedState();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      setUrToUl(a, x);
      setUbToDf(b, y);
      let bad = false;
      for (let i = 0; i < 12; i++) {
        if (a[16 + i] !== -1) {
          if (b[16 + i] !== -1) { bad = true; break; }
          b[16 + i] = a[16 + i];
        }
      }
      t.merge[x * 336 + y] = bad ? -1 : urToDfOf(b);
    }
  }
  const all18 = [];
  for (let m = 0; m < 18; m++) all18.push(m);
  // The slice1 of the solved cube (the colex rank of the four middle-slice
  // positions 8,9,10,11). The slice pruning tables must BFS from the solved
  // pair (twist 0 / flip 0, this slice1), not from index 0: in this ranking
  // the solved slice1 is not 0.
  const slice1Solved = (frToBrOf(solvedState()) / N_SLICE2) | 0;
  // Phase-1 pruning: (slice1, twist) and (slice1, flip). Index layout is
  // twist * 495 + slice1 (resp. flip * 495 + slice1). slice1 = FRtoBR / 24:
  // which four positions hold the slice edges. The transition of slice1
  // after a move is read off the FRtoBR table at the B=0 representative.
  t.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all18, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return t.twist[twist * 18 + m] * N_SLICE1 + t.sliceMove[slice * 18 + m];
  }, slice1Solved);
  t.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all18, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return t.flip[flip * 18 + m] * N_SLICE1 + t.sliceMove[slice * 18 + m];
  }, slice1Solved);
  // Phase-2 pruning: (coordinate, slice2, parity). slice2 = FRtoBR % 24, the
  // order of the slice edges. Inside G1 the slice edges stay in the slice,
  // so slice2 evolves on its own; the transition reads the FRtoBR table at
  // the representative whose slice1 is the solved one (slice1Solved) — the
  // new slice2 is that value % 24.
  const frRep = (slice) => slice1Solved * N_SLICE2 + slice;
  t.sliceUrfToDlfParity = pruningTable(N_SLICE2 * N_URFTODLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (t.urfToDlf[c * 18 + m] * N_SLICE2 + (t.frToBr[frRep(slice) * 18 + m] % N_SLICE2)) * 2 + parityMove(parity, m);
  });
  t.sliceUrToDfParity = pruningTable(N_SLICE2 * N_URTODF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (t.urToDf[c * 18 + m] * N_SLICE2 + (t.frToBr[frRep(slice) * 18 + m] % N_SLICE2)) * 2 + parityMove(parity, m);
  });
  // Combined twist x flip table (2187 x 2048). Index twist * 2048 + flip.
  // Its distance ignores the slice, so it complements the two slice tables.
  const TF = new Uint8Array(N_TWIST * N_FLIP).fill(255);
  TF[0] = 0;
  let fr = new Int32Array(1);
  fr[0] = 0;
  let tdone = 1;
  let tdepth = 0;
  while (tdone < N_TWIST * N_FLIP) {
    tdepth++;
    const nx = new Int32Array(fr.length * 18);
    let nlen = 0;
    for (let fi = 0; fi < fr.length; fi++) {
      const s = fr[fi];
      const tw = (s / N_FLIP) | 0;
      const fl = s % N_FLIP;
      const tb = tw * 18;
      const fb = fl * 18;
      for (let m = 0; m < 18; m++) {
        const ns = t.twist[tb + m] * N_FLIP + t.flip[fb + m];
        if (TF[ns] === 255) { TF[ns] = tdepth; nx[nlen++] = ns; tdone++; }
      }
    }
    fr = nx.subarray(0, nlen);
    if (nlen === 0) break;
  }
  t.twistFlip = TF;
  return t;
}

// ---- search ----

// Moves allowed after a move of face `last` (6 = no previous move): never the
// same face twice running, and two opposite faces only in the order U D,
// R L, F B (so no U D U either). The same rule governs the generator's
// scrambles, so no solution is lost by it.
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last < 7; last++) {
  const a1 = [];
  for (let face = 0; face < 6; face++) {
    if (last !== 6 && (face === last || face === last - 3)) continue;
    for (let p = 0; p < 3; p++) a1.push(face * 3 + p);
  }
  NEXT1.push(a1);
  NEXT2.push(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)));
}

const P2_ATTEMPT_CAP = 20000; // nodes for one phase-2 attempt (measured: successes need <= ~700)
const P2_OFFSET_MAX = 5; // try togo = d2min .. d2min+5 (measured: successes live there)

// Reversed DFS orders: the same move sets in the opposite order. A truncated
// (node-capped) search only covers a prefix of the tree in DFS order, so the
// reversed order covers a different prefix; which prefix holds the shorter
// solutions is measured per cube in the benches, never assumed.
const NEXT1R = NEXT1.map((a) => [...a].reverse());
const NEXT2R = NEXT2.map((a) => [...a].reverse());

/**
 * The moves allowed in a phase after a move of face `last` (6 = no previous
 * move), in the requested DFS order ('normal' or 'reversed'). Phase 1 has
 * 18 moves, phase 2 has 10.
 */
export function nextMoves(phase, last, order) {
  const rev = order === 'reversed';
  if (phase === 1) return rev ? NEXT1R[last] : NEXT1[last];
  return rev ? NEXT2R[last] : NEXT2[last];
}

/**
 * Solves one cube. `t` is the tables from buildTables(), `state` the cube.
 * Options: nodeCap (hard node budget for this call), depth1 (phase-1 depth,
 * default 12), hardTarget (never chase totals above this, default 20),
 * incumbent (an already-known solution to improve, or null to find one first),
 * onlyDepth (probe phase 2 only at phase-1 nodes of exactly this depth, or
 * null for every G1 node), onFirst (called with the first <=22 solution as
 * soon as it exists), p2OffsetMax (phase-2 togo is tried from d2min up to
 * d2min + this, default 5 — measured in v1), p2AttemptCap (nodes allowed for
 * one phase-2 attempt, default 20000), moveOrder ('normal' or 'reversed',
 * default 'normal'). Returns {moves, nodes, p2Attempts, p2Successes}.
 * Deterministic: the only cutoff is the node counter; no clock, no randomness.
 */
export function solveCube(t, state, opts) {
  const nodeCap = opts.nodeCap;
  const depth1 = opts.depth1 === undefined ? 12 : opts.depth1;
  const hardTarget = opts.hardTarget === undefined ? 20 : opts.hardTarget;
  const onlyDepth = opts.onlyDepth === undefined ? null : opts.onlyDepth;
  const p2OffsetMax = opts.p2OffsetMax === undefined ? P2_OFFSET_MAX : opts.p2OffsetMax;
  const p2AttemptCap = opts.p2AttemptCap === undefined ? P2_ATTEMPT_CAP : opts.p2AttemptCap;
  const moveOrder = opts.moveOrder === undefined ? 'normal' : opts.moveOrder;
  const flip0 = flipOf(state);
  const twist0 = twistOf(state);
  const frToBr0 = frToBrOf(state);
  const slice0 = (frToBr0 / 24) | 0;
  const parity0 = cornerParity(state);
  const urfToDlf0 = urfToDlfOf(state);
  const urToUl0 = urToUlOf(state);
  const ubToDf0 = ubToDfOf(state);

  // Local aliases for the tables: the search reads them millions of times,
  // and a property lookup on `t` per read is measurable at that volume.
  const twistT = t.twist;
  const flipT = t.flip;
  const frT = t.frToBr;
  const urfT = t.urfToDlf;
  const urT = t.urToDf;
  const urUlT = t.urToUl;
  const ubDfT = t.ubToDf;
  const mergeT = t.merge;
  const sliceMoveT = t.sliceMove;
  const tfT = t.twistFlip;
  const slFlipT = t.sliceFlip;
  const slTwistT = t.sliceTwist;
  const p2EdgeT = t.sliceUrToDfParity;
  const p2CornerT = t.sliceUrfToDlfParity;

  // h1 = max(TF, sliceFlip, sliceTwist) is inlined in phase1 (v6: a closure
  // call per node is measurable at ~750M nodes). The TF lookup runs first:
  // when it alone already exceeds the remaining depth, the node is pruned
  // without the two slice lookups (the value is the same max either way).
  // dist2 = max(edge table, corner table), with the same short-circuit:
  // when the first already exceeds togo, the second lookup is skipped.
  const dist2 = (urToDf, urfToDlf, frToBr, parity, togo) => {
    const slice2 = frToBr % N_SLICE2; // in G1, frToBr = slice1Solved * 24 + slice2
    const a = p2EdgeT[(N_SLICE2 * urToDf + slice2) * 2 + parity];
    if (a > togo) return a;
    const b = p2CornerT[(N_SLICE2 * urfToDlf + slice2) * 2 + parity];
    return a > b ? a : b;
  };

  const path = new Int8Array(32);
  const p2path = new Int8Array(32);
  let spent = 0;
  let stop = false;
  let p2used = 0;
  let p2Attempts = 0;
  let p2Successes = 0;

  let best = opts.incumbent ? Array.from(opts.incumbent) : null;
  let bestLen = best ? best.length : 99;

  function phase2(depth, togo, urToDf, urfToDlf, frToBr, parity, last) {
    if (++spent > nodeCap) { stop = true; return false; }
    if (++p2used > p2AttemptCap) return false;
    // One dist2 per node: it serves both the solved check (togo 0) and the
    // pruning check, instead of being computed twice as in v1.
    const d2 = dist2(urToDf, urfToDlf, frToBr, parity, togo);
    if (d2 > togo) return false;
    if (togo === 0) return d2 === 0;
    const next = moveOrder === 'reversed' ? NEXT2R[last] : NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      p2path[depth] = m;
      if (phase2(depth + 1, togo - 1, urT[urToDf * 18 + m], urfT[urfToDlf * 18 + m], frT[frToBr * 18 + m], parityMove(parity, m), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  // Try phase 2 from a G1 node at depth d1. `limit` is the longest total we
  // still care about. Returns true when the search should stop entirely.
  function tryPhase2(d1, urToDf, urfToDlf, frToBr, parity, last, limit, firstMode) {
    // d2min is only used against (limit - d1): passing that as the togo
    // lets dist2 short-circuit when the edge table alone already exceeds it.
    const d2min = dist2(urToDf, urfToDlf, frToBr, parity, limit - d1);
    if (d1 + d2min > limit) return false;
    const top = firstMode ? limit - d1 : Math.min(d2min + p2OffsetMax, limit - d1);
    for (let togo = d2min; togo <= top; togo++) {
      p2used = 0;
      p2Attempts++;
      if (phase2(0, togo, urToDf, urfToDlf, frToBr, parity, last)) {
        best = Array.from(path.subarray(0, d1)).concat(Array.from(p2path.subarray(0, togo)));
        bestLen = d1 + togo;
        p2Successes++;
        return true; // in first mode this ends the search; in deep mode it
        // only records a better incumbent and the caller continues.
      }
      if (stop) return true;
      if (p2used > p2AttemptCap) break; // attempt capped: larger togo costs more
    }
    return false;
  }

  // IDA* phase-1 enumeration to exactly maxD1. `onLeaf` is called at every
  // G1 node with (d1, urToDf, urfToDlf, frToBr, parity, last) and returns true
  // to stop the whole search. `last` is the face of the previous move (6 =
  // none); passing it down avoids re-reading path[depth - 1] at every node.
  function phase1(depth, togo, flip, twist, slice, last, onLeaf) {
    if (++spent > nodeCap) { stop = true; return; }
    // h1 = max(TF, sliceFlip, sliceTwist), inlined (v6): the TF lookup runs
    // first — when it alone already exceeds the remaining depth, the node
    // is pruned without the two slice lookups (same max either way).
    let h = tfT[twist * N_FLIP + flip];
    if (h <= togo) {
      const b = slFlipT[N_SLICE1 * flip + slice];
      if (b > togo) h = b;
      else {
        const c = slTwistT[N_SLICE1 * twist + slice];
        h = h > b ? (h > c ? h : c) : (b > c ? b : c);
      }
    }
    if (h === 0) {
      // LAZY coordinates (v6): the phase-2 coordinates (urfToDlf, frToBr,
      // parity, urToUl, ubToDf) are recovered by replaying the path from
      // the initial cube — they are needed only at G1 nodes, and bench-r6a
      // measured G1 nodes at <= 37,081 of 758,803,313 nodes (0.005%), so
      // the replay costs ~2M lookups against ~36B saved. The replay gives
      // the same values the eager per-edge updates gave (same tables, same
      // moves), so the search tree, node counts and results are identical.
      let urfToDlf = urfToDlf0;
      let frToBr = frToBr0;
      let parity = parity0;
      let urToUl = urToUl0;
      let ubToDf = ubToDf0;
      for (let i = 0; i < depth; i++) {
        const m = path[i];
        urfToDlf = urfT[urfToDlf * 18 + m];
        frToBr = frT[frToBr * 18 + m];
        parity = (m % 3 === 1) ? parity : 1 - parity;
        urToUl = urUlT[urToUl * 18 + m];
        ubToDf = ubDfT[ubToDf * 18 + m];
      }
      const urToDf = mergeT[urToUl * 336 + ubToDf];
      if (urToDf !== -1 && urToDf !== undefined) {
        if (onLeaf(depth, urToDf, urfToDlf, frToBr, parity, last)) { stop = true; return; }
        if (stop) return;
      }
    }
    if (togo === 0) return;
    if (h > togo) return;
    // Only flip/twist/slice advance per edge (v6): the other coordinates
    // are replayed lazily at G1 nodes (see above). Base indices are
    // hoisted out of the loop.
    const next = moveOrder === 'reversed' ? NEXT1R[last] : NEXT1[last];
    const fb = flip * 18;
    const tb = twist * 18;
    const sb = slice * 18;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipT[fb + m], twistT[tb + m], sliceMoveT[sb + m], (m / 3) | 0, onLeaf);
      if (stop) return;
    }
  }

  // Phase 0: the first solution of at most 22 moves (the house baseline's
  // answer, found the same way). Cheap: a few hundred thousand nodes.
  if (!best) {
    for (let d1 = 0; d1 < 23 && !stop; d1++) {
      phase1(0, d1, flip0, twist0, slice0, 6,
        (depth, urToDf, urfToDlf, frToBr, parity, last) => tryPhase2(depth, urToDf, urfToDlf, frToBr, parity, last, 22, true));
      if (best) break;
    }
    if (opts.onFirst && best) opts.onFirst(Array.from(best));
    if (!best) return { moves: best, nodes: spent, p2Attempts, p2Successes }; // no solution found at all
  }

  // Deepening: one DFS to depth1, probing phase 2 at G1 nodes. The probe
  // only chases totals below the incumbent (and never above hardTarget).
  // (Phase 0 leaves `stop` set on success; clear it — the deepening is a
  // fresh search under the same node cap.)
  stop = false;
  phase1(0, depth1, flip0, twist0, slice0, 6,
    (depth, urToDf, urfToDlf, frToBr, parity, last) => {
      if (onlyDepth !== null && depth !== onlyDepth) return false;
      const limit = bestLen - 1 < hardTarget ? bestLen - 1 : hardTarget;
      if (tryPhase2(depth, urToDf, urfToDlf, frToBr, parity, last, limit, false)) return false;
      return stop;
    });

  return { moves: best, nodes: spent, p2Attempts, p2Successes };
}
