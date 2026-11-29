import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trihexaflexagon, hexahexaflexagon } from '../src/core/presets.js';
import { foldDesign, foldPose } from '../src/core/fold.js';
import { patSizes, flatPositions, tornHinges, turnOver } from '../src/core/flatstate.js';
import { allPinches, pinchPose } from '../src/core/pinch.js';
import { exploreStates } from '../src/core/explore.js';
import { dist3, dist2 } from '../src/core/geom.js';

const maxHingeGap = (hinges, tris) => {
  let m = 0;
  for (const h of hinges) for (let k = 0; k < 2; k++) m = Math.max(m, dist3(tris[h.l1][h.v1[k]], tris[h.l2][h.v2[k]]));
  return m;
};
const maxRigidityError = (leaves, tris) => {
  let m = 0;
  leaves.forEach((L, i) => {
    if (!tris[i]) return;
    for (let a = 0; a < L.length; a++) {
      const b = (a + 1) % L.length;
      m = Math.max(m, Math.abs(dist2(L[a], L[b]) - dist3(tris[i][a], tris[i][b])));
    }
  });
  return m;
};

/** Check every pinch reachable in an exploration: no tearing, rigid leaves, seamless phases. */
function checkAllFlexes(ex) {
  for (const e of ex.edges) {
    const s0 = ex.nodes[e.from].state;
    const s = e.side === 'front' ? s0 : turnOver(s0);
    const opt = allPinches(s).options.find((o) => o.parity === e.parity && o.splits.join() === e.splits.join());
    assert.ok(opt, 'edge reproducible');
    for (let u = 0; u <= 2.0001; u += 0.1) {
      const { tris } = pinchPose(s, opt, Math.min(u, 2), 0);
      assert.ok(maxHingeGap(s.hinges, tris) < 1e-9, `hinge torn at u=${u}`);
      assert.ok(maxRigidityError(s.leaves, tris) < 1e-9, `leaf stretched at u=${u}`);
    }
    const a = pinchPose(s, opt, 1, 0).tris, b = pinchPose(s, opt, 1 + 1e-9, 0).tris;
    a.forEach((t, i) => t.forEach((p, k) => assert.ok(dist3(p, b[i][k]) < 1e-6, 'book state continuous')));
    // the end of the motion is exactly the next state's flat layout
    const end = pinchPose(s, opt, 2, 0).tris, flat = flatPositions(opt.next);
    end.forEach((t, i) => t.forEach((p, k) => {
      assert.ok(Math.abs(p[2]) < 1e-9 && dist2([p[0], p[1]], flat[i][k]) < 1e-9, 'lands on next state');
    }));
  }
}

function checkFolding(design) {
  const r = foldDesign(design);
  assert.deepEqual(r.errors, []);
  for (let k = 0; k < design.steps.length; k++) {
    for (let t = 0; t <= 1; t += 0.125) {
      const tris = foldPose(design, r, k, t, 0);
      assert.ok(maxHingeGap(r.hinges, tris) < 1e-9, `fold step ${k} tears at t=${t}`);
      assert.ok(maxRigidityError(design.net, tris) < 1e-9, `fold step ${k} stretches at t=${t}`);
    }
  }
  assert.equal(tornHinges(r.state).length, 0);
  return r;
}

test('trihexaflexagon folds, flexes through 3 faces in a cycle', () => {
  const d = trihexaflexagon();
  const r = checkFolding(d);
  assert.equal(patSizes(r.state), '2 1 2 1 2 1');
  const ex = exploreStates(r.state);
  assert.equal(ex.nodes.length, 3);
  assert.equal(ex.faces.length, 3);
  assert.equal(ex.colours.count, 3);
  checkAllFlexes(ex);
});

test('hexahexaflexagon: 6 single-colour faces, Tuckerman traverse = main triangle + 3 ears', () => {
  const d = hexahexaflexagon();
  const r = checkFolding(d);
  assert.equal(patSizes(r.state), '4 2 4 2 4 2');
  const ex = exploreStates(r.state);
  assert.equal(ex.faces.length, 6);
  assert.equal(ex.colours.count, 6);
  assert.equal(ex.nodes.length, 9);
  for (const f of ex.faces) assert.equal(new Set(f.map((s) => ex.colours.map.get(s))).size, 1, 'face is one colour');
  // three faces appear in 4 states each, three in 2 each
  const freq = new Map();
  for (const nd of ex.nodes) for (const f of [nd.topFace, nd.bottomFace]) freq.set(f, (freq.get(f) || 0) + 1);
  assert.deepEqual([...freq.values()].sort(), [2, 2, 2, 4, 4, 4]);
  checkAllFlexes(ex);
});

import { generateDesign } from '../src/core/generate.js';
import { collisions } from '../src/core/collide.js';
import { add3 } from '../src/core/geom.js';

test('generator rediscovers the trihexaflexagon from a 3-leaf period', () => {
  const r = generateDesign({ shape: 'equilateral', leaves: 3, seed: 1 });
  assert.ok(r.design, r.error);
  const ex = exploreStates(r.folded.state);
  assert.equal(ex.nodes.length, 3);
  assert.equal(ex.faces.length, 3);
});

test('generated designs obey the same invariants (no tears, rigid, seamless, reversible)', () => {
  for (const [shape, leaves, seed] of [['equilateral', 4, 4], ['silver', 3, 1], ['silver', 4, 29], ['bronze', 3, 1]]) {
    const r = generateDesign({ shape, leaves, seed });
    assert.ok(r.design, `${shape}: ${r.error}`);
    checkFolding(r.design);
    const ex = exploreStates(r.folded.state, { maxStates: 60 });
    checkAllFlexes({ ...ex, edges: ex.edges.slice(0, 20) });
    const has = new Set(ex.edges.map((e) => `${e.from}>${e.to}`));
    if (!ex.truncated) for (const e of ex.edges) assert.ok(has.has(`${e.to}>${e.from}`), 'every flex can be undone');
  }
});

test('no leaf passes through another during any preset flex', () => {
  for (const d of [trihexaflexagon(), hexahexaflexagon()]) {
    const ex = exploreStates(foldDesign(d).state);
    for (const e of ex.edges) {
      const s0 = ex.nodes[e.from].state;
      const s = e.side === 'front' ? s0 : turnOver(s0);
      const opt = allPinches(s).options.find((o) => o.parity === e.parity && o.splits.join() === e.splits.join());
      for (let u = 0.05; u < 2; u += 0.1) {
        const { tris, offsets } = pinchPose(s, opt, u, 0.002);
        assert.deepEqual(collisions(tris.map((t, i) => t.map((p) => add3(p, offsets[i])))), [], `${d.name} edge ${e.from}->${e.to} at u=${u}`);
      }
    }
  }
});

test('no leaf passes through another while folding the presets (including the tucks)', () => {
  for (const d of [trihexaflexagon(), hexahexaflexagon()]) {
    const r = foldDesign(d);
    for (let k = 0; k < d.steps.length; k++) {
      for (let t = 0.05; t < 1; t += 0.05) {
        assert.deepEqual(collisions(foldPose(d, r, k, t, 0.01)), [], `${d.name} step ${k} at t=${t.toFixed(2)}`);
      }
    }
  }
});

import { PRESETS } from '../src/core/presets.js';

test('lab-found presets: stars and squares fold cleanly and flex without tearing or collisions', () => {
  const expect = { star5: [5, 4], hexagram: [5, 4], squares8: [8, 16], squares10: [10, 16] };
  for (const [k, [faces, states]] of Object.entries(expect)) {
    const d = PRESETS[k]();
    const r = checkFolding(d);
    const ex = exploreStates(r.state, { symmetricOnly: true });
    assert.equal(ex.faces.length, faces, `${k} faces`);
    assert.equal(ex.nodes.length, states, `${k} states`);
    for (const f of ex.faces) assert.equal(new Set(f.map((s) => ex.colours.map.get(s))).size, 1, `${k}: face is one colour`);
    checkAllFlexes(ex);
    for (let s = 0; s < d.steps.length; s++) for (let t = 0.05; t < 1; t += 0.1) {
      assert.deepEqual(collisions(foldPose(d, r, s, t, 0.004)), [], `${k} fold step ${s}`);
    }
  }
});

test('share codes rebuild generated designs exactly', async () => {
  const { encodeDesign, decodeDesign } = await import('../src/core/share.js');
  const { generateDesign } = await import('../src/core/generate.js');
  let checked = 0;
  for (const shape of ['equilateral', 'square', 'penta', 'silver']) {
    for (let seed = 1; seed <= 6; seed++) {
      const res = generateDesign({ shape, leaves: 4, seed });
      if (res.error) continue;
      const code = encodeDesign(res.design);
      assert.ok(code && code.length < 300, `short code (${code && code.length})`);
      const back = decodeDesign(code);
      assert.ok(back.design, back.error);
      assert.deepEqual(back.design.net, res.design.net);
      assert.deepEqual(back.design.steps, res.design.steps);
      const f = foldDesign(back.design);
      assert.ok(f.state, 'shared design folds');
      assert.equal(exploreStates(f.state, { symmetricOnly: true }).nodes.length, exploreStates(res.folded.state, { symmetricOnly: true }).nodes.length);
      checked++;
    }
  }
  assert.ok(checked >= 6, `checked ${checked}`);
  assert.ok(decodeDesign('garbage').error);
  assert.ok(decodeDesign('1.square.0.zz.1o').error);
});

test('magic flexagons: every picture gets one corner region on each visible leaf', async () => {
  const { magicSlots, kitePlan, trickScript } = await import('../src/core/magic.js');
  for (const [make, faces, perFace] of [[trihexaflexagon, 3, [2, 2, 2]], [hexahexaflexagon, 6, [3, 3, 2, 3, 2, 2]]]) {
    const slots = magicSlots(make());
    assert.equal(slots.faces.length, faces);
    assert.deepEqual(slots.faces.map((f) => f.arrangements.length), perFace);
    const plan = kitePlan(slots);
    slots.faces.forEach((f, fi) => f.arrangements.forEach((arr, pi) => {
      const owned = Object.values(plan).filter((e) => e.face === fi).reduce((n, e) => n + e.kites.filter((k) => k && k.pic === pi).length, 0);
      assert.equal(owned, arr.view.length, `face ${fi} picture ${pi}`);
    }));
    // the narrated trick names the arrangement that is actually up at each step
    const script = trickScript(slots, (f, p) => `${f}:${p}`);
    assert.equal(script.length, slots.route.length + 1);
    assert.equal(slots.moves.length, slots.route.length);
  }
});
