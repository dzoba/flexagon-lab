// The pinch flex, computed as rigid geometry rather than as a lookup rule.
//
// Phase 1 ("close"): the flat ring folds about its centre O as a single-vertex mechanism.
// Every other radius (the *spine* radii, parity p) swings up to the +z axis while the others
// (the *page* radii) swing up to angle σ from it. Each pair of sectors on either side of a
// page radius closes flat into one *page*, and the pages fan around the spine like a book.
// All spine radii end at one point T on the axis.
//
// Phase 2 ("reopen"): the book opens around T instead of O. Each page's stack is split into
// two halves; each half becomes a new sector around T. A split is legal only if no hinge is
// torn: every hinge that crosses the split must lie on the page edge T-P (which becomes a new
// radius), and spine hinges between neighbouring pages must join the halves that face each
// other. All legal split combinations are enumerated, each giving a different resulting state.
//
// Nothing here is specific to hexagons: it works for any even n where every centre angle is
// σ = 360°/n, the spine radii share one length, and the leaf angle at T is also σ (which is
// what makes the reopened ring lie flat). When the angle at T differs, the reopened ring
// would be a cone (sum < 360°) or a saddle (sum > 360°); that is reported, not attempted.

import { sub3, add3, scale3, dot3, cross3, norm3, triNormal3, centroid3, dist3, angleAt, smoothstep } from './geom.js';
import { makeFlatState, placeLeaf } from './flatstate.js';

/**
 * Label a leaf's vertices by where they sit in the book, walking around the polygon from the
 * centre corner O through T (the spine tip): O, T, Q (T's other neighbour, which becomes the new
 * page radius after reopening), then V3, V4, ... For a triangle Q is the page tip P.
 */
function bookLabels(L, vC, vT) {
  const k = L.length;
  const dir = (vT - vC + k) % k === 1 ? 1 : -1;
  const lab = {};
  for (let i = 0; i < k; i++) lab[(vC + dir * i + k * k) % k] = i === 0 ? 'O' : i === 1 ? 'T' : i === 2 ? 'Q' : `V${i}`;
  return lab;
}

const TAU = 2 * Math.PI;
const mod = (a, n) => ((a % n) + n) % n;

/** Directions of all radii at mechanism parameter t (0 = flat, 1 = book). */
function radiusDirs(n, parity, t, axis, azimuths) {
  const sigma = TAU / n;
  const thU = (1 - t) * Math.PI / 2; // spine polar angle from the axis
  const A = Math.cos(thU), B = Math.sin(thU) * Math.cos(sigma);
  const R = Math.hypot(A, B);
  const thV = Math.atan2(B, A) + Math.acos(Math.max(-1, Math.min(1, Math.cos(sigma) / R)));
  return azimuths.map((phi, j) => {
    const th = mod(j - parity, 2) === 0 ? thU : thV;
    const h = [Math.cos(phi) * Math.sin(th), Math.sin(phi) * Math.sin(th), 0];
    return add3(h, scale3(axis, Math.cos(th)));
  });
}

/** Radius endpoints around `centre` at parameter t. */
function mechanism(n, parity, t, centre, axis, lengths) {
  const az = Array.from({ length: n }, (_, j) => (j * TAU) / n);
  return radiusDirs(n, parity, t, axis, az).map((d, j) => add3(centre, scale3(d, lengths[j])));
}

/** Sector k's triangle (centre, R_k, R_{k+1}). */
const sectorTri = (C, R, k) => [C, R[k], R[(k + 1) % R.length]];

/** Check whether a pinch with this parity is geometrically possible. */
export function pinchGeometry(state, parity) {
  const n = state.n;
  const sigma = TAU / n;
  if (n % 2) return { ok: false, reason: `odd number of sectors (${n})` };
  if (state.angles.some((a) => Math.abs(a - sigma) > 1e-6)) return { ok: false, reason: 'centre angles are not all equal' };
  const spine = [], page = [];
  for (let j = 0; j < n; j++) (mod(j - parity, 2) === 0 ? spine : page).push(j);
  const Ls = state.radii[spine[0]];
  if (spine.some((j) => Math.abs(state.radii[j] - Ls) > 1e-6)) return { ok: false, reason: 'spine radii differ in length, so their tips never meet' };
  const up = [0, 0, 1];
  const T = scale3(up, Ls);
  // angle at T and the new page-radius length, read from the leaves themselves
  const angT = [], lenQ = [];
  for (const j of page) {
    const leaves = [
      ...state.sectors[mod(j - 1, n)].map((p) => ({ L: state.leaves[p.leaf], vC: p.vC, vT: p.vA })),
      ...state.sectors[j].map((p) => ({ L: state.leaves[p.leaf], vC: p.vC, vT: p.vB })),
    ];
    const a = [], l = [];
    for (const { L, vC, vT } of leaves) {
      const lab = bookLabels(L, vC, vT);
      const vQ = Number(Object.keys(lab).find((v) => lab[v] === 'Q'));
      a.push(angleAt(L[vC], L[vT], L[vQ]));
      l.push(Math.hypot(L[vT][0] - L[vQ][0], L[vT][1] - L[vQ][1]));
    }
    if (a.some((x) => Math.abs(x - a[0]) > 1e-6) || l.some((x) => Math.abs(x - l[0]) > 1e-6)) {
      return { ok: false, reason: 'leaves in one page disagree at T' };
    }
    angT.push(a[0]); lenQ.push(l[0]);
  }
  const sumT = angT.reduce((a, b) => a + b, 0) * 2;
  if (angT.some((a) => Math.abs(a - sigma) > 1e-6)) {
    const deg = (sumT * 180) / Math.PI;
    return {
      ok: false,
      reason: `reopening around T gives angles summing to ${deg.toFixed(1)}° (${deg < 360 ? 'a cone' : 'a saddle'}), not a flat ring`,
      angleSumT: sumT,
    };
  }
  const lengths2 = Array.from({ length: n }, (_, j) => (spine.includes(j) ? Ls : lenQ[page.indexOf(j)]));
  return { ok: true, n, parity, sigma, spine, page, Ls, T, lengths2 };
}

/** Phase-1 radius endpoints. */
export const closeRadii = (state, g, t) => mechanism(state.n, g.parity, t, [0, 0, 0], [0, 0, 1], state.radii);
/** Phase-2 radius endpoints (t=1 is the book, t=0 is the new flat ring at height Ls). */
export const reopenRadii = (state, g, t) => mechanism(state.n, g.parity, t, g.T, [0, 0, -1], g.lengths2);

/**
 * Enumerate every legal pinch flex of `state` with this spine parity.
 * Returns { ok, reason?, options: [{ parity, splits, next, pages, g }] }.
 */
export function pinchOptions(state, parity) {
  const g = pinchGeometry(state, parity);
  if (!g.ok) return { ok: false, reason: g.reason, options: [] };
  const n = state.n;
  const O = [0, 0, 0];
  const Rb = closeRadii(state, g, 1);
  const Rnear = closeRadii(state, g, 0.98);

  // Build pages: page radius j joins sectors j-1 and j.
  const pages = g.page.map((j) => {
    const sL = mod(j - 1, n), sR = j;
    const N = triNormal3(...sectorTri(O, Rb, sL));
    const triL = sectorTri(O, Rnear, sL), triR = sectorTri(O, Rnear, sR);
    const side = dot3(sub3(centroid3(...triR), triL[0]), triNormal3(...triL));
    const L = state.sectors[sL], R = state.sectors[sR];
    const rTopDown = [...R].reverse();
    const list = side > 0 ? [...L, ...rTopDown] : [...rTopDown, ...L];
    // label leaf vertices with the physical point they occupy in the book
    const label = new Map();
    const sectorOf = new Map();
    for (const p of L) { label.set(p.leaf, bookLabels(state.leaves[p.leaf], p.vC, p.vA)); sectorOf.set(p.leaf, 'L'); }
    for (const p of R) { label.set(p.leaf, bookLabels(state.leaves[p.leaf], p.vC, p.vB)); sectorOf.set(p.leaf, 'R'); }
    // the +N side of the list is R's side when the two sectors close top-to-top
    const plusFaces = side > 0 ? 'next' : 'prev';
    return { j, sL, sR, N, list, label, sectorOf, plusFaces, P: Rb[j] };
  });
  const m = pages.length;
  const pageOf = new Map();
  pages.forEach((pg, k) => pg.list.forEach((p, idx) => pageOf.set(p.leaf, { k, idx })));
  const edgeLabel = (leaf, vs) => vs.map((v) => pages[pageOf.get(leaf).k].label.get(leaf)[v]).sort().join('|');

  // constraints: internal (same page) and spine (between pages)
  const internal = pages.map(() => []);
  const spineCons = [];
  for (const h of state.hinges) {
    const a = pageOf.get(h.l1), b = pageOf.get(h.l2);
    const ea = edgeLabel(h.l1, h.v1), eb = edgeLabel(h.l2, h.v2);
    if (ea !== eb) return { ok: false, reason: `internal error: hinge ${h.l1}-${h.l2} labels ${ea} vs ${eb}`, options: [] };
    if (a.k === b.k) internal[a.k].push({ lo: Math.min(a.idx, b.idx), hi: Math.max(a.idx, b.idx), edge: ea });
    else {
      if (ea !== 'O|T') return { ok: false, reason: `hinge between pages not on the spine (${ea})`, options: [] };
      spineCons.push({ a, b, la: h.l1, lb: h.l2 });
    }
  }
  // candidate splits per page: s in 1..len-1, halves list[0:s] (minus side) and list[s:] (plus side)
  const cand = pages.map((pg, k) => {
    const out = [];
    for (let s = 1; s < pg.list.length; s++) {
      const ok = internal[k].every((c) => !(c.lo < s && c.hi >= s) || c.edge === 'Q|T');
      if (ok) out.push(s);
    }
    return out;
  });
  // spine constraint: a leaf hinged across spine radius j-1 (it sits in sector j-1) must end up
  // in the half that faces the previous page, and one hinged across radius j+1 in the other
  const halfFor = (k, leaf) => {
    const pg = pages[k];
    const toward = pg.sectorOf.get(leaf) === 'L' ? 'prev' : 'next';
    return pg.plusFaces === toward ? 'plus' : 'minus';
  };
  const inHalf = (idx, s, half) => (half === 'plus' ? idx >= s : idx < s);
  const consFor = spineCons.map(({ a, b, la, lb }) => ({ a, b, ha: halfFor(a.k, la), hb: halfFor(b.k, lb) }));

  const results = [];
  const choice = new Array(m);
  const rec = (k) => {
    if (k === m) {
      if (consFor.every((c) => inHalf(c.a.idx, choice[c.a.k], c.ha) && inHalf(c.b.idx, choice[c.b.k], c.hb))) results.push([...choice]);
      return;
    }
    for (const s of cand[k]) {
      choice[k] = s;
      // prune with constraints whose pages are all decided
      const okSoFar = consFor.every((c) => c.a.k > k || c.b.k > k || (inHalf(c.a.idx, choice[c.a.k], c.ha) && inHalf(c.b.idx, choice[c.b.k], c.hb)));
      if (okSoFar) rec(k + 1);
    }
  };
  rec(0);
  if (!results.length) {
    const why = cand.some((c) => !c.length) ? 'a page cannot be split without tearing a hinge' : 'no split keeps the spine hinges attached';
    return { ok: false, reason: why, options: [] };
  }

  const R2b = reopenRadii(state, g, 1);
  const rejected = [];
  const options = results.map((splits) => {
    const sectors = Array.from({ length: n }, () => null);
    pages.forEach((pg, k) => {
      const s = splits[k];
      const minus = pg.list.slice(0, s), plus = pg.list.slice(s);
      const prevHalf = pg.plusFaces === 'prev' ? plus : minus;
      const nextHalf = pg.plusFaces === 'prev' ? minus : plus;
      // new sector j-1: (T, O-copy, Q);  new sector j: (T, Q, O-copy)
      for (const [sec, half, roles] of [[pg.sL, prevHalf, ['T', 'O', 'Q']], [pg.sR, nextHalf, ['T', 'Q', 'O']]]) {
        const up = triNormal3(...sectorTri(g.T, R2b, sec));
        const ascending = dot3(up, pg.N) > 0;
        const ordered = ascending ? half : [...half].reverse();
        sectors[sec] = ordered.map((p) => {
          const lab = pg.label.get(p.leaf);
          const find = (L) => Number(Object.keys(lab).find((v) => lab[v] === L));
          return { leaf: p.leaf, vC: find(roles[0]), vA: find(roles[1]), vB: find(roles[2]) };
        });
      }
    });
    const next = makeFlatState(state.leaves, state.hinges, sectors);
    if (next.errors.length) { rejected.push({ splits, errors: next.errors }); return null; }
    // 'symmetric' = every page opens at the same depth (the classical pinch); others open
    // different pages at different depths, which only exists when a page can split two ways
    return { parity, splits, next, pages, g, symmetric: splits.every((x) => x === splits[0]) };
  }).filter(Boolean);
  if (!options.length) return { ok: false, reason: `every split would push paper through paper (${rejected[0].errors[0]})`, options: [] };
  return { ok: true, options, rejected };
}

/** All pinch flexes from this state (both parities). */
export function allPinches(state) {
  const out = [];
  const reasons = [];
  for (const parity of [0, 1]) {
    const r = pinchOptions(state, parity);
    if (r.ok) out.push(...r.options);
    else reasons.push({ parity, reason: r.reason });
  }
  return { options: out, reasons };
}

/**
 * 3D pose of every leaf during a pinch option at time u ∈ [0, 2]
 * (0 → 1 closes about O, 1 → 2 reopens about T). Returns { tris, offsets } where tris[leaf]
 * is the zero-thickness triangle (indexed by the leaf's own vertices) and offsets[leaf] is a
 * render-only displacement vector that separates stacked layers. The whole object is shifted
 * down during phase 2 so the new flat ring ends at z = 0.
 */
export function pinchPose(state, opt, u, gap = 0.01) {
  const { g, pages, next } = opt;
  const n = state.n;
  const O = [0, 0, 0];
  const tris = [], offsets = [];
  // page-list index of each leaf (shared by both phases so layers line up at the book)
  const pageIdx = new Map();
  pages.forEach((pg) => pg.list.forEach((p, idx) => pageIdx.set(p.leaf, { pg, idx, c: (pg.list.length - 1) / 2 })));
  // sign of each sector's normal against its page normal, taken at the book where it is ±1
  const bookSign = (C, Rb, k, N) => Math.sign(dot3(triNormal3(...sectorTri(C, Rb, k)), N)) || 1;

  if (u <= 1) {
    const t = smoothstep(u);
    const R = closeRadii(state, g, t);
    const Rb = closeRadii(state, g, 1);
    state.sectors.forEach((s, k) => {
      const tri = sectorTri(O, R, k);
      const nrm = triNormal3(...tri);
      s.forEach((p, layer) => {
        tris[p.leaf] = placeLeaf(state.leaves[p.leaf], p.vC, p.vA, p.vB, tri[0], tri[1], tri[2]);
        const flatOff = (layer - (s.length - 1) / 2) * gap;
        const { pg, idx, c } = pageIdx.get(p.leaf);
        const bookOff = (idx - c) * gap * bookSign(O, Rb, k, pg.N);
        offsets[p.leaf] = scale3(nrm, flatOff + (bookOff - flatOff) * t);
      });
    });
  } else {
    const t = smoothstep(2 - u); // 1 at the book, 0 when flat again
    const R = reopenRadii(state, g, t);
    const Rb = reopenRadii(state, g, 1);
    const drop = [0, 0, -g.Ls * (1 - t)];
    next.sectors.forEach((s, k) => {
      const tri = sectorTri(g.T, R, k).map((p) => add3(p, drop));
      const nrm = triNormal3(...tri);
      s.forEach((p, layer) => {
        tris[p.leaf] = placeLeaf(state.leaves[p.leaf], p.vC, p.vA, p.vB, tri[0], tri[1], tri[2]);
        const flatOff = (layer - (s.length - 1) / 2) * gap;
        const { pg, idx, c } = pageIdx.get(p.leaf);
        const bookOff = (idx - c) * gap * bookSign(g.T, Rb, k, pg.N);
        offsets[p.leaf] = scale3(nrm, flatOff + (bookOff - flatOff) * t);
      });
    });
  }
  return { tris, offsets };
}
