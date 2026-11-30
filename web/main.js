import '@fontsource/alegreya/600.css';
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PRESETS } from '../src/core/presets.js';
import { foldDesign, foldPose } from '../src/core/fold.js';
import { flatPositions, turnOver, rotateState, stateKey, patSizes, frontUp } from '../src/core/flatstate.js';
import { allPinches, pinchPose } from '../src/core/pinch.js';
import { exploreStates } from '../src/core/explore.js';
import { generateDesign, SHAPES } from '../src/core/generate.js';
import { smoothstep, add3 } from '../src/core/geom.js';
import { netSVG, foldInstructions } from '../src/core/printnet.js';
import { encodeDesign, decodeDesign } from '../src/core/share.js';
import { trickScript } from '../src/core/magic.js';
import { magicPainter, MAGIC_DEFAULTS, drawPicture } from './magic-paint.js';
import { track, watchClicks } from './analytics.js';
import { createDoc, getDoc, randomId } from './cloud.js';

// card-stock colours, chosen to stand out against the green mat (no greens or teals)
const PALETTE = ['#e4572e', '#2b3a67', '#f2a922', '#7fb2d6', '#f28482', '#8e5572', '#f4e285', '#b8a1d9', '#b5562b', '#3d5a99', '#f6c6c1', '#c99a2e', '#5c6b7a', '#f7a072', '#a05c7b', '#d6e5ee'];
const UNSEEN = '#eceee9'; // plain paper: a side that never shows on any face
const TAB = '#c9cdc6';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- three.js scene ----------
const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(window.devicePixelRatio);
view.appendChild(renderer.domElement);
const hud = document.createElement('div');
hud.id = 'hud';
view.appendChild(hud);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#264d41');
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
camera.up.set(0, 0, 1);
camera.position.set(0, -3.2, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight('#ffffff', '#b9b0a0', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 1.4);
sun.position.set(2, -3, 6);
scene.add(sun);
const sun2 = new THREE.DirectionalLight('#ffffff', 0.6);
sun2.position.set(-2, 3, -5);
scene.add(sun2);
// The workbench: a green self-healing cutting mat. One texture tile is a 5 cm square with
// 1 cm lines (a 30 mm triangle edge = 1 scene unit, so 1 cm = 1/3 unit).
function matTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 500;
  const g = c.getContext('2d');
  g.fillStyle = '#2d5a4c';
  g.fillRect(0, 0, 500, 500);
  g.strokeStyle = '#4c7a69';
  g.lineWidth = 2;
  for (let i = 1; i < 5; i++) {
    g.beginPath(); g.moveTo(i * 100, 0); g.lineTo(i * 100, 500); g.stroke();
    g.beginPath(); g.moveTo(0, i * 100); g.lineTo(500, i * 100); g.stroke();
  }
  g.strokeStyle = '#5e8b79';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 500, 500);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const MAT = 60; // units across
const matTex = matTexture();
matTex.repeat.set(MAT / (5 / 3), MAT / (5 / 3));
const table = new THREE.Mesh(new THREE.PlaneGeometry(MAT, MAT), new THREE.MeshBasicMaterial({ map: matTex, depthTest: false, depthWrite: false }));
table.position.z = -0.02;
table.renderOrder = -1; // always drawn behind the paper, so folds that dip below the mat stay visible
scene.add(table);

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- app state ----------
const app = {
  design: null,
  folded: null, // foldDesign result
  frame: null, // maps fold coordinates into the flexagon's frame
  ex: null, // exploration
  state: null, // current flat state (in flex mode)
  mode: 'fold', // 'fold' | 'flat'
  step: 0, // fold mode: number of completed steps
  anim: null, // { dur, t, pose(t), done() }
  speed: 1,
  gap: 0.012,
  tour: false,
  uneven: false, // allow pages to open at different depths (non-classical pinch variants)
};

let leafObjs = [];
function buildMeshes(net) {
  for (const o of leafObjs) { scene.remove(o.front); scene.remove(o.back); scene.remove(o.edge); }
  leafObjs = [];
  for (let i = 0; i < net.length; i++) {
    const K = net[i].length; // polygon leaves are drawn as a triangle fan
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((K - 2) * 9), 3));
    const front = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: UNSEEN, side: THREE.FrontSide, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    const back = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: UNSEEN, side: THREE.BackSide, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(K * 3), 3));
    const edge = new THREE.LineLoop(eg, new THREE.LineBasicMaterial({ color: '#25292c', transparent: true, opacity: 0.5 }));
    scene.add(front, back, edge);
    leafObjs.push({ front, back, edge, geo, eg, K });
  }
}

function colourLeaves() {
  const N = app.design.net.length;
  const real = app.design.tab ? N - 1 : N;
  const map = app.ex?.colours.map;
  for (let i = 0; i < N; i++) {
    const o = leafObjs[i];
    if (i >= real) { o.front.material.color.set(TAB); o.back.material.color.set(TAB); continue; }
    const cf = map?.get(`${i}F`), cb = map?.get(`${i}B`);
    o.front.material.color.set(cf !== undefined && faceSeen(cf) ? PALETTE[cf % PALETTE.length] : UNSEEN);
    o.back.material.color.set(cb !== undefined && faceSeen(cb) ? PALETTE[cb % PALETTE.length] : UNSEEN);
  }
}
/**
 * Painted designs (e.g. the magic trihexaflexagon) carry front/back net images. Each leaf's
 * texture coordinates come from where it sits on the flat net, so the pictures follow the paper
 * through every fold and flex.
 */
function setLeafTextures(design, front, back, bounds) {
  const [x0, y0, x1, y1] = bounds;
  const real = design.tab ? design.net.length - 1 : design.net.length;
  design.net.forEach((P, i) => {
    const o = leafObjs[i];
    const uv = new Float32Array((o.K - 2) * 6);
    for (let f = 0; f < o.K - 2; f++) {
      [0, f + 1, f + 2].forEach((vi, k) => {
        uv[f * 6 + k * 2] = (P[vi][0] - x0) / (x1 - x0);
        uv[f * 6 + k * 2 + 1] = (P[vi][1] - y0) / (y1 - y0);
      });
    }
    o.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (i >= real) return;
    for (const [m, t] of [[o.front.material, front], [o.back.material, back]]) { m.map = t; m.color.set('#ffffff'); m.needsUpdate = true; }
  });
}
// a colour group is "seen" if it is a face colour (singleton groups are sides that never show)
const faceSeen = (c) => app.seenColours?.has(c);

/** Write triangle poses (array indexed by leaf, each [p0,p1,p2]) into the meshes. */
function applyPose(tris, hidden = new Set()) {
  // walk every mesh, not just the posed leaves: a leaf missing from the pose (e.g. the glue
  // tab once the ring is closed) must be hidden, or it lingers where it was last drawn
  leafObjs.forEach((o, i) => {
    const t = tris[i];
    const vis = !!t && !hidden.has(i);
    o.front.visible = o.back.visible = o.edge.visible = vis;
    if (!vis) return;
    const a = o.geo.attributes.position.array, e = o.eg.attributes.position.array;
    for (let k = 0; k < o.K; k++) for (let c = 0; c < 3; c++) e[k * 3 + c] = t[k][c];
    for (let f = 0; f < o.K - 2; f++) {
      const tri = [t[0], t[f + 1], t[f + 2]];
      for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) a[f * 9 + k * 3 + c] = tri[k][c];
    }
    o.geo.attributes.position.needsUpdate = true;
    o.eg.attributes.position.needsUpdate = true;
    o.geo.computeVertexNormals();
    o.geo.computeBoundingSphere();
  });
}

// ---------- poses ----------
const toFrame = (p) => {
  // fold coordinates -> flexagon frame (centre at origin, radius 0 along +x)
  const { centre, angle0 } = app.frame;
  const x = p[0] - centre[0], y = p[1] - centre[1];
  const c = Math.cos(-angle0), s = Math.sin(-angle0);
  return [x * c - y * s, x * s + y * c, p[2]];
};
function foldStepPose(k, t) {
  return foldPose(app.design, app.folded, k, t, app.gap).map((tri) => tri.map(toFrame));
}
function flatPose(state) {
  const pos = flatPositions(state);
  const tris = [];
  state.sectors.forEach((s) => s.forEach((p, layer) => {
    const z = (layer - (s.length - 1) / 2) * app.gap;
    tris[p.leaf] = pos[p.leaf].map((q) => [q[0], q[1], z]);
  }));
  return tris;
}
const lerpPose = (A, B, t) => A.map((tri, i) => tri && B[i] ? tri.map((p, k) => p.map((x, c) => x + (B[i][k][c] - x) * t)) : tri);
const rotX = (tris, a) => tris.map((t) => t && t.map(([x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]));
const rotZ = (tris, a) => tris.map((t) => t && t.map(([x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]));
const tabSet = () => new Set(app.design.tab ? [app.design.net.length - 1] : []);

// ---------- animation ----------
function animate(dur, pose, done) {
  app.anim = { dur, t: 0, pose, done };
}
const busy = () => !!app.anim;

// ---------- loading designs ----------
function loadDesign(design, folded = null) {
  if (app.trickCaption) stopTrick();
  app.anim = null; // drop any running animation so its completion can't write into the new design
  app.design = design;
  app.folded = folded || foldDesign(design);
  app.tour = false;
  buildMeshes(design.net);
  document.getElementById('blurb').textContent = design.blurb || '';
  if (!app.folded.state) {
    app.ex = null;
    app.frame = { centre: [0, 0], angle0: 0 };
    flexNote(`This design does not fold into a flexagon: ${app.folded.errors.join('; ')}`);
  } else {
    app.frame = app.folded.frame;
    app.ex = exploreStates(app.folded.state, { maxStates: 400, symmetricOnly: !app.uneven });
    const faceCols = new Set(app.ex.faces.flatMap((f) => f.map((s) => app.ex.colours.map.get(s))));
    app.seenColours = faceCols;
  }
  colourLeaves();
  $('magicMaker').hidden = !design.magic;
  if (design.magic && app.folded.state) setupMagic(design);
  app.mode = 'fold';
  app.step = 0;
  app.state = null;
  applyPose(foldStepPose(0, 0));
  fitCamera(true);
  refreshUI();
  markSelected();
}

// ---------- fold controls ----------
function stepForward(then) {
  if (busy()) return;
  const d = app.design;
  if (app.mode === 'flat') return;
  if (app.step < d.steps.length) {
    const k = app.step;
    animate(1.1, (t) => applyPose(foldStepPose(k, t)), () => { app.step = k + 1; refreshUI(); then && then(); });
    setStepLabel(k);
  } else if (app.folded.state) {
    setCaption('Glue the tab', 'The grey tab goes face to face onto the first leaf, closing the ring.');
    // glue: settle into the flexagon's flat state
    const from = foldStepPose(d.steps.length, 0);
    const to = flatPose(app.folded.state);
    animate(0.8, (t) => {
      const pose = lerpPose(from, to, smoothstep(t));
      applyPose(pose, t > 0.5 ? tabSet() : new Set());
    }, () => {
      app.mode = 'flat';
      app.state = app.folded.state;
      refreshUI();
      fitCamera();
      then && then();
    });
  }
}
function stepBack() {
  if (busy()) return;
  if (app.mode === 'flat') {
    app.mode = 'fold';
    app.state = null;
    applyPose(foldStepPose(app.step, 0));
    refreshUI();
    fitCamera();
    return;
  }
  if (app.step === 0) return;
  const k = app.step - 1;
  animate(0.8, (t) => applyPose(foldStepPose(k, 1 - t)), () => { app.step = k; refreshUI(); });
  setStepLabel(k);
}
function foldAll() {
  if (app.mode === 'flat') { // from the finished flexagon: lay the strip out again, then fold it up
    app.anim = null;
    app.tour = false;
    app.mode = 'fold';
    app.step = 0;
    app.state = null;
    applyPose(foldStepPose(0, 0));
    refreshUI();
    fitCamera();
  }
  if (busy()) return;
  const go = () => { if (app.mode === 'fold') stepForward(go); };
  go();
}
/** Jump straight to the folded flexagon, skipping the folding animation. */
function skipToFlexagon() {
  if (!app.folded.state) return;
  app.anim = null;
  app.step = app.design.steps.length;
  app.mode = 'flat';
  app.state = app.folded.state;
  applyPose(flatPose(app.state), tabSet());
  refreshUI();
  fitCamera(true);
}
function toNet() {
  if (busy()) return;
  app.mode = 'fold';
  app.step = 0;
  app.state = null;
  app.tour = false;
  applyPose(foldStepPose(0, 0));
  refreshUI();
  fitCamera();
}
function setStepLabel(k) {
  const s = app.design.steps[k];
  if (!s) return;
  const what = s.label ? s.label[0].toUpperCase() + s.label.slice(1) : `Fold ${s.dir === 'over' ? 'over' : 'under'} at hinge ${s.hinge + 1}`;
  const tuck = s.tuck !== undefined ? ` Lift the first ${s.tuck + 1 === 1 ? 'leaf' : `${s.tuck + 1} leaves`} and slide the strip underneath.` : '';
  setCaption(`Fold ${k + 1} of ${app.design.steps.length}`, `${what}.${tuck}`);
}
/** The caption written on the mat, mirrored into the panel for screen readers and small screens. */
function setCaption(main, small = '') {
  $('caption').innerHTML = `${esc(main)}${small ? `<small>${esc(small)}</small>` : ''}`;
  $('stepLabel').textContent = small || main;
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const leafWord = (d, n) => (d.net[0].length === 4 ? (n === 1 ? 'square' : 'squares') : n === 1 ? 'triangle' : 'triangles');
const plainName = (d) => d.name.replace(/\s*\(.*?\)\s*/g, '').trim();

// ---------- flex controls ----------
function flexOptions(state) {
  const keep = (r) => ({ ...r, options: r.options.filter((o) => app.uneven || o.symmetric) });
  const front = keep(allPinches(state));
  const back = keep(allPinches(turnOver(state)));
  return {
    list: [
      ...front.options.map((o) => ({ side: 'front', o })),
      ...back.options.map((o) => ({ side: 'back', o })),
    ],
    reasons: [...front.reasons.map((r) => ({ side: 'front', ...r })), ...back.reasons.map((r) => ({ side: 'back', ...r }))],
  };
}
function doPinch(choice, then) {
  if (busy() || app.mode !== 'flat') return;
  const { side, o } = choice;
  const base = side === 'front' ? app.state : turnOver(app.state);
  animate(2.4, (t) => {
    let { tris, offsets } = pinchPose(base, o, 2 * t, app.gap);
    tris = tris.map((tri, i) => tri.map((p) => add3(p, offsets[i])));
    if (side === 'back') tris = rotX(tris, Math.PI);
    applyPose(tris, tabSet());
  }, () => {
    app.state = side === 'front' ? o.next : turnOver(o.next);
    applyPose(flatPose(app.state), tabSet());
    refreshUI();
    then && then();
  });
}
function doTurnOver(then) {
  if (busy() || app.mode !== 'flat') return;
  const from = flatPose(app.state);
  animate(1.0, (t) => applyPose(rotX(from, Math.PI * smoothstep(t)), tabSet()), () => {
    app.state = turnOver(app.state);
    applyPose(flatPose(app.state), tabSet());
    refreshUI();
    then && then();
  });
}
function doRotate(then) {
  if (busy() || app.mode !== 'flat') return;
  const from = flatPose(app.state);
  const sig = app.state.angles[0];
  animate(0.6, (t) => applyPose(rotZ(from, -sig * smoothstep(t)), tabSet()), () => {
    app.state = rotateState(app.state, 1);
    applyPose(flatPose(app.state), tabSet());
    refreshUI();
    then && then();
  });
}
function tourStep() {
  if (!app.tour || app.mode !== 'flat') { app.tour = false; refreshUI(); return; }
  const { list } = flexOptions(app.state);
  if (!list.length) { app.tour = false; refreshUI(); return; }
  // prefer moves to views we have seen least. A view is a state with one side up: pinching from
  // the front or from behind keeps the same side up, so the tour also turns the flexagon over,
  // or half of every state (and on a magic flexagon half the pictures) would never come up
  app.visits = app.visits || new Map();
  app.views = app.views || new Map();
  const after = (c) => (c.side === 'front' ? c.o.next : turnOver(c.o.next));
  const seen = (S) => app.views.get(stateKey(S, false)) || 0;
  const moves = list.map((c) => ({ c, score: seen(after(c)) }));
  moves.push({ turn: true, score: seen(turnOver(app.state)) + 0.25 }); // a pinch wins a tie
  for (const m of moves) m.score += (Math.random() - 0.5) * 0.5;
  moves.sort((a, b) => a.score - b.score);
  const done = () => {
    app.visits.set(stateKey(app.state), (app.visits.get(stateKey(app.state)) || 0) + 1);
    app.views.set(stateKey(app.state, false), seen(app.state) + 1);
    refreshUI(); // the caption counts visits, which were just updated
    setTimeout(tourStep, 350 / app.speed);
  };
  if (moves[0].turn) doTurnOver(done);
  else doPinch(moves[0].c, done);
}

// ---------- UI ----------
const $ = (id) => document.getElementById(id);
function flexNote(s) { $('flexNote').textContent = s; }

function refreshUI() {
  const d = app.design;
  const inFlat = app.mode === 'flat';
  $('stepBack').disabled = !inFlat && app.step === 0;
  $('stepFwd').disabled = inFlat || (app.step >= d.steps.length && !app.folded.state);
  $('foldAll').disabled = !inFlat && app.step >= d.steps.length;
  $('foldAll').textContent = inFlat ? 'Watch it fold' : 'Fold the strip';
  // fill in the number of the step you are on
  const cur = inFlat ? 3 : 2;
  for (const n of [1, 2, 3, 4]) $(`step${n}`).classList.toggle('current', n === cur);
  $('turnOver').disabled = !inFlat;
  $('rotate').disabled = !inFlat;
  $('tour').disabled = !app.folded.state;
  $('skip').disabled = inFlat || !app.folded.state;
  $('tour').classList.toggle('on', app.tour);
  $('tour').textContent = app.tour ? 'Stop the tour' : 'Tour the faces';
  const leaves = d.net.length - (d.tab ? 1 : 0);
  if (!inFlat && !busy()) {
    if (app.step === 0) setCaption(`A strip of ${leaves} ${leafWord(d, leaves)}`, `${d.steps.length} folds and a glue tab make it a flexagon.`);
    else if (app.step === d.steps.length) setCaption('Folded', app.folded.state ? 'Next, glue the tab to close the ring.' : `This plan does not close into a flexagon: ${app.folded.errors.join('; ')}.`);
  }
  if (app.trickCaption) setCaption(...app.trickCaption);
  else if (inFlat && !busy() && app.ex) {
    const seenCount = app.tour && app.visits ? app.visits.size : 0;
    setCaption(plainName(d), app.tour
      ? `On tour: seen ${seenCount} of ${app.ex.nodes.length} states.`
      : `${app.ex.faces.length} faces. Pinch to find the next one, or take the tour.`);
  }
  const fb = $('flexButtons');
  fb.innerHTML = '';
  if (inFlat) {
    const { list, reasons } = flexOptions(app.state);
    const parities = [...new Set(list.map((c) => c.o.parity))];
    const version = new Map();
    list.slice(0, 12).forEach((c, i) => {
      const b = document.createElement('button');
      b.className = i === 0 ? 'primary' : '';
      const k = `${c.side}${c.o.parity}`;
      version.set(k, (version.get(k) || 0) + 1);
      const v = version.get(k);
      const other = parities.length > 1 && c.o.parity !== parities[0];
      b.textContent = `Pinch${c.side === 'back' ? ' from behind' : ''}${other ? ', other corners' : ''}${v > 1 ? ` (version ${v})` : ''}`;
      b.title = i === 0 ? 'Shortcut: Space' : '';
      b.onclick = () => doPinch(c);
      fb.appendChild(b);
    });
    if (list.length > 12) {
      const p = document.createElement('span');
      p.className = 'note';
      p.textContent = `${list.length - 12} more uneven versions not shown. The tour picks among all of them.`;
      fb.appendChild(p);
    }
    if (!list.length) {
      const p = document.createElement('span');
      p.className = 'note';
      p.textContent = 'No pinch works from here. Turn it over or rotate it.';
      fb.appendChild(p);
    }
    const why = reasons.map((r) => `${r.side === 'back' ? 'from behind' : 'from the front'}${r.parity !== parities[0] ? ', other corners' : ''}: ${r.reason}`);
    $('flexNote').innerHTML = why.length
      ? `<details><summary>Why other pinches don't work here</summary>${why.map((w) => `<p>${esc(w[0].toUpperCase() + w.slice(1))}.</p>`).join('')}<p>Leaves stacked per sector: ${patSizes(app.state)}.</p></details>`
      : `Leaves stacked per sector: ${patSizes(app.state)}.`;
  } else if (app.folded.state) {
    flexNote('Fold the strip, or skip folding, to start flexing.');
  }
  // faces
  const fc = $('faces');
  fc.innerHTML = '';
  if (inFlat && app.ex) {
    const nd = app.ex.nodes.find((x) => x.key === stateKey(app.state));
    const sw = (sides) => {
      const cols = [...new Set(sides.map((s) => app.ex.colours.map.get(s)))];
      return cols.map((c) => `<span class="swatch" style="background:${PALETTE[c % PALETTE.length]}"></span>`).join('');
    };
    const vs = { top: [], bottom: [] };
    for (const s of app.state.sectors) {
      const t = s[s.length - 1], b = s[0];
      const fu = (p) => { const L = app.state.leaves[p.leaf]; return (L[p.vA][0] - L[p.vC][0]) * (L[p.vB][1] - L[p.vC][1]) - (L[p.vA][1] - L[p.vC][1]) * (L[p.vB][0] - L[p.vC][0]) > 0; };
      vs.top.push(`${t.leaf}${fu(t) ? 'F' : 'B'}`);
      vs.bottom.push(`${b.leaf}${fu(b) ? 'B' : 'F'}`);
    }
    fc.innerHTML = `<span>Top${sw(vs.top)}</span><span>Bottom${sw(vs.bottom)}</span><span>State ${nd ? nd.id + 1 : '?'} of ${app.ex.nodes.length}</span>`;
  }
  drawGraph();
  hud.innerHTML = inFlat
    ? '<kbd>Space</kbd> pinch &nbsp; <kbd>T</kbd> turn over &nbsp; <kbd>R</kbd> rotate &nbsp; drag to look around'
    : '<kbd>Space</kbd> next fold &nbsp; drag to look around, scroll to zoom';
}

function drawGraph() {
  const svg = $('graph');
  const ex = app.ex;
  if (!ex) { svg.innerHTML = ''; $('graphStats').textContent = ''; return; }
  $('graphStats').textContent = `${ex.nodes.length} states, ${ex.faces.length} faces.${ex.truncated ? ' (Stopped exploring at 400.)' : ''}`;
  if (!app.layout || app.layout.ex !== ex) app.layout = { ex, pos: layoutGraph(ex) };
  svg.innerHTML = graphMarkup(ex, app.layout.pos, app.mode === 'flat' ? stateKey(app.state) : null);
}

/** SVG contents for a state map: pinches as lines, states as dots split into top and bottom colours. */
function graphMarkup(ex, pos, cur = null) {
  const N = ex.nodes.length;
  const r = N > 60 ? 3 : N > 20 ? 5 : 9;
  const seen = new Set();
  let s = '';
  for (const e of ex.edges) {
    const k = [Math.min(e.from, e.to), Math.max(e.from, e.to)].join();
    if (seen.has(k) || e.from === e.to) continue;
    seen.add(k);
    const a = pos[e.from], b = pos[e.to];
    s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#c9cdc6" stroke-width="1"/>`;
  }
  // a face's colour = its majority colour group (mixed faces exist in some designs)
  const col = (sides) => {
    const cnt = new Map();
    for (const s of sides) { const c = ex.colours.map.get(s); cnt.set(c, (cnt.get(c) || 0) + 1); }
    const best = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return PALETTE[best % PALETTE.length];
  };
  for (const nd of ex.nodes) {
    const [x, y] = pos[nd.id];
    const top = col(ex.faces[nd.topFace]), bot = col(ex.faces[nd.bottomFace]);
    const on = nd.key === cur;
    s += `<g transform="translate(${x},${y})">`;
    s += `<path d="M0,${-r} A${r},${r} 0 0 0 0,${r} Z" fill="${top}"/><path d="M0,${-r} A${r},${r} 0 0 1 0,${r} Z" fill="${bot}"/>`;
    s += `<circle r="${r + (on ? 3.5 : 0.5)}" fill="none" stroke="${on ? '#25292c' : '#fff'}" stroke-width="${on ? 2 : 1}"/></g>`;
  }
  return s;
}

/** Small force-directed layout, deterministic. */
function layoutGraph(ex) {
  const N = ex.nodes.length;
  const pos = ex.nodes.map((_, i) => [Math.cos((i / N) * 2 * Math.PI) * 80, Math.sin((i / N) * 2 * Math.PI) * 80]);
  const E = ex.edges.filter((e) => e.from !== e.to);
  for (let it = 0; it < 300; it++) {
    const f = pos.map(() => [0, 0]);
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const dx = pos[i][0] - pos[j][0], dy = pos[i][1] - pos[j][1];
      const d2 = dx * dx + dy * dy + 0.01, k = 900 / d2;
      f[i][0] += dx * k; f[i][1] += dy * k; f[j][0] -= dx * k; f[j][1] -= dy * k;
    }
    for (const e of E) {
      const a = pos[e.from], b = pos[e.to];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      f[e.from][0] += dx * 0.02; f[e.from][1] += dy * 0.02; f[e.to][0] -= dx * 0.02; f[e.to][1] -= dy * 0.02;
    }
    for (let i = 0; i < N; i++) {
      pos[i][0] += Math.max(-5, Math.min(5, f[i][0] - pos[i][0] * 0.01));
      pos[i][1] += Math.max(-5, Math.min(5, f[i][1] - pos[i][1] * 0.01));
    }
  }
  // fit into the view box
  let m = 1;
  for (const p of pos) m = Math.max(m, Math.abs(p[0]), Math.abs(p[1]));
  return pos.map((p) => [(p[0] / m) * 95, (p[1] / m) * 95]);
}

// ---------- camera framing ----------
let camGoal = null;
function fitCamera(snap = false) {
  const box = new THREE.Box3();
  for (const o of leafObjs) if (o.front.visible) { o.geo.computeBoundingBox(); box.union(o.geo.boundingBox); }
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  // fit the bounding sphere inside the narrower of the two fields of view
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const dist = Math.max(2.6, (radius / Math.sin(Math.min(vfov, hfov) / 2)) * (camera.aspect < 1 ? 1.1 : 0.95));
  const dir = new THREE.Vector3(0, -1.0, 1.35).normalize();
  camGoal = { target: c, pos: c.clone().add(dir.multiplyScalar(dist)) };
  if (snap || reduceMotion) { controls.target.copy(camGoal.target); camera.position.copy(camGoal.pos); camGoal = null; }
}
controls.addEventListener('start', () => { camGoal = null; });

// ---------- wiring ----------
// ---------- design picker: each design drawn as its own flat shape, in its own colours ----------
const SHORT = {
  trihexaflexagon: 'Trihexa\u00adflexagon',
  hexahexaflexagon: 'Hexahexa\u00adflexagon',
  squares10: 'Squares, 10 faces',
  squares8: 'Squares, 8 faces',
  star5: 'Five-point star',
  hexagram: 'Hexagram',
  twoway12: 'Two-way test',
  magic: 'Magic, 3 faces',
  magic6: 'Magic, 6 faces',
};
function thumbnail(design, folded) {
  const st = folded.state;
  if (!st) return '<svg viewBox="-1 -1 2 2"></svg>';
  const ex = exploreStates(st, { maxStates: 400, symmetricOnly: true });
  const pos = flatPositions(st);
  let r = 0;
  for (const P of pos) if (P) for (const [x, y] of P) r = Math.max(r, Math.hypot(x, y));
  const polys = st.sectors.map((sec) => {
    const top = sec[sec.length - 1];
    const c = ex.colours.map.get(`${top.leaf}${frontUp(st, top) ? 'F' : 'B'}`);
    const pts = pos[top.leaf].map(([x, y]) => `${(x / r).toFixed(3)},${(-y / r).toFixed(3)}`).join(' ');
    return `<polygon points="${pts}" fill="${PALETTE[c % PALETTE.length]}" stroke="#25292c" stroke-width="0.025" stroke-linejoin="round"/>`;
  });
  return `<svg viewBox="-1.08 -1.08 2.16 2.16" aria-hidden="true">${polys.join('')}</svg>`;
}
const designEntries = new Map(); // key -> { make, button }
function addDesign(key, make, label, folded = null) {
  const design = make();
  const f = folded || foldDesign(design);
  let entry = designEntries.get(key);
  if (!entry) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.setAttribute('role', 'option');
    li.appendChild(b);
    $('designList').appendChild(li);
    entry = { button: b };
    designEntries.set(key, entry);
  }
  entry.make = make;
  entry.folded = f;
  entry.button.innerHTML = `${thumbnail(design, f)}<span>${label}</span>`;
  entry.button.title = plainName(design);
  entry.button.onclick = () => { app.designKey = key; loadDesign(entry.make(), entry.folded); syncURL(); };
}
function markSelected() {
  for (const [k, e] of designEntries) e.button.setAttribute('aria-selected', String(k === app.designKey));
}
for (const [k, f] of Object.entries(PRESETS)) addDesign(k, f, SHORT[k] || plainName(f()));
for (const [k, s] of Object.entries(SHAPES)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = s.label;
  $('shape').appendChild(o);
}
$('toNet').onclick = toNet;
$('stepFwd').onclick = () => stepForward();
$('stepBack').onclick = stepBack;
$('foldAll').onclick = foldAll;
$('turnOver').onclick = () => doTurnOver();
$('rotate').onclick = () => doRotate();
$('tour').onclick = () => {
  if (app.trickCaption) stopTrick();
  app.tour = !app.tour;
  if (app.tour) { app.visits = new Map(app.state ? [[stateKey(app.state), 1]] : []); app.views = new Map(app.state ? [[stateKey(app.state, false), 1]] : []); }
  if (app.tour && app.mode !== 'flat') skipToFlexagon();
  refreshUI();
  if (app.tour) tourStep();
};
$('skip').onclick = skipToFlexagon;
$('mapToggle').onclick = () => {
  const collapsed = $('mapCard').classList.toggle('collapsed');
  $('mapToggle').textContent = collapsed ? 'Show' : 'Hide';
  $('mapToggle').setAttribute('aria-expanded', String(!collapsed));
};
$('h-map').onclick = () => $('mapToggle').click(); // the heading folds it too: an easier target on a phone
if (window.matchMedia('(max-width: 820px)').matches) $('mapToggle').click(); // small screens: start folded away
$('uneven').onchange = (e) => {
  app.uneven = e.target.checked;
  const st = app.state, mode = app.mode, step = app.step;
  loadDesign(app.design, app.folded);
  if (mode === 'flat') { app.mode = 'flat'; app.state = st; app.step = step; applyPose(flatPose(st), tabSet()); refreshUI(); fitCamera(true); }
};
$('speed').oninput = (e) => { app.speed = +e.target.value; };
$('gap').oninput = (e) => {
  app.gap = +e.target.value;
  if (!busy()) applyPose(app.mode === 'flat' ? flatPose(app.state) : foldStepPose(app.step, 0), app.mode === 'flat' ? tabSet() : new Set());
};
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); if (app.mode === 'flat') { const l = flexOptions(app.state).list; if (l[0]) doPinch(l[0]); } else stepForward(); }
  if (e.key === 't') doTurnOver();
  if (e.key === 'r') doRotate();
});

function useGenerated(res, label = 'Your design') {
  addDesign('generated', () => res.design, label, res.folded);
  app.designKey = 'generated';
  loadDesign(res.design, res.folded);
  syncURL();
}

// ---------- magic flexagons: your own pictures ----------
const magic = { key: null, painter: null, pictures: null, colours: null, tex: null, edited: false };
const magicStore = new Map(); // design key -> { pictures, colours }, kept while the page is open
const painters = new Map();
const ORDINAL = ['First time', 'Second time', 'Third time', 'Fourth time'];

function setupMagic(design, fromLink = null) {
  const key = app.designKey;
  if (!painters.has(key)) painters.set(key, magicPainter(design));
  const painter = painters.get(key);
  if (painter.error) { $('magicMaker').hidden = true; return; }
  Object.assign(magic, { key, design, painter });
  const stored = magicStore.get(key);
  if (stored && !fromLink) {
    magic.pictures = stored.pictures; magic.colours = stored.colours;
  } else {
    const defaults = MAGIC_DEFAULTS[key] || [];
    magic.pictures = painter.faces.map((n, fi) => Array.from({ length: n }, (_, pi) => ({ text: fromLink?.p?.[fi]?.[pi] ?? defaults[fi]?.[pi] ?? '', photo: fromLink?.photos?.[`${fi}-${pi}`] ?? null })));
    magic.colours = painter.slots.faces.map((f, fi) => (/^#[0-9a-f]{6}$/i.test(fromLink?.c?.[fi] || '') ? fromLink.c[fi] : PALETTE[f.colour % PALETTE.length]));
    magicStore.set(key, { pictures: magic.pictures, colours: magic.colours });
  }
  magic.edited = !!fromLink;
  buildMagicEditor();
  repaintMagic();
}
const magicLabel = (f, p) => {
  const spec = magic.pictures[f]?.[p];
  if (!spec) return '?';
  if (spec.photo) return 'your photo';
  return spec.text.trim() || 'a plain face';
};
function repaintMagic() {
  const out = magic.painter.paint(magic.pictures, magic.colours, { ppu: 256 });
  const mk = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const front = mk(out.front), back = mk(out.back);
  if (app.design === magic.design) setLeafTextures(magic.design, front, back, out.bounds);
  if (magic.tex) { magic.tex.front.dispose(); magic.tex.back.dispose(); }
  magic.tex = { front, back };
  // thumbnails beside each picture field
  document.querySelectorAll('#magicFaces canvas[data-face]').forEach((c) => {
    const fi = +c.dataset.face, pi = +c.dataset.pic;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.save(); g.beginPath(); g.arc(c.width / 2, c.height / 2, c.width / 2, 0, 2 * Math.PI); g.clip();
    const pic = drawPicture(magic.pictures[fi][pi], magic.colours[fi]);
    const k = 0.25; // show the centre disc of the picture canvas
    g.drawImage(pic, pic.width * k, pic.height * k, pic.width * (1 - 2 * k), pic.height * (1 - 2 * k), 0, 0, c.width, c.height);
    g.restore();
  });
  renderTrickSteps();
}
let repaintTimer = 0;
const repaintSoon = () => { clearTimeout(repaintTimer); repaintTimer = setTimeout(() => { repaintMagic(); syncURL(); }, 120); };

function buildMagicEditor() {
  const box = $('magicFaces');
  box.innerHTML = '';
  const when = (a) => (a.step === 0 ? (a.where === 'top' ? 'on top at the start' : 'underneath at the start') : `${a.where === 'top' ? 'on top' : 'underneath'} after ${a.step} ${a.step === 1 ? 'pinch' : 'pinches'}`);
  magic.painter.slots.faces.forEach((face, fi) => {
    const div = document.createElement('div');
    div.className = 'mface';
    div.innerHTML = `<div class="mfaceHead"><input type="color" aria-label="Colour of face ${fi + 1}" value="${magic.colours[fi]}"><span class="mfaceName">Face ${fi + 1}</span><span class="mfaceWhen">first comes up ${when(face.arrangements[0])}</span></div>`;
    div.querySelector('input[type=color]').oninput = (e) => { magic.colours[fi] = e.target.value; magic.edited = true; repaintSoon(); };
    face.arrangements.forEach((arr, pi) => {
      const row = document.createElement('div');
      row.className = 'mslot';
      const spec = magic.pictures[fi][pi];
      const id = `mpic-${fi}-${pi}`;
      row.innerHTML = `<canvas width="88" height="88" data-face="${fi}" data-pic="${pi}" aria-hidden="true"></canvas>
        <label for="${id}">${ORDINAL[pi] || `Time ${pi + 1}`}</label>
        <input id="${id}" type="text" maxlength="40" placeholder="An emoji, a word, or both" />
        <button type="button" class="photoBtn">${spec.photo ? 'Remove photo' : 'Photo'}</button>
        <input type="file" accept="image/*" hidden />`;
      const text = row.querySelector('input[type=text]');
      text.value = spec.text;
      text.disabled = !!spec.photo;
      text.oninput = () => { if (!magic.edited) track('magic_edit', { design: app.designKey }); spec.text = text.value; magic.edited = true; repaintSoon(); };
      const file = row.querySelector('input[type=file]');
      const btn = row.querySelector('.photoBtn');
      btn.onclick = () => {
        if (spec.photo) { spec.photo = null; btn.textContent = 'Photo'; text.disabled = false; repaintSoon(); return; }
        file.click();
      };
      file.onchange = () => {
        const f = file.files[0];
        if (!f) return;
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(img.src);
          track('magic_photo', { design: app.designKey });
          spec.photo = squarePhoto(img);
          btn.textContent = 'Remove photo'; text.disabled = true; magic.edited = true; repaintSoon(); updatePhotoNote();
        };
        img.onerror = () => toast('That file could not be read as a picture. Try a JPEG or PNG.');
        img.src = URL.createObjectURL(f);
      };
      div.appendChild(row);
    });
    box.appendChild(div);
  });
  updatePhotoNote();
}
// A photo fills the disc in the middle of its picture, about 310 pixels across, so it is kept as a
// 320-pixel square crop: it looks the same, and a shared link can carry small copies of it.
const PHOTO_PX = 320;
let photoSerial = 0;
function squarePhoto(img) {
  const c = document.createElement('canvas');
  c.width = c.height = PHOTO_PX;
  const g = c.getContext('2d');
  const s = Math.max(PHOTO_PX / img.width, PHOTO_PX / img.height);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, PHOTO_PX, PHOTO_PX);
  g.drawImage(img, (PHOTO_PX - img.width * s) / 2, (PHOTO_PX - img.height * s) / 2, img.width * s, img.height * s);
  c.dataset.serial = String(++photoSerial);
  return c;
}
const hasPhotos = () => !!(app.design.magic && magic.edited && magic.key === app.designKey && magic.pictures?.some((l) => l.some((sp) => sp.photo)));
function updatePhotoNote() {
  const any = magic.pictures?.some((l) => l.some((s) => s.photo));
  $('magicPhotoNote').hidden = !any;
}
function trickLines() {
  const pic = (l) => `<b>${esc(l)}</b>`;
  return trickScript(magic.painter.slots, magicLabel).map((t) => {
    const was = (n) => (n.was ? ` (it was ${pic(n.was)})` : '');
    if (t.step === 0) return `Hold it with ${pic(t.top.label)} on top. Turn it over to show ${pic(t.bottom.label)}, then turn it back.`;
    const move = t.move === 'pinch' ? 'Pinch it open' : 'Turn it over, then pinch it open';
    return `${move}. On top: ${pic(t.top.label)}${was(t.top)}. Underneath: ${pic(t.bottom.label)}${was(t.bottom)}.`;
  });
}
function renderTrickSteps() {
  $('trickSteps').innerHTML = trickLines().map((l) => `<li>${l}</li>`).join('');
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms / app.speed));
const turnOverP = () => new Promise((r) => doTurnOver(r));
const pinchP = (c) => new Promise((r) => doPinch(c, r));
/** Plays the trick on the 3D model, showing the underneath after each move. */
function stopTrick() {
  app.trickRun = (app.trickRun || 0) + 1;
  app.trickCaption = null;
  $('playTrick').textContent = 'Show the trick';
}
async function playTrick() {
  const run = (app.trickRun = (app.trickRun || 0) + 1);
  $('playTrick').textContent = 'Stop the trick';
  const live = () => app.trickRun === run && app.design === magic.design;
  app.tour = false;
  skipToFlexagon();
  const lines = trickLines().map((l) => l.replace(/<\/?b>/g, ''));
  const { moves } = magic.painter.slots;
  for (let i = 0; i < lines.length && live(); i++) {
    app.trickCaption = [`The trick, step ${i + 1} of ${lines.length}`, lines[i]];
    refreshUI();
    if (i > 0) {
      const mv = moves[i - 1];
      if (mv.turn) await turnOverP();
      if (!live()) break;
      const c = flexOptions(app.state).list.find((x) => x.side === 'front' && stateKey(x.o.next, false) === mv.next);
      if (!c) break;
      await pinchP(c);
      app.trickCaption = [`The trick, step ${i + 1} of ${lines.length}`, lines[i]];
      refreshUI();
    }
    await wait(1300);
    if (!live()) break;
    await turnOverP(); // show what is underneath
    await wait(1300);
    if (!live()) break;
    await turnOverP();
    await wait(500);
  }
  if (app.trickRun === run) { stopTrick(); refreshUI(); }
}
$('playTrick').onclick = () => {
  if ($('playTrick').textContent === 'Stop the trick') { stopTrick(); refreshUI(); return; }
  if (!busy()) playTrick();
};
$('magicReset').onclick = () => {
  magicStore.delete(magic.key);
  setupMagic(magic.design);
  syncURL();
};
$('magicCta').onclick = () => {
  app.designKey = 'magic';
  loadDesign(PRESETS.magic(), designEntries.get('magic')?.folded);
  syncURL();
  skipToFlexagon();
  $('magicMaker').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
};
/** Pictures and colours as a URL-safe code. Photos go up separately, when you share (see saveShare). */
function encodeMagic() {
  const json = JSON.stringify({ c: magic.colours, p: magic.pictures.map((l) => l.map((sp) => (sp.photo ? '' : sp.text))) });
  return btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeMagic(code) {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  } catch { return null; }
}
async function printMagic() {
  const w = window.open('', '_blank');
  if (!w) { flexNote('The browser blocked the print window. Allow pop-ups for this page, then press Print again.'); return; }
  const edgeMm = Math.max(5, +$('edgeMm').value || 30);
  const out = magic.painter.paint(magic.pictures, magic.colours, { ppu: Math.round(Math.min(900, Math.max(200, edgeMm * 12))), labels: $('netLabels').checked });
  const mirrored = document.createElement('canvas');
  mirrored.width = out.width; mirrored.height = out.height;
  const g = mirrored.getContext('2d');
  g.translate(out.width, 0); g.scale(-1, 1); g.drawImage(out.back, 0, 0);
  const wMm = (out.width / out.ppu) * edgeMm;
  const steps = foldInstructions(app.design).map((l) => `<li>${esc(l)}</li>`).join('');
  const trick = trickLines().map((l) => `<li>${l}</li>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(plainName(app.design))}: printable strip</title>
<style>
  @page { size: landscape; margin: 10mm; }
  body { font-family: Helvetica, Arial, sans-serif; margin: 0; color: #222; }
  .page { page-break-after: always; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 180mm; }
  .page img { width: ${wMm.toFixed(1)}mm; max-width: 100%; height: auto; }
  .page p { font-size: 10pt; color: #555; }
  .steps { padding: 0 8mm; font-size: 11pt; line-height: 1.5; }
  @media screen { .page { border-bottom: 1px dashed #bbb; padding: 10mm 0; } }
</style></head><body>
<div class="page"><img src="${out.front.toDataURL('image/jpeg', 0.92)}" alt="Front of the strip"><p>Front. Cut along the outline.</p></div>
<div class="page"><img src="${mirrored.toDataURL('image/jpeg', 0.92)}" alt="Back of the strip"><p>Back. Print it on the reverse of the sheet, flipping on the short edge, or glue it back to back with the front.</p></div>
<div class="steps"><h2>${esc(plainName(app.design))}</h2><h3>Fold it</h3><ol style="list-style:none;padding:0">${steps}</ol><h3>The trick</h3><ol>${trick}</ol></div>
<script>window.onload = () => setTimeout(() => window.print(), 300);<\/script>
</body></html>`);
  w.document.close();
}

// ---------- sharing ----------
// An unchanged preset links to its own small page (d/<key>/) with a fixed preview card. A lab
// design, or a magic flexagon with your pictures, is saved when you press Share: one document
// holding its code, a preview card drawn here, and small JPEG copies of any photos (re-encoded, so
// no camera details go with them). The link /x/<id> names it, and a function on the server gives
// that link its own preview (functions/index.js). Nothing uploads until you press Share.
const isMagicEdit = () => !!(app.design.magic && magic.edited && magic.key === app.designKey);
const needsSave = () => isMagicEdit() || app.designKey === 'generated';
const saved = new Map(); // what was shared -> its id, so sharing it again reuses the link
function shareSignature() {
  if (app.designKey === 'generated') return `generated|${encodeDesign(app.design)}`;
  return `${app.designKey}|${encodeMagic()}|${magic.pictures.flat().map((sp) => sp.photo?.dataset.serial || '').join(',')}`;
}
const savedId = () => (needsSave() ? saved.get(shareSignature()) || null : null);
/** The link for what is on screen, as it stands (saving nothing). */
function shareURL() {
  const base = new URL('./', location.href);
  if (savedId()) return new URL(`x/${savedId()}`, base).href;
  if (isMagicEdit()) return new URL(`d/${app.designKey}/?m=${encodeMagic()}`, base).href;
  if (app.designKey !== 'generated') return new URL(`d/${app.designKey}/`, base).href;
  const code = encodeDesign(app.design);
  return code ? new URL(`s/?g=${encodeURIComponent(code)}`, base).href : base.href;
}
/** Keep the address bar on the design you are looking at, so copying it works too. */
function syncURL() {
  const u = new URL(location.href);
  const code = app.designKey === 'generated' ? encodeDesign(app.design) : null;
  u.search = app.designKey !== 'generated' ? `?design=${app.designKey}` : code ? `?g=${encodeURIComponent(code)}` : '';
  if (isMagicEdit() && savedId()) u.search += `&p=${savedId()}`;
  else if (isMagicEdit()) u.search += `&m=${encodeMagic()}`;
  history.replaceState(null, '', u);
}
function photoFields() {
  const flat = magic.pictures.flat();
  for (const q of [0.85, 0.72, 0.6, 0.45, 0.3]) {
    const fields = {};
    let total = 0, ok = true;
    flat.forEach((sp, i) => {
      if (!sp.photo) return;
      const d = sp.photo.toDataURL('image/jpeg', q);
      if (d.length > 88000) ok = false;
      fields[`p${i}`] = d;
      total += d.length;
    });
    if (ok && total < 780000) return fields; // leaves room in the document for the card
  }
  throw new Error('photos too large');
}
/** The link preview card for what is on screen, as a JPEG data URL (drawn by web/card.js). */
async function cardJPEG() {
  const { renderCard } = await import('./card.js');
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 630;
  const mg = isMagicEdit();
  renderCard(c, {
    design: app.design,
    paint: mg ? magic.painter.paint(magic.pictures, magic.colours, { ppu: 256 }) : null,
    text: mg
      ? { title: app.designKey === 'magic6' ? 'A magic hexahexaflexagon' : 'A magic flexagon', sub: 'Each face changes its picture the next time it comes round. Open it to see the trick.', foot: 'Print it and fold it.' }
      : { title: 'A flexagon made in the lab' },
  });
  for (const q of [0.85, 0.75, 0.6, 0.45]) { const d = c.toDataURL('image/jpeg', q); if (d.length <= 195000) return d; }
  return null;
}
async function saveShare() {
  const sig = shareSignature();
  if (saved.has(sig)) return saved.get(sig);
  const fields = { k: app.designKey };
  if (app.designKey === 'generated') {
    fields.g = encodeDesign(app.design);
    if (!fields.g) throw new Error('no share code');
  } else {
    if (magic.pictures.flat().length > 15) throw new Error('too many pictures');
    Object.assign(fields, { m: encodeMagic() }, photoFields());
  }
  const card = await cardJPEG().catch(() => null);
  if (card) fields.card = card;
  const id = randomId();
  await createDoc('shares', id, fields);
  saved.set(sig, id);
  if (hasPhotos()) track('photo_share', { design: app.designKey });
  syncURL();
  return id;
}
/** Opens a saved magic flexagon (a /x/ link forwards to ?design=<key>&p=<id>): pictures, colours, photos. */
async function loadShare(id) {
  try {
    const doc = /^[A-Za-z0-9]{16,32}$/.test(id) ? await getDoc('shares', id) : null;
    if (!doc || doc.k !== app.designKey) throw new Error('missing');
    const m = decodeMagic(doc.m || '') || {};
    const photos = {};
    const sizes = magic.painter.faces;
    let i = 0;
    const jobs = [];
    sizes.forEach((n, fi) => {
      for (let pi = 0; pi < n; pi++, i++) {
        const d = doc[`p${i}`];
        if (!d || !d.startsWith('data:image/jpeg;base64,')) continue;
        const key = `${fi}-${pi}`;
        jobs.push(new Promise((res) => {
          const img = new Image();
          img.onload = () => { photos[key] = squarePhoto(img); res(); };
          img.onerror = () => res();
          img.src = d;
        }));
      }
    });
    await Promise.all(jobs);
    setupMagic(app.design, { ...m, photos });
    saved.set(shareSignature(), id);
    syncURL();
  } catch {
    toast('The pictures in this link could not be found, so this shows the plain magic flexagon.');
  }
}
let toastTimer = 0;
function toast(html, ms = 4000) {
  const t = $('toast');
  t.innerHTML = html;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  return t;
}
function linkToast(url, note) {
  const t = toast(`${note} <input readonly value="${esc(url)}" /> <button type="button" data-act="copy">Copy</button>${navigator.share ? ' <button type="button" data-act="share">Share</button>' : ''}`, 20000);
  const input = t.querySelector('input');
  input.onfocus = () => input.select();
  t.querySelector('[data-act=copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { input.focus(); }
  };
  const sh = t.querySelector('[data-act=share]');
  if (sh) sh.onclick = () => navigator.share({ title: `${plainName(app.design)} · Flexagon Lab`, url }).catch(() => {});
}
const shareTitle = () => `${plainName(app.design)} · Flexagon Lab`;
/** Shares the link: the system share sheet on phones, the clipboard elsewhere. url may be a promise. */
async function shareLink(urlP, done, failed) {
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    let url;
    try { url = await urlP; } catch { failed(); return; }
    try { await navigator.share({ title: shareTitle(), url }); $('toast').hidden = true; }
    catch (e) { if (e.name === 'AbortError') $('toast').hidden = true; else linkToast(url, 'Your link is ready.'); }
    return;
  }
  try {
    // hand the clipboard a promise now, while the click still counts as the person's
    if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': Promise.resolve(urlP).then((u) => new Blob([u], { type: 'text/plain' })) })]);
    else await navigator.clipboard.writeText(await urlP);
    toast(done);
  } catch {
    try { linkToast(await urlP, 'Your link is ready.'); } catch { failed(); }
  }
}
$('share').onclick = () => {
  const what = app.designKey === 'generated' ? 'this design' : isMagicEdit() ? 'your pictures' : plainName(app.design);
  if (!needsSave()) { shareLink(shareURL(), `Link copied. Anyone who opens it sees ${esc(what)}.`); return; }
  const photos = hasPhotos();
  if (!savedId()) toast(photos ? 'Saving your photos for the link…' : 'Making your link…', 30000);
  const fallback = photos ? null : shareURL(); // without a saved preview, the older kind of link still works
  const urlP = saveShare().then(() => shareURL(), (e) => { if (fallback) return fallback; throw e; });
  shareLink(urlP,
    photos ? 'Link copied, photos included. Anyone with the link can see your pictures.' : `Link copied. Anyone who opens it sees ${esc(what)}.`,
    () => toast('The photos could not be saved, so no link was made. Check your connection and press Share again.'));
};
$('generate').onclick = () => {
  const res = generateDesign({ shape: $('shape').value, leaves: +$('leaves').value, seed: +$('seed').value });
  if (res.error) { $('labNote').textContent = res.error; return; }
  useGenerated(res);
  $('labNote').textContent = app.ex ? `Loaded: ${app.ex.faces.length} faces, ${app.ex.nodes.length} states.` : 'It folds, but not into a flexagon.';
};
$('search').onclick = async () => {
  const shape = $('shape').value, leaves = +$('leaves').value, seed0 = +$('seed').value;
  const found = [];
  $('labNote').textContent = 'Searching…';
  $('results').innerHTML = '';
  hidePeek();
  for (let s = seed0; s < seed0 + 60; s++) {
    const res = generateDesign({ shape, leaves, seed: s });
    if (res.error) continue;
    const ex = exploreStates(res.folded.state, { maxStates: 300, symmetricOnly: !app.uneven });
    found.push({ s, res, ex, faces: ex.faces.length, states: ex.nodes.length });
    if (s % 5 === 0) { $('labNote').textContent = `Searching, seed ${s} of ${seed0 + 59}…`; await new Promise((r) => setTimeout(r)); }
  }
  found.sort((a, b) => b.faces - a.faces || b.states - a.states);
  const ol = $('results');
  ol.innerHTML = '';
  for (const f of found.slice(0, 12)) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.textContent = `${f.faces} faces, ${f.states} states (seed ${f.s})`;
    b.onclick = () => { hidePeek(); $('seed').value = f.s; useGenerated(f.res); $('labNote').textContent = `Loaded seed ${f.s}: ${f.faces} faces, ${f.states} states. Share sends a link to this exact design.`; };
    for (const ev of ['mouseenter', 'focus']) b.addEventListener(ev, () => showPeek(f, b));
    for (const ev of ['mouseleave', 'blur']) b.addEventListener(ev, hidePeek);
    li.appendChild(b);
    ol.appendChild(li);
  }
  const shapeInfo = SHAPES[shape];
  $('labNote').textContent = found.length
    ? `${found.length} of 60 seeds made a working flexagon from ${shapeInfo.label.toLowerCase()} paper. Most faces first; pick one to load it.`
    : 'None of these 60 seeds made a working flexagon. Try another number of leaves per pattern.';
};

// a state map preview beside a search result, so you can compare results without loading each one
function showPeek(f, anchor) {
  f.layout ||= layoutGraph(f.ex);
  $('peekGraph').innerHTML = graphMarkup(f.ex, f.layout);
  $('peekStats').textContent = `Seed ${f.s}: ${f.states} states, ${f.faces} faces.${f.ex.truncated ? ' (Stopped exploring at 300.)' : ''}`;
  const peek = $('peek');
  peek.hidden = false;
  const a = anchor.getBoundingClientRect(), panel = $('panel').getBoundingClientRect();
  const top = Math.max(12, Math.min(window.innerHeight - peek.offsetHeight - 12, a.top + a.height / 2 - peek.offsetHeight / 2));
  peek.style.left = `${panel.right + 14}px`;
  peek.style.top = `${top}px`;
}
function hidePeek() { $('peek').hidden = true; }

// ---------- print & export ----------
function svgFor(side) {
  const edgeMm = Math.max(5, +$('edgeMm').value || 30);
  return netSVG(app.design, {
    side,
    colours: app.ex?.colours.map,
    palette: PALETTE,
    seen: app.seenColours,
    edgeMm,
    title: app.design.name,
    labels: $('netLabels').checked,
  });
}
const fileBase = () => app.design.name.replace(/\(.*?\)/g, '').trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase() + ($('netLabels').checked ? '' : '-clean');
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('svgFront').onclick = () => download(`${fileBase()}-front.svg`, svgFor('front'));
$('svgBack').onclick = () => download(`${fileBase()}-back.svg`, svgFor('back'));
$('printNet').onclick = () => {
  if (app.design.magic && magic.painter) { printMagic(); return; }
  const w = window.open('', '_blank');
  if (!w) { flexNote('The browser blocked the print window. Allow pop-ups for this page, then press Print again.'); return; }
  const steps = foldInstructions(app.design).map((l) => `<li>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</li>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${app.design.name} — printable net</title>
<style>
  @page { size: landscape; margin: 10mm; }
  body { font-family: Helvetica, Arial, sans-serif; margin: 0; color: #222; }
  .page { page-break-after: always; display: flex; align-items: center; justify-content: center; min-height: 180mm; }
  .page svg { max-width: 100%; height: auto; }
  .steps { padding: 0 8mm; font-size: 11pt; line-height: 1.5; }
  .steps li { margin: 2px 0; }
  @media screen { .page { border-bottom: 1px dashed #bbb; padding: 10mm 0; } }
</style></head><body>
<div class="page">${svgFor('front')}</div>
<div class="page">${svgFor('back')}</div>
<div class="steps"><h2>${app.design.name}</h2><p>${app.design.blurb || ''}</p><ol style="list-style:none;padding:0">${steps}</ol></div>
<script>setTimeout(() => window.print(), 400);<\/script>
</body></html>`);
  w.document.close();
};

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (app.anim) {
    const a = app.anim;
    a.t = Math.min(1, a.t + (dt * app.speed) / a.dur);
    a.pose(a.t);
    if (a.t >= 1) { app.anim = null; a.done && a.done(); }
  }
  if (camGoal) {
    controls.target.lerp(camGoal.target, 0.06);
    camera.position.lerp(camGoal.pos, 0.06);
    if (camera.position.distanceTo(camGoal.pos) < 0.01) camGoal = null;
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
const params = new URLSearchParams(location.search);
const startPreset = PRESETS[params.get('design')] ? params.get('design') : 'hexahexaflexagon';
const shared = params.has('g') ? decodeDesign(params.get('g')) : null;
let arrival = Promise.resolve(); // a photo link finishes loading its photos before the trick plays
const sharedFolded = shared?.design ? foldDesign(shared.design) : null;
if (sharedFolded?.state) {
  addDesign('generated', () => shared.design, 'Shared design', sharedFolded);
  app.designKey = 'generated';
  loadDesign(shared.design, sharedFolded);
} else {
  app.designKey = startPreset;
  loadDesign(PRESETS[startPreset](), designEntries.get(startPreset)?.folded);
  if (app.design.magic && params.has('m')) { const m = decodeMagic(params.get('m')); if (m) setupMagic(app.design, m); }
  if (app.design.magic && magic.painter && params.has('p')) arrival = loadShare(params.get('p'));
  if (shared) setTimeout(() => toast(esc(shared.error || 'The design in this link does not fold into a flexagon.')), 300);
}
// Arrive already flexing: the tour is the best introduction. ?fold starts on the flat strip instead,
// ?skip on the still flexagon; reduced motion starts still too.
const autoTour = params.has('tour') || (!params.has('fold') && !params.has('skip') && !reduceMotion);
if (!params.has('fold')) skipToFlexagon();
if (autoTour && app.state && app.design.magic && magic.painter && !params.has('tour')) arrival.then(() => setTimeout(playTrick, 300)); // magic links open on the trick
else if (autoTour && app.state) { app.tour = true; app.visits = new Map([[stateKey(app.state), 1]]); app.views = new Map([[stateKey(app.state, false), 1]]); refreshUI(); setTimeout(tourStep, 300); }
requestAnimationFrame(frame);
window.__app = app; // for debugging from the console
window.__svgFor = svgFor;
window.__magic = magic;
watchClicks(() => app.designKey);
track('arrive', {
  design: app.designKey,
  via: params.has('g') ? 'lab link' : params.has('p') ? 'photo link' : params.has('m') ? 'magic link' : /\/d\//.test(document.referrer) || params.has('design') ? 'design link' : 'direct',
  screen: window.matchMedia('(max-width: 820px)').matches ? 'phone' : 'wide',
});
