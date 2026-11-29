// cube.mjs — cubie-level model of the 3x3x3 cube, written from scratch.
// A cube state is one flat Int8Array(40):
//   [0..7]   corner permutation cp (corner i holds cubie cp[i])
//   [8..15]  corner orientation co (0..2)
//   [16..27] edge permutation ep
//   [28..39] edge orientation eo (0..1)
// Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edges:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// A move is face*3 + power: face U=0 R=1 F=2 D=3 L=4 B=5, power 0 = quarter
// clockwise, 1 = half, 2 = counter-quarter. All 18 moves count one in the
// half-turn metric. Facelet strings are Kociemba's order: faces U R F D L B,
// nine facelets each, read row by row as seen from outside.

export const FACES = 'URFDLB';

// The six face turns, as cubie permutations and orientation changes. These are
// the definition of what a face turn does to the cubies (geometry of the cube):
// cpNew[to] = cpOld[cpMove[to]], coNew[to] = (coOld[cpMove[to]] + coMove[to]) % 3,
// and the same for edges with % 2. One entry per face U R F D L B.
const TURN = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet indices (0..53) of each corner's three stickers, in the order of the
// corner's own colours; and of each edge's two stickers. Facelet index =
// 9 * face + position-in-face (row-major, as seen from outside).
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A fresh solved state. */
export function solvedState() {
  const s = new Int8Array(40);
  for (let i = 0; i < 8; i++) s[i] = i;
  for (let i = 0; i < 12; i++) s[16 + i] = i;
  return s;
}

/** A copy of a state. */
export function cloneState(s) {
  return new Int8Array(s);
}

/** True when the state is the solved cube. */
export function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s[i] !== i || s[8 + i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s[16 + i] !== i || s[28 + i] !== 0) return false;
  return true;
}

// Scratch space for one face turn (module-local, single-threaded use only).
const _cp = new Int8Array(8);
const _co = new Int8Array(8);
const _ep = new Int8Array(12);
const _eo = new Int8Array(12);

/** Applies one face turn (a BASIC turn) in place. */
export function applyFace(s, face) {
  const t = TURN[face];
  for (let to = 0; to < 8; to++) {
    const from = t.cp[to];
    _cp[to] = s[from];
    _co[to] = (s[8 + from] + t.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = t.ep[to];
    _ep[to] = s[16 + from];
    _eo[to] = (s[28 + from] + t.eo[to]) % 2;
  }
  s.set(_cp, 0);
  s.set(_co, 8);
  s.set(_ep, 16);
  s.set(_eo, 28);
  return s;
}

/** Applies move number m (face*3 + power) in place. */
export function applyMove(s, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(s, face);
  return s;
}

/** The inverse of move number m. */
export function inverseMove(m) {
  const face = (m / 3) | 0;
  const power = m % 3;
  // quarter -> counter-quarter, half -> half, counter-quarter -> quarter.
  return face * 3 + (power === 0 ? 2 : power === 2 ? 0 : 1);
}

/**
 * The inverse cube: the state that undoes s. Cubie i in s sits at position
 * cp[i] with twist co[i]; in the inverse it sits back at i, with twist
 * (-co[i]) mod 3. Edges are the same, except an edge's flip is its own
 * inverse, so eo carries over unchanged. invertState is an involution:
 * invertState(invertState(s)) is s again. Used for the inverse-cube probe:
 * solving the inverse and inverting the solution back solves the original.
 */
export function invertState(s) {
  const inv = new Int8Array(40);
  for (let i = 0; i < 8; i++) {
    inv[s[i]] = i;
    inv[8 + s[i]] = (3 - s[8 + i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv[16 + s[16 + i]] = i;
    inv[28 + s[16 + i]] = s[28 + i];
  }
  return inv;
}

/** Inverts a whole solution: reverse the order, invert each move. */
export function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = inverseMove(moves[moves.length - 1 - i]);
  return out;
}

/** The name of move number m: U, U2, U', R, ... */
export function moveName(m) {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

/** Parses a move string (tokens separated by white space) to move numbers, or null. */
export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const mm = /^([URFDLB])([2']?)$/.exec(tok);
    if (mm === null) return null;
    out.push(FACES.indexOf(mm[1]) * 3 + (mm[2] === '' ? 0 : mm[2] === '2' ? 1 : 2));
  }
  return out;
}

/** The 54-letter facelet string of a state. */
export function toFacelets(s) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + s[8 + i]) % 3]] = CORNER_COLOR[s[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + s[28 + i]) % 2]] = EDGE_COLOR[s[16 + i]][n];
    }
  }
  return out.join('');
}

/**
 * The state a 54-letter facelet string names, or null when it names no cube
 * (wrong length, wrong letters, wrong centres, a corner or edge twice, or a
 * string whose cubies do not round-trip).
 */
export function parseCube(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const s = solvedState();
  const seenC = new Array(8).fill(false);
  for (let i = 0; i < 8; i++) {
    // Orientation: the sticker that carries U or D tells the twist.
    let ori = 0;
    while (ori < 3 && str[CORNER_FACELET[i][ori]] !== 'U' && str[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = str[CORNER_FACELET[i][ori]];
    const c1 = str[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = str[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === c0 && CORNER_COLOR[k][1] === c1 && CORNER_COLOR[k][2] === c2) { j = k; break; }
    }
    if (j < 0 || seenC[j]) return null;
    seenC[j] = true;
    s[i] = j;
    s[8 + i] = ori;
  }
  const seenE = new Array(12).fill(false);
  for (let i = 0; i < 12; i++) {
    const a = str[EDGE_FACELET[i][0]];
    const b = str[EDGE_FACELET[i][1]];
    let j = -1;
    let o = 0;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k][0] === a && EDGE_COLOR[k][1] === b) { j = k; o = 0; break; }
      if (EDGE_COLOR[k][0] === b && EDGE_COLOR[k][1] === a) { j = k; o = 1; break; }
    }
    if (j < 0 || seenE[j]) return null;
    seenE[j] = true;
    s[16 + i] = j;
    s[28 + i] = o;
  }
  if (toFacelets(s) !== str) return null;
  return s;
}
