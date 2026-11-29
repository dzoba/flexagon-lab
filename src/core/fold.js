// Folding: turn a flat net into a folded object by a sequence of flat folds, then glue.
//
// The simulation is exact and zero-thickness: every leaf keeps a 2D placement (where its
// three vertices are in the table plane) plus its layer in the stack at that spot. A fold
// reflects everything beyond the hinge across the hinge line and stacks it over or under
// whatever it lands on.

import { reflect2, ptKey, dist2, azimuth, sub2, cross2, rotateAbout, sub3, norm3, cross3, smoothstep } from './geom.js';
import { netHinges, netOverlaps } from './strip.js';
import { makeFlatState } from './flatstate.js';

const clone = (pos) => pos.map((leaf) => leaf.map((p) => [...p]));

const footKey = (leaf) => leaf.map((p) => ptKey(p)).sort().join('|');

/**
 * Run the fold plan. Returns { frames, hinges } where frames[k] is the state before step k:
 * { pos, z, lifted } with z[i] = leaf i's layer within its footprint (0 = bottom).
 *
 * Layering is tracked per footprint (each region of the table), so folding the moving part
 * "over" puts it on top of whatever it lands on, not on top of the whole object.
 * A step may carry `tuck: k`: leaves 0..k (the free start of the strip) are lifted like a
 * flap and the moving part slides under them, which is how a strip's end is tucked
 * under its beginning before gluing.
 */
export function simulateFolds(design) {
  const net = design.net;
  const hinges = netHinges(net);
  const pos = clone(net);
  const stacks = new Map();
  net.forEach((leaf, i) => stacks.set(footKey(leaf), [i]));
  const zOf = () => {
    const z = [];
    for (const st of stacks.values()) st.forEach((leaf, k) => (z[leaf] = k));
    return z;
  };
  const frames = [{ pos: clone(pos), z: zOf(), lifted: [] }];
  for (const step of design.steps) {
    const h = hinges[step.hinge];
    if (!h) throw new Error(`no hinge ${step.hinge}`);
    const a = pos[h.l1][h.v1[0]], b = pos[h.l1][h.v1[1]];
    const isMoving = (i) => i > step.hinge;
    const lifted = new Set();
    if (step.tuck !== undefined) for (let i = 0; i <= step.tuck; i++) lifted.add(i);
    // pull the moving leaves out of their stacks, keeping each footprint's order
    const groups = [];
    for (const [key, st] of [...stacks.entries()]) {
      const mv = st.filter(isMoving);
      if (!mv.length) continue;
      const rest = st.filter((i) => !isMoving(i));
      if (rest.length) stacks.set(key, rest); else stacks.delete(key);
      groups.push(mv);
    }
    for (let i = step.hinge + 1; i < net.length; i++) pos[i] = pos[i].map((p) => reflect2(p, a, b));
    for (const mv of groups) {
      const key = footKey(pos[mv[0]]);
      const st = stacks.get(key) || [];
      const flipped = [...mv].reverse(); // a half-turn reverses the layer order
      let at;
      if (step.dir === 'over') {
        at = st.length;
        while (at > 0 && lifted.has(st[at - 1])) at--;
      } else {
        at = 0;
        while (at < st.length && lifted.has(st[at])) at++;
      }
      st.splice(at, 0, ...flipped);
      stacks.set(key, st);
    }
    frames.push({ pos: clone(pos), z: zOf(), lifted: [...lifted] });
  }
  return { frames, hinges };
}

const sameFootprint = (P, Q) => {
  const kp = P.map((p) => ptKey(p)).sort().join('|');
  const kq = Q.map((p) => ptKey(p)).sort().join('|');
  return kp === kq;
};

/**
 * Fold the design and read the result back as a flat ring state.
 * Returns { state, frames, hinges, errors }. `state` is null when the result is not a
 * flexagon (no common centre, sectors that don't tile, a tab that can't be glued, ...).
 */
export function foldDesign(design) {
  const overlaps = netOverlaps(design.net);
  if (overlaps.length) {
    return { state: null, frames: [], hinges: netHinges(design.net), errors: [`the net overlaps itself (leaves ${overlaps[0].join(' and ')})`] };
  }
  const { frames, hinges } = simulateFolds(design);
  const last = frames[frames.length - 1];
  const errors = [];
  const N = design.net.length;
  const real = design.tab ? N - 1 : N;
  const ringHinges = hinges.filter((h) => h.l2 < real);

  if (design.tab) {
    const tab = N - 1;
    if (!sameFootprint(last.pos[tab], last.pos[0])) {
      errors.push('glue tab does not land on leaf 0');
    } else {
      const lo = Math.min(last.z[tab], last.z[0]), hi = Math.max(last.z[tab], last.z[0]);
      for (let i = 1; i < real; i++) {
        if (sameFootprint(last.pos[i], last.pos[0]) && last.z[i] > lo && last.z[i] < hi) {
          errors.push(`leaf ${i} is sandwiched between the glue tab and leaf 0`);
          break;
        }
      }
      // the hinge (last real leaf ↔ tab) becomes (last real leaf ↔ leaf 0)
      const th = hinges[hinges.length - 1];
      const v2 = th.v2.map((tv) => {
        const p = last.pos[tab][tv];
        const k = last.pos[0].findIndex((q) => dist2(p, q) < 1e-6);
        return k;
      });
      if (v2.includes(-1)) errors.push('tab hinge does not meet leaf 0');
      else ringHinges.push({ l1: th.l1, v1: th.v1, l2: 0, v2 });
    }
  }
  if (errors.length) return { state: null, frames, hinges, errors };

  const leaves = design.net.slice(0, real);
  const res = readFlat(leaves, last.pos.slice(0, real), last.z.slice(0, real), ringHinges);
  return { ...res, frames, hinges };
}

/** Read folded 2D placements back into a ring of sectors around a common centre. */
export function readFlat(leaves, pos, z, hinges) {
  const errors = [];
  const count = new Map();
  for (const leaf of pos) for (const p of new Set(leaf.map((q) => ptKey(q)))) count.set(p, (count.get(p) || 0) + 1);
  const centreKey = [...count.entries()].find(([, c]) => c === pos.length)?.[0];
  if (!centreKey) return { state: null, errors: ['no vertex is shared by every leaf, so there is no flexagon centre'] };
  const c = pos[0].find((p) => ptKey(p) === centreKey);

  const placed = pos.map((leaf, i) => {
    const vC = leaf.findIndex((p) => ptKey(p) === centreKey);
    let [vA, vB] = [(vC + leaf.length - 1) % leaf.length, (vC + 1) % leaf.length]; // the two radius edges
    if (cross2(sub2(leaf[vA], c), sub2(leaf[vB], c)) < 0) [vA, vB] = [vB, vA];
    return { leaf: i, vC, vA, vB, azA: azimuth(sub2(leaf[vA], c)), azB: azimuth(sub2(leaf[vB], c)) };
  });
  const angKey = (a) => Math.round(((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * 1e5) % Math.round(2 * Math.PI * 1e5);
  const radii = [...new Set(placed.flatMap((p) => [angKey(p.azA), angKey(p.azB)]))].sort((a, b) => a - b);
  const n = radii.length;
  const sectors = Array.from({ length: n }, () => []);
  for (const p of placed) {
    const k = radii.indexOf(angKey(p.azA));
    if (radii[(k + 1) % n] !== angKey(p.azB)) {
      errors.push(`leaf ${p.leaf} spans more than one sector`);
      continue;
    }
    sectors[k].push(p);
  }
  if (sectors.some((s) => s.length === 0)) errors.push('a sector around the centre is empty');
  if (errors.length) return { state: null, errors };
  for (const s of sectors) s.sort((a, b) => z[a.leaf] - z[b.leaf]);
  const state = makeFlatState(
    leaves,
    hinges,
    sectors.map((s) => s.map(({ leaf, vC, vA, vB }) => ({ leaf, vC, vA, vB }))),
  );
  const frame = { centre: c, angle0: radii[0] / 1e5 };
  if (state.errors.length) return { state: null, rejectedState: state, frame, errors: state.errors };
  return { state, frame, errors: [] };
}

/**
 * 3D vertex positions of every leaf partway through fold step k (t in [0,1]).
 * Layer heights are drawn `gap` apart. Returns an array of [p0,p1,p2] 3D triangles.
 */
export function foldPose(design, folded, k, t, gap = 0.01) {
  const { frames, hinges } = folded;
  const before = frames[k];
  if (k >= design.steps.length) {
    return before.pos.map((leaf, i) => leaf.map((p) => [p[0], p[1], before.z[i] * gap]));
  }
  const after = frames[k + 1];
  const step = design.steps[k];
  const h = hinges[step.hinge];
  const a2 = before.pos[h.l1][h.v1[0]], b2 = before.pos[h.l1][h.v1[1]];
  // swing about the outside of the local stack so the moving part clears every layer
  // around the hinge (the zero-thickness geometry is unaffected when gap = 0)
  const fk1 = footKey(before.pos[h.l1]), fk2 = footKey(before.pos[h.l2]);
  const local = before.pos.map((P, i) => i).filter((i) => {
    const fk = footKey(before.pos[i]);
    return fk === fk1 || fk === fk2;
  }).map((i) => before.z[i]);
  const axisZ = (step.dir === 'over' ? Math.max(...local) + 0.5 : Math.min(...local) - 0.5) * gap;
  const A = [a2[0], a2[1], axisZ];
  const u = norm3(sub3([b2[0], b2[1], axisZ], A));
  // choose rotation sense so the moving side rises first for 'over' and dips for 'under'
  const probe = before.pos[h.l2].find((_, vi) => !h.v2.includes(vi));
  const w = sub3([probe[0], probe[1], axisZ], A);
  const rise = cross3(u, w)[2];
  const want = step.dir === 'over' ? 1 : -1;
  const sense = Math.sign(rise) === want ? 1 : -1;
  const s = smoothstep(t);
  // timeline: swing (0–0.75), settle layers (0.75–0.88), lower a tucked flap back (0.88–1)
  const c01 = (x) => Math.max(0, Math.min(1, x));
  const ang = sense * Math.PI * smoothstep(c01(s / 0.75));
  const settle = smoothstep(c01((s - 0.75) / 0.13));
  const flap = c01(s / 0.2) * (1 - smoothstep(c01((s - 0.88) / 0.12)));
  const lifted = new Set(after.lifted || []);
  // a tucked flap (the free start of the strip) swings open on its own hinge, out of the
  // moving part's way, and closes again once the moving part has landed
  let flapAxis = null;
  if (lifted.size) {
    const fh = hinges[Math.max(...lifted)];
    const p0 = before.pos[fh.l1][fh.v1[0]], p1 = before.pos[fh.l1][fh.v1[1]];
    const fk = [footKey(before.pos[fh.l1]), footKey(before.pos[fh.l2])];
    const fl = before.pos.map((_, i) => i).filter((i) => fk.includes(footKey(before.pos[i]))).map((i) => before.z[i]);
    const fz = (step.dir === 'over' ? Math.max(...fl) + 0.5 : Math.min(...fl) - 0.5) * gap;
    const FA = [p0[0], p0[1], fz];
    const fu = norm3(sub3([p1[0], p1[1], fz], FA));
    const fprobe = before.pos[fh.l1].find((_, vi) => !fh.v1.includes(vi));
    const frise = cross3(fu, sub3([fprobe[0], fprobe[1], fz], FA))[2];
    const fwant = step.dir === 'over' ? 1 : -1;
    flapAxis = { FA, fu, ang: (Math.sign(frise) === fwant ? 1 : -1) * 0.75 * Math.PI * smoothstep(flap) };
  }
  return before.pos.map((leaf, i) => {
    if (i <= step.hinge) {
      // fixed leaves keep their place but may shift a layer when paper slides under them
      const z = (before.z[i] + (after.z[i] - before.z[i]) * settle) * gap;
      if (lifted.has(i) && flapAxis) return leaf.map((p) => rotateAbout([p[0], p[1], z], flapAxis.FA, flapAxis.fu, flapAxis.ang));
      return leaf.map((p) => [p[0], p[1], z]);
    }
    const zEnd = after.z[i] * gap;
    const zRot = 2 * axisZ - before.z[i] * gap; // where pure rotation would leave it
    return leaf.map((p) => {
      const q = rotateAbout([p[0], p[1], before.z[i] * gap], A, u, ang);
      q[2] += (zEnd - zRot) * settle; // close the layer gap only once the swing is nearly flat
      return q;
    });
  });
}
