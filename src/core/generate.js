// Generate new flexagon designs: a strip of identical triangles plus a fold plan that wraps it
// into a flat ring around one vertex.
//
// The walk: leaf 0 sits with a chosen vertex at the centre. Each next leaf is attached to one
// of the current leaf's two free edges (that choice is the strip's shape). If the shared edge
// is a radius (it touches the centre) the next leaf may lie flat in the neighbouring sector or
// be folded back onto the current one; if it is an outer edge it must be folded. Either way
// the new leaf keeps a vertex at the centre with the same angle, so every leaf lands in a
// sector. The walk must wind exactly once around the centre and end with a glue tab on leaf 0.
// Layering (fold over / under, and an optional tuck) is then sampled until the folded result
// passes the physical layer check.

import { reflect2, signedArea2, dist2, cross2, sub2 } from './geom.js';
import { foldDesign } from './fold.js';
import { netOverlaps } from './strip.js';

export const SHAPES = {
  equilateral: { label: 'Equilateral 60-60-60', angles: [60, 60, 60] },
  silver: { label: 'Right isosceles 45-45-90', angles: [45, 45, 90] },
  bronze: { label: 'Isosceles 36-36-108', angles: [36, 36, 108] },
  dodeca: { label: 'Isosceles 30-30-120', angles: [30, 30, 120] },
  penta: { label: 'Isosceles 72-54-54 (odd ring)', angles: [72, 54, 54] },
  rightCentre90: { label: 'Right isosceles, right angle in centre (90-45-45)', angles: [90, 45, 45] },
  scalene: { label: 'Scalene 60-70-50', angles: [60, 70, 50] },
  square: { label: 'Square (tetraflexagon)', poly: [[0, 0], [1, 0], [1, 1], [0, 1]], angles: [90, 90, 90, 90] },
  rect: { label: 'Rectangle 1×1.5', poly: [[0, 0], [1.5, 0], [1.5, 1], [0, 1]], angles: [90, 90, 90, 90] },
};

/** CCW triangle with the given angles (degrees) at vertices 0, 1, 2; vertex 0 at the origin. */
export function triangleFromAngles([A, B, C], base = 1) {
  const r = Math.PI / 180;
  // law of sines: side opposite each angle
  const k = base / Math.sin(C * r); // side c (v0-v1) = base
  const b = k * Math.sin(B * r); // side v0-v2
  return [[0, 0], [base, 0], [b * Math.cos(A * r), b * Math.sin(A * r)]];
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lay out a strip from per-hinge choices, described relative to the flexagon's centre so a
 * pattern means the same thing in every sector. choice = { edge, fold } where edge is
 * 'ccw' (the radius on the counter-clockwise side of the current leaf), 'cw' (the other
 * radius) or 'outer' (the edge away from the centre), and fold says whether that hinge is
 * folded flat. Returns { net, fold, winding } or null when the choices are impossible.
 */
export function walkStrip(tri0, ci0, choices) {
  const C = tri0[ci0];
  const K = tri0.length;
  let net = tri0, fld = tri0, inEdge = -1, w = 0;
  const nets = [tri0], flds = [tri0];
  // edge e joins vertices e and e+1; mirror a polygon across edge e and relabel it CCW
  const mirror = (P, e) => {
    const a = P[e], b = P[(e + 1) % K];
    return P.map((p) => reflect2(p, a, b)).reverse(); // reflection flips orientation; reverse restores CCW
  };
  // after reverse(), old vertex i sits at index K-1-i, so old edge e (e,e+1) is new edge K-2-e
  const mirroredEdge = (e) => (2 * K - 2 - e) % K;
  for (const ch of choices) {
    const ci = fld.findIndex((p) => dist2(p, C) < 1e-6);
    if (ci < 0) return null;
    const prev = (ci + K - 1) % K, next = (ci + 1) % K;
    // which of the two radius edges (ci-1,ci) / (ci,ci+1) is counter-clockwise of the leaf?
    const ccwIsNext = cross2(sub2(fld[prev], C), sub2(fld[next], C)) > 0;
    const eNext = ci, ePrev = prev; // edge index e = (e, e+1)
    let e;
    if (ch.edge === 'ccw') e = ccwIsNext ? eNext : ePrev;
    else if (ch.edge === 'cw') e = ccwIsNext ? ePrev : eNext;
    else {
      const outer = [];
      for (let i = 0; i < K; i++) if (i !== eNext && i !== ePrev) outer.push(i);
      e = outer[(ch.outer || 0) % outer.length];
    }
    if (e === inEdge) return null; // that edge is already used by the incoming hinge
    if (ch.edge === 'outer' && !ch.fold) return null; // would leave the ring
    const netL = mirror(net, e);
    let fldL = mirror(fld, e);
    if (ch.fold) {
      const a = fld[e], b = fld[(e + 1) % K];
      fldL = fldL.map((p) => reflect2(p, a, b));
    } else w += ch.edge === 'ccw' ? 1 : -1;
    inEdge = mirroredEdge(e);
    net = netL; fld = fldL;
    nets.push(net); flds.push(fld);
  }
  return { net: nets, fold: flds, winding: w };
}

/**
 * Generate a flexagon design with rotational symmetry: one period of choices that advances
 * two sectors is repeated n/2 times around the ring (trihexa- and hexahexaflexagons are both
 * built this way, which is what lets every page pinch the same way). Options:
 *   shape  : key of SHAPES (or { angles, label })
 *   leaves : leaves per period (default 3); total leaves = leaves × n/2
 *   seed   : RNG seed
 * Returns { design, folded } or { error }.
 */
export function generateDesign({ shape = 'equilateral', leaves = 3, centre, seed = 1, tries = 3000, layerTries = 300 } = {}) {
  const rnd = mulberry32(seed * 7919 + leaves);
  const spec = typeof shape === 'string' ? SHAPES[shape] : shape;
  const tri0 = spec.poly ? spec.poly.map((p) => [...p]) : triangleFromAngles(spec.angles);
  const ci0 = centre ?? spec.angles.findIndex((a) => Math.abs(360 / a - Math.round(360 / a)) < 1e-9);
  if (ci0 < 0) return { error: 'no vertex angle divides 360°' };
  const n = Math.round(360 / spec.angles[ci0]);
  const reps = n % 2 === 0 ? n / 2 : n; // odd rings: one sector per period
  const advance = n / reps;
  const P = leaves;
  for (let t = 0; t < tries; t++) {
    const EDGES = ['ccw', 'ccw', 'cw', 'outer'];
    const period = Array.from({ length: P }, () => {
      const edge = EDGES[Math.floor(rnd() * EDGES.length)];
      return { edge, outer: Math.floor(rnd() * 2), fold: edge === 'outer' || rnd() < 0.3 };
    });
    const choices = [];
    for (let r = 0; r < reps; r++) choices.push(...period.map((c) => ({ ...c })));
    // the final hinge leads to the glue tab
    const walk = walkStrip(tri0, ci0, choices);
    if (!walk || Math.abs(walk.winding) !== n) continue;
    const last = walk.fold[walk.fold.length - 1];
    const same = last.every((p) => walk.fold[0].some((q) => dist2(p, q) < 1e-6));
    if (!same) continue;
    if (netOverlaps(walk.net).length) continue; // the strip would overlap itself on the sheet
    // per-period sense of each fold, repeated; plus an optional tuck in the last period
    const foldIdx = choices.map((c, h) => (c.fold ? h : -1)).filter((h) => h >= 0);
    for (let l = 0; l < layerTries; l++) {
      const senses = period.map(() => (rnd() < 0.5 ? 'over' : 'under'));
      const steps = foldIdx.map((h) => ({ hinge: h, dir: senses[h % P] }));
      if (l > 0 && steps.length) {
        const late = steps.filter((s) => s.hinge >= choices.length - 2 * P);
        const s = late[Math.floor(rnd() * late.length)] || steps[steps.length - 1];
        s.tuck = Math.floor(rnd() * Math.min(s.hinge, 2 * P + 1));
      }
      const design = {
        name: `${spec.label}, ${P} per pattern, seed ${seed}`,
        blurb: `Generated: ${n}-sector ring, ${P * reps} leaves, a ${P}-leaf pattern repeated ${reps}×.`,
        net: walk.net,
        steps,
        tab: true,
        generated: { shape, leaves: P, seed, n, advance, centre: ci0, period: period.map((c) => ({ ...c })) },
      };
      const r = foldDesign(design);
      if (r.state) return { design, folded: r };
    }
  }
  return { error: `no closed, physically valid ${P}-leaf pattern found for this shape` };
}
