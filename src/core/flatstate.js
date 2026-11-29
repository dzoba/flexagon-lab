// A flat flexagon state: a ring of n sectors around a centre, each sector a stack of leaves.
//
// sectors[k] lists placements bottom→top. A placement { leaf, vC, vA, vB } says which of the
// leaf's own vertices sits at the centre (vC), on radius k (vA) and on radius k+1 (vB).
// Radius k points at angle Σ_{i<k} α_i, where α_i is the centre angle of sector i, so the
// whole state is drawn counter-clockwise from radius 0 along +x, viewed from +z ("top").

import { angleAt, dist2, sub2, cross2, ptKey } from './geom.js';

const TAU = 2 * Math.PI;

export function makeFlatState(leaves, hinges, sectors) {
  const state = { leaves, hinges, sectors, n: sectors.length, errors: [] };
  const n = state.n;
  state.angles = sectors.map((s, k) => {
    const as = s.map((p) => angleAt(leaves[p.leaf][p.vA], leaves[p.leaf][p.vC], leaves[p.leaf][p.vB]));
    if (as.some((a) => Math.abs(a - as[0]) > 1e-6)) state.errors.push(`sector ${k} mixes leaves with different centre angles`);
    return as[0];
  });
  state.radii = Array.from({ length: n }, (_, k) => {
    const ls = [];
    for (const p of sectors[k]) ls.push(dist2(leaves[p.leaf][p.vC], leaves[p.leaf][p.vA]));
    for (const p of sectors[(k - 1 + n) % n]) ls.push(dist2(leaves[p.leaf][p.vC], leaves[p.leaf][p.vB]));
    if (ls.some((l) => Math.abs(l - ls[0]) > 1e-6)) state.errors.push(`radius ${k} has leaves of different lengths`);
    return ls[0];
  });
  state.angleSum = state.angles.reduce((a, b) => a + b, 0);
  if (Math.abs(state.angleSum - TAU) > 1e-6) state.errors.push(`centre angles sum to ${(state.angleSum * 180 / Math.PI).toFixed(2)}°, not 360°`);
  // where each leaf is
  state.where = new Map();
  sectors.forEach((s, k) => s.forEach((p, layer) => state.where.set(p.leaf, { sector: k, layer, p })));
  if (!state.errors.length) state.errors.push(...layerViolations(state));
  return state;
}

/** 2D direction of radius k. */
export function radiusAngle(state, k) {
  let a = 0;
  for (let i = 0; i < k; i++) a += state.angles[i];
  return a;
}

/**
 * Place a convex polygon leaf L (its own coordinates) so that vertex vC lands on C, the edge
 * vC→vA runs along C→RA and the leaf lies on RB's side. Works in 2D or 3D (points as arrays);
 * every vertex follows rigidly, so this handles triangles, squares or any convex polygon.
 */
export function placeLeaf(L, vC, vA, vB, C, RA, RB) {
  const d = C.length;
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const dot = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0);
  const nrm = (a) => { const l = Math.sqrt(dot(a, a)); return a.map((x) => x / l); };
  const e1 = nrm(sub(RA, C));
  const rb = sub(RB, C);
  const e2 = nrm(rb.map((x, i) => x - dot(rb, e1) * e1[i]));
  const u1 = nrm(sub(L[vA], L[vC]));
  const lb = sub(L[vB], L[vC]);
  const u2 = nrm(lb.map((x, i) => x - dot(lb, u1) * u1[i]));
  return L.map((p) => {
    const q = sub(p, L[vC]);
    const x = dot(q, u1), y = dot(q, u2);
    return Array.from({ length: d }, (_, i) => C[i] + x * e1[i] + y * e2[i]);
  });
}

/** The two polygon neighbours of vertex v. */
export const neighbours = (L, v) => [(v + L.length - 1) % L.length, (v + 1) % L.length];

/** Canonical 2D positions of every leaf's vertices in this state (index = leaf id). */
export function flatPositions(state) {
  const out = [];
  const n = state.n;
  const rp = Array.from({ length: n + 1 }, (_, k) => {
    const a = radiusAngle(state, k);
    const L = state.radii[k % n];
    return [L * Math.cos(a), L * Math.sin(a)];
  });
  state.sectors.forEach((s, k) => {
    for (const p of s) out[p.leaf] = placeLeaf(state.leaves[p.leaf], p.vC, p.vA, p.vB, [0, 0], rp[k], rp[k + 1]);
  });
  return out;
}

/** True when the leaf shows its front side to +z in this placement. */
export function frontUp(state, p) {
  const L = state.leaves[p.leaf];
  // orientation of (vC, vA, vB) in the leaf's own (net) coordinates; world order is CCW
  return cross2(sub2(L[p.vA], L[p.vC]), sub2(L[p.vB], L[p.vC])) > 0;
}

/** Every hinge's two endpoints coincide in the canonical flat layout. Returns broken hinges. */
export function tornHinges(state, positions = flatPositions(state)) {
  const bad = [];
  for (const h of state.hinges) {
    for (let k = 0; k < 2; k++) {
      const p = positions[h.l1][h.v1[k]], q = positions[h.l2][h.v2[k]];
      if (dist2(p, q) > 1e-6) { bad.push(h); break; }
    }
  }
  return bad;
}

/** Leaf sides visible from the top and from the bottom: arrays of "leaf:F" / "leaf:B". */
export function visibleSides(state) {
  const top = [], bottom = [];
  for (const s of state.sectors) {
    const t = s[s.length - 1], b = s[0];
    top.push(`${t.leaf}${frontUp(state, t) ? 'F' : 'B'}`);
    bottom.push(`${b.leaf}${frontUp(state, b) ? 'B' : 'F'}`);
  }
  return { top, bottom };
}

/** Rotate the state in its plane by `r` sectors (pure relabelling). */
export function rotateState(state, r) {
  const n = state.n;
  const sectors = Array.from({ length: n }, (_, k) => state.sectors[(k + r + n) % n]);
  return makeFlatState(state.leaves, state.hinges, sectors);
}

/** Turn the flexagon over (rotate π about the x axis). */
export function turnOver(state) {
  const n = state.n;
  const sectors = Array.from({ length: n }, (_, k) =>
    [...state.sectors[n - 1 - k]].reverse().map(({ leaf, vC, vA, vB }) => ({ leaf, vC, vA: vB, vB: vA })));
  return makeFlatState(state.leaves, state.hinges, sectors);
}

const serial = (sectors) => sectors.map((s) => s.map((p) => `${p.leaf}.${p.vC}${p.vA}${p.vB}`).join(',')).join('|');

/** Key identifying the physical state up to rotation (and, if `flip`, turning over). */
export function stateKey(state, flip = true) {
  let best = null;
  const variants = flip ? [state, turnOver(state)] : [state];
  for (const v of variants) {
    for (let r = 0; r < v.n; r++) {
      const s = serial(Array.from({ length: v.n }, (_, k) => v.sectors[(k + r) % v.n]));
      if (best === null || s < best) best = s;
    }
  }
  return best;
}

/** Short description of the pat sizes, e.g. "2 1 2 1 2 1". */
export const patSizes = (state) => state.sectors.map((s) => s.length).join(' ');

/**
 * Physical (zero-thickness) layer-order check. Looks at every crease line of the flat ring
 * (each radius and each sector's outer edge) and the paper that meets it there:
 *  - folds: two leaves of the same sector hinged along that line (a U-turn at the line);
 *  - crossings: leaves of the two neighbouring sectors hinged across a radius (paper that
 *    passes straight through the line).
 * Paper may not pass through paper: folds on one side must nest or be disjoint, crossings
 * must keep their order, and a fold may not wrap around a layer that crosses the line.
 * Returns a list of human-readable violations (empty when the state is physically valid).
 */
export function layerViolations(state) {
  const n = state.n;
  const where = state.where;
  // classify each hinge's crease line by where it lies in the flat layout
  const pos = flatPositions(state);
  const C0 = ptKey([0, 0]);
  const radiusKeys = new Map();
  for (let k = 0; k < n; k++) {
    const p = state.sectors[k][0];
    radiusKeys.set(ptKey(pos[p.leaf][p.vA]), k);
  }
  const lineOf = (leaf, vs) => {
    const ks = vs.map((v) => ptKey(pos[leaf][v]));
    if (ks.includes(C0)) return { kind: 'r', idx: radiusKeys.get(ks.find((x) => x !== C0)) };
    return { kind: 'o', idx: where.get(leaf).sector, key: [...ks].sort().join('~') };
  };
  const folds = new Map(); // `${line}|${sector}` -> [{lo,hi}]
  const crossings = new Map(); // radius -> [{left, right}] (layers in sector r-1 and r)
  const out = [];
  for (const h of state.hinges) {
    const A = where.get(h.l1), B = where.get(h.l2);
    const la = lineOf(h.l1, h.v1);
    const line = la.kind === 'r' ? `r${la.idx}` : `o${la.idx}:${la.key}`;
    if (A.sector === B.sector) {
      const key = `${line}|${A.sector}`;
      if (!folds.has(key)) folds.set(key, []);
      folds.get(key).push({ lo: Math.min(A.layer, B.layer), hi: Math.max(A.layer, B.layer), h });
    } else {
      const r = la.idx;
      const left = A.sector === (r - 1 + n) % n ? A : B;
      const right = left === A ? B : A;
      if (!crossings.has(r)) crossings.set(r, []);
      crossings.get(r).push({ left: left.layer, right: right.layer, h });
    }
  }
  for (const [key, fs] of folds) {
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      const [a, b] = fs[i].lo < fs[j].lo ? [fs[i], fs[j]] : [fs[j], fs[i]];
      if (a.lo < b.lo && b.lo < a.hi && a.hi < b.hi) out.push(`folds cross at ${key}`);
    }
  }
  for (const [r, cs] of crossings) {
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      if ((cs[i].left - cs[j].left) * (cs[i].right - cs[j].right) <= 0) out.push(`crossings swap order at radius ${r}`);
    }
    for (const side of ['left', 'right']) {
      const sector = side === 'left' ? (r - 1 + n) % n : r;
      for (const f of folds.get(`r${r}|${sector}`) || []) {
        for (const c of cs) if (c[side] > f.lo && c[side] < f.hi) out.push(`fold in sector ${sector} wraps a crossing at radius ${r}`);
      }
    }
  }
  return out;
}
