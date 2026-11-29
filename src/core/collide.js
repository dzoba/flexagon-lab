// Independent physical check: do any two leaves pass through each other during a motion?
// Uses the rendered poses (zero-thickness geometry + layer offsets), shrinks every triangle a
// little so leaves that merely share a hinge or touch at an edge don't count, and runs a
// triangle-triangle intersection test on every pair.

import { sub3, cross3, dot3, add3, scale3 } from './geom.js';

function shrink(t, f) {
  const c = scale3(t.reduce((a, p) => add3(a, p), [0, 0, 0]), 1 / t.length);
  return t.map((p) => add3(c, scale3(sub3(p, c), f)));
}

// segment (p,q) vs triangle (a,b,c): Möller–Trumbore on the segment
function segTri(p, q, a, b, c) {
  const d = sub3(q, p);
  const e1 = sub3(b, a), e2 = sub3(c, a);
  const h = cross3(d, e2);
  const det = dot3(e1, h);
  if (Math.abs(det) < 1e-12) return false;
  const inv = 1 / det;
  const s = sub3(p, a);
  const u = dot3(s, h) * inv;
  if (u < 0 || u > 1) return false;
  const qv = cross3(s, e1);
  const v = dot3(d, qv) * inv;
  if (v < 0 || u + v > 1) return false;
  const t = dot3(e2, qv) * inv;
  return t > 0 && t < 1;
}

export function trianglesIntersect(A, B) {
  for (let i = 0; i < 3; i++) {
    if (segTri(A[i], A[(i + 1) % 3], B[0], B[1], B[2])) return true;
    if (segTri(B[i], B[(i + 1) % 3], A[0], A[1], A[2])) return true;
  }
  return false;
}

const fan = (P) => P.slice(2).map((_, i) => [P[0], P[i + 1], P[i + 2]]);

/** Pairs of leaves that intersect in this pose. polys[i] = convex polygon (offsets applied). */
export function collisions(polys, shrinkBy = 0.96) {
  const S = polys.map((t) => t && fan(shrink(t, shrinkBy)));
  const out = [];
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    if (S[i] && S[j] && S[i].some((a) => S[j].some((b) => trianglesIntersect(a, b)))) out.push([i, j]);
  }
  return out;
}
