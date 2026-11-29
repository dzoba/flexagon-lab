// Paper: a strip of polygon "leaves" joined by hinges, described by its flat net.
//
// A design is { name, net, steps, tab }:
//   net   : array of leaves, each leaf a CCW array of 2D vertices in the flat sheet.
//           Leaf i is hinged to leaf i+1 along the edge they share in the net.
//   steps : ordered fold plan, [{ hinge, dir }] where hinge h joins leaf h and h+1 and
//           dir is 'over' (the part beyond the hinge swings over the top of everything)
//           or 'under' (it swings underneath everything).
//   tab   : when true, the last leaf is a glue tab that must land face-to-face on leaf 0.
//           Gluing removes the tab and adds a hinge from the second-to-last leaf to leaf 0.

import { dist2, ptKey, add2, sub2, scale2, perp2, len2, signedArea2, reflect2 } from './geom.js';

/** Find the shared edge between two net triangles: returns { a:[i,j], b:[k,l] } with a[x]≡b[x]. */
export function sharedEdge(A, B, tol = 1e-6) {
  const pairs = [];
  for (let i = 0; i < A.length; i++)
    for (let k = 0; k < B.length; k++)
      if (dist2(A[i], B[k]) < tol) pairs.push([i, k]);
  if (pairs.length !== 2) return null;
  return { a: [pairs[0][0], pairs[1][0]], b: [pairs[0][1], pairs[1][1]] };
}

/** Hinges between consecutive leaves of a net. */
export function netHinges(net) {
  const hinges = [];
  for (let i = 0; i + 1 < net.length; i++) {
    const e = sharedEdge(net[i], net[i + 1]);
    if (!e) throw new Error(`net leaves ${i} and ${i + 1} do not share an edge`);
    hinges.push({ l1: i, v1: e.a, l2: i + 1, v2: e.b });
  }
  return hinges;
}

/** Straight strip of `count` equilateral triangles, side 1, alternating up/down. */
export function straightTriangleStrip(count) {
  const h = Math.sqrt(3) / 2;
  const b = (k) => [k, 0];
  const a = (k) => [k + 0.5, h];
  const net = [];
  for (let i = 0; i < count; i++) {
    const k = Math.floor(i / 2);
    if (i % 2 === 0) net.push([b(k), b(k + 1), a(k)]); // up, CCW
    else net.push([b(k + 1), a(k + 1), a(k)]); // down, CCW
  }
  return net;
}

/**
 * Grow a strip of identical triangles by choosing, at each step, which free edge the next
 * leaf attaches to. `shape` is a CCW triangle; `edges[i]` is the vertex index of leaf i
 * *opposite* the edge leaf i+1 attaches on (0, 1 or 2). Each new leaf is the mirror of the
 * previous one across the shared edge (so vertex roles are preserved), relabelled CCW.
 */
export function stripFromEdges(shape, edges) {
  const net = [shape.map((p) => [...p])];
  // role[i][k] = which original shape vertex sits at net vertex k of leaf i
  const roles = [[0, 1, 2]];
  for (let i = 0; i < edges.length; i++) {
    const cur = net[i];
    const o = edges[i];
    const a = (o + 1) % 3, b = (o + 2) % 3;
    const mirrored = [reflect2(cur[o], cur[a], cur[b]), cur[a], cur[b]];
    const mRoles = [roles[i][o], roles[i][a], roles[i][b]];
    // mirrored is CW (reflection flips orientation); make it CCW
    const leaf = [mirrored[0], mirrored[2], mirrored[1]];
    const r = [mRoles[0], mRoles[2], mRoles[1]];
    if (signedArea2(...leaf) < 0) throw new Error('orientation bug');
    net.push(leaf);
    roles.push(r);
  }
  return { net, roles };
}

/** Bounding box of a net, for display. */
export function netBounds(net) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const leaf of net) for (const p of leaf) {
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
  }
  return { minX, minY, maxX, maxY };
}

/** True if two triangles' interiors overlap (separating-axis test, touching edges allowed). */
export function trianglesOverlap2(A, B, eps = 1e-7) {
  for (const T of [A, B]) {
    for (let i = 0; i < 3; i++) {
      const p = T[i], q = T[(i + 1) % 3];
      const nx = -(q[1] - p[1]), ny = q[0] - p[0];
      const proj = (P) => P.map((v) => v[0] * nx + v[1] * ny);
      const a = proj(A), b = proj(B);
      if (Math.max(...a) <= Math.min(...b) + eps || Math.max(...b) <= Math.min(...a) + eps) return false;
    }
  }
  return true;
}

/** Index pairs of net leaves that overlap on the flat sheet (a net must not). */
export function netOverlaps(net) {
  const out = [];
  for (let i = 0; i < net.length; i++) for (let j = i + 1; j < net.length; j++) if (trianglesOverlap2(net[i], net[j])) out.push([i, j]);
  return out;
}
