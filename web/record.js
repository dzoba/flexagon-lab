// Deterministic video renderer: plays a scripted fold-and-flex sequence at a fixed frame rate,
// composites a title onto each frame and posts PNGs to scripts/frame-server.mjs.
// Open /record.html?design=hexagram&server=http://localhost:5299 (add &preview to skip saving).
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import * as THREE from 'three';
import { PRESETS } from '../src/core/presets.js';
import { foldDesign, foldPose } from '../src/core/fold.js';
import { flatPositions, turnOver, stateKey } from '../src/core/flatstate.js';
import { allPinches, pinchPose } from '../src/core/pinch.js';
import { exploreStates } from '../src/core/explore.js';
import { smoothstep, add3 } from '../src/core/geom.js';
import { trickScript } from '../src/core/magic.js';
import { magicPainter, MAGIC_DEFAULTS } from './magic-paint.js';

const params = new URLSearchParams(location.search);
const KEY = params.get('design') || 'hexagram';
const SERVER = params.get('server') || 'http://localhost:5299';
const PREVIEW = params.has('preview');
const MAGIC = !!PRESETS[KEY]?.().magic; // magic designs play the trick with their default pictures
const TOUR_ONLY = MAGIC || params.get('only') === 'tour'; // skip the strip, folds and glue
const FPS = 30, SIZE = 1080, GAP = 0.012;
const PALETTE = ['#e4572e', '#2b3a67', '#f2a922', '#7fb2d6', '#f28482', '#8e5572', '#f4e285', '#b8a1d9', '#b5562b', '#3d5a99', '#f6c6c1', '#c99a2e', '#5c6b7a', '#f7a072', '#a05c7b', '#d6e5ee'];
const UNSEEN = '#eceee9', TAB = '#c9cdc6';

// ---------- the design ----------
const design = PRESETS[KEY]();
const folded = foldDesign(design);
const state0 = folded.state;
const ex = exploreStates(state0, { symmetricOnly: true });
const seen = new Set(ex.faces.flatMap((f) => f.map((s) => ex.colours.map.get(s))));
const N = design.net.length, tab = N - 1;
const name = design.name.replace(/\s*\(.*?\)\s*/g, '').trim();
const leafCount = N - 1;

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(SIZE, SIZE, false);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#264d41');
const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 200);
camera.up.set(0, 0, 1);
scene.add(new THREE.HemisphereLight('#ffffff', '#b9b0a0', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(2, -3, 6); scene.add(sun);
const sun2 = new THREE.DirectionalLight('#ffffff', 0.6); sun2.position.set(-2, 3, -5); scene.add(sun2);
{
  const c = document.createElement('canvas'); c.width = c.height = 500;
  const g = c.getContext('2d');
  g.fillStyle = '#2d5a4c'; g.fillRect(0, 0, 500, 500);
  g.strokeStyle = '#4c7a69'; g.lineWidth = 2;
  for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(i * 100, 0); g.lineTo(i * 100, 500); g.stroke(); g.beginPath(); g.moveTo(0, i * 100); g.lineTo(500, i * 100); g.stroke(); }
  g.strokeStyle = '#5e8b79'; g.lineWidth = 3; g.strokeRect(0, 0, 500, 500);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(60 / (5 / 3), 60 / (5 / 3));
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ map: t, depthTest: false, depthWrite: false }));
  mat.position.z = -0.02; mat.renderOrder = -1; scene.add(mat);
}
const leafObjs = design.net.map((P, i) => {
  const K = P.length;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((K - 2) * 9), 3));
  const colour = (side) => {
    if (i === tab) return TAB;
    const c = ex.colours.map.get(`${i}${side}`);
    return c !== undefined && seen.has(c) ? PALETTE[c % PALETTE.length] : UNSEEN;
  };
  const opts = { roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  const front = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...opts, color: colour('F'), side: THREE.FrontSide }));
  const back = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...opts, color: colour('B'), side: THREE.BackSide }));
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(K * 3), 3));
  const edge = new THREE.LineLoop(eg, new THREE.LineBasicMaterial({ color: '#25292c', transparent: true, opacity: 0.5 }));
  scene.add(front, back, edge);
  return { front, back, edge, geo, eg, K };
});
// magic designs: paint the default pictures onto the net, and give each leaf texture coordinates
// from where it sits on the flat net, as the viewer does (web/main.js setLeafTextures)
const painter = MAGIC ? magicPainter(design) : null;
if (painter) {
  const pictures = painter.faces.map((n, fi) => Array.from({ length: n }, (_, pi) => ({ text: MAGIC_DEFAULTS[KEY]?.[fi]?.[pi] ?? '' })));
  const colours = painter.slots.faces.map((f) => PALETTE[f.colour % PALETTE.length]);
  painter.labels = pictures.map((l) => l.map((sp) => sp.text || 'a plain face'));
  const out = painter.paint(pictures, colours, { ppu: 384 });
  const mk = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const front = mk(out.front), back = mk(out.back);
  const [x0, y0, x1, y1] = out.bounds;
  design.net.forEach((P, i) => {
    const o = leafObjs[i];
    const uv = new Float32Array((o.K - 2) * 6);
    for (let f = 0; f < o.K - 2; f++) [0, f + 1, f + 2].forEach((vi, k) => { uv[f * 6 + k * 2] = (P[vi][0] - x0) / (x1 - x0); uv[f * 6 + k * 2 + 1] = (P[vi][1] - y0) / (y1 - y0); });
    o.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (i === tab) return;
    for (const [m, t] of [[o.front.material, front], [o.back.material, back]]) { m.map = t; m.color.set('#ffffff'); }
  });
}
function applyPose(tris, hidden = new Set()) {
  leafObjs.forEach((o, i) => {
    const t = tris[i]; const vis = !!t && !hidden.has(i);
    o.front.visible = o.back.visible = o.edge.visible = vis;
    if (!vis) return;
    const a = o.geo.attributes.position.array, e = o.eg.attributes.position.array;
    for (let k = 0; k < o.K; k++) for (let c = 0; c < 3; c++) e[k * 3 + c] = t[k][c];
    for (let f = 0; f < o.K - 2; f++) { const tri = [t[0], t[f + 1], t[f + 2]]; for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) a[f * 9 + k * 3 + c] = tri[k][c]; }
    o.geo.attributes.position.needsUpdate = true; o.eg.attributes.position.needsUpdate = true;
    o.geo.computeVertexNormals(); o.geo.computeBoundingSphere();
  });
}

// ---------- poses ----------
const { centre, angle0 } = folded.frame;
const toFrame = ([x, y, z]) => { const dx = x - centre[0], dy = y - centre[1], c = Math.cos(-angle0), s = Math.sin(-angle0); return [dx * c - dy * s, dx * s + dy * c, z]; };
const foldStepPose = (k, t) => foldPose(design, folded, k, t, GAP).map((tri) => tri.map(toFrame));
function flatPose(state) {
  const pos = flatPositions(state); const tris = [];
  state.sectors.forEach((s) => s.forEach((p, layer) => { const z = (layer - (s.length - 1) / 2) * GAP; tris[p.leaf] = pos[p.leaf].map((q) => [q[0], q[1], z]); }));
  return tris;
}
const lerpPose = (A, B, t) => A.map((tri, i) => (tri && B[i] ? tri.map((p, k) => p.map((x, c) => x + (B[i][k][c] - x) * t)) : tri));
const rotX = (tris, a) => tris.map((t) => t && t.map(([x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]));
const TABSET = new Set([tab]);

// ---------- the script: a list of shots, each { dur, pose(t), caption } ----------
const shots = [];
const capFold = (k) => `Folding the strip, ${k} of ${design.steps.length}`;
if (!TOUR_ONLY) {
  shots.push({ dur: 1.4, pose: () => applyPose(foldStepPose(0, 0)), caption: `A strip of ${leafCount} paper triangles`, cam: 'net' });
  design.steps.forEach((_, k) => shots.push({ dur: 0.32, pose: (t) => applyPose(foldStepPose(k, t)), caption: capFold(k + 1), cam: 'fold', foldK: k }));
  const from = foldStepPose(design.steps.length, 0), to = flatPose(state0);
  shots.push({ dur: 0.7, pose: (t) => applyPose(lerpPose(from, to, smoothstep(t)), t > 0.5 ? TABSET : new Set()), caption: 'Glue the tab to close the ring', cam: 'flat' });
}
if (!TOUR_ONLY) shots.push({ dur: 1.0, pose: () => applyPose(flatPose(state0), TABSET), caption: `${ex.faces.length} faces are hiding in here`, cam: 'flat' });

// walk the loop of states twice, turning over before any pinch that would be from behind
function findCycle() {
  const adj = new Map();
  for (const e of ex.edges) { if (!adj.has(e.from)) adj.set(e.from, []); adj.get(e.from).push(e.to); }
  let best = null;
  const dfs = (v, path) => {
    for (const w of adj.get(v) || []) {
      if (w === 0 && path.length >= 3) { if (!best || path.length > best.length) best = [...path, 0]; continue; }
      if (!path.includes(w)) dfs(w, [...path, w]);
    }
  };
  dfs(0, [0]);
  return best;
}
const cycle = findCycle();
let S = state0;
let faceTour = 0;
const turnShot = (dur, caption) => {
  const from = flatPose(S);
  shots.push({ dur, pose: (t) => applyPose(rotX(from, Math.PI * smoothstep(t)), TABSET), caption, cam: 'flat' });
  S = turnOver(S);
};
const holdShot = (dur, caption) => { const rest = S; shots.push({ dur, pose: () => applyPose(flatPose(rest), TABSET), caption, cam: 'flat' }); };
const pinchShot = (dur, caption, o) => {
  const base = S;
  shots.push({ dur, pose: (t) => { const { tris, offsets } = pinchPose(base, o, 2 * smoothstep(t), GAP); applyPose(tris.map((tri, j) => tri.map((p) => add3(p, offsets[j]))), TABSET); }, caption, cam: 'flat' });
  S = o.next;
};
if (MAGIC) {
  // the trick, as the viewer plays it: after each pinch, turn it over to show what is underneath.
  // Frame one is already moving (the first turn over), with no still opening.
  const { moves } = painter.slots;
  const steps = trickScript(painter.slots, (f, p) => painter.labels[f][p]);
  steps.forEach((st, i) => {
    const last = i === steps.length - 1;
    if (i === 0) {
      const cap = `${st.top.label} on top, ${st.bottom.label} underneath`;
      turnShot(1.0, cap); holdShot(0.5, cap); turnShot(0.8, cap);
      return;
    }
    const mv = moves[i - 1];
    if (mv.turn) turnShot(0.8, 'Turn it over');
    const o = allPinches(S).options.find((x) => x.symmetric && stateKey(x.next, false) === mv.next);
    if (!o) throw new Error(`no pinch for trick step ${i}`);
    const top = st.top.was ? `${st.top.was} has become ${st.top.label}` : `Up comes ${st.top.label}`;
    // name the move while it happens and the change once it can be seen, so the caption never gives it away
    pinchShot(1.9, 'Pinch it open', o); holdShot(0.9, top);
    const under = st.bottom.was ? `Underneath, ${st.bottom.was} has become ${st.bottom.label}` : `Underneath: ${st.bottom.label}`;
    turnShot(0.9, 'Turn it over'); holdShot(last ? 1.2 : 0.9, under);
    if (!last) turnShot(0.7, under);
  });
}
for (let lap = 0; lap < (MAGIC ? 0 : 2); lap++) {
  for (let i = 0; i + 1 < cycle.length; i++) {
    const targetKey = ex.nodes[cycle[i + 1]].key;
    let opt = allPinches(S).options.find((o) => o.symmetric && stateKey(o.next) === targetKey);
    if (!opt) {
      const from = flatPose(S);
      shots.push({ dur: 0.9, pose: (t) => applyPose(rotX(from, Math.PI * smoothstep(t)), TABSET), caption: 'Turn it over', cam: 'flat' });
      S = turnOver(S);
      opt = allPinches(S).options.find((o) => o.symmetric && stateKey(o.next) === targetKey);
    }
    if (!opt) throw new Error('no pinch to next state');
    const base = S, o = opt;
    faceTour++;
    const label = `Pinch, and it opens to a new face`;
    shots.push({ dur: 2.0, pose: (t) => { const { tris, offsets } = pinchPose(base, o, 2 * smoothstep(t), GAP); applyPose(tris.map((tri, j) => tri.map((p) => add3(p, offsets[j]))), TABSET); }, caption: label, cam: 'flat' });
    S = o.next;
    const rest = S;
    shots.push({ dur: 0.45, pose: () => applyPose(flatPose(rest), TABSET), caption: label, cam: 'flat' });
  }
}
shots.push({ dur: 1.8, pose: () => applyPose(flatPose(S), TABSET), caption: MAGIC ? 'Put your own pictures on one: flexagon-lab.web.app' : 'Fold your own: flexagon-lab.web.app', cam: 'flat', end: true });

// ---------- camera ----------
function bounds(tris) {
  const b = new THREE.Box3();
  for (const t of tris) if (t) for (const p of t) b.expandByPoint(new THREE.Vector3(...p));
  return b;
}
const netBox = bounds(foldStepPose(0, 0));
const flatBox = bounds(flatPose(state0));
flatBox.expandByPoint(new THREE.Vector3(0, 0, 1.0)); // room for the pinched book
const camFor = (box, el) => {
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const d = (r / Math.sin((camera.fov * Math.PI) / 360)) * 0.86;
  return { c, d, el };
};
// The camera follows the paper: it frames the current pose's bounds, smoothed frame to frame
// (deterministic, since frames are rendered in order). During flexing it holds a fixed framing
// around the flat ring plus headroom for the pinched book, and drifts slowly around it.
// flexing: aim just above the ring's centre and leave room for the star's points and the book
const flatOnly = bounds(flatPose(state0));
const ringR = Math.max(...flatPositions(state0).flat().map(([x, y]) => Math.hypot(x, y)));
const FLAT = { c: flatOnly.getCenter(new THREE.Vector3()).setZ(0.25), d: (ringR * 1.32) / Math.sin((camera.fov * Math.PI) / 360), el: 0.85 };
let cam = null;
function placeCamera(shot, t, timeIntoFlex) {
  let goal;
  if (shot.cam === 'flat') goal = FLAT;
  else {
    const vis = leafObjs.map((o, i) => (o.front.visible ? i : -1)).filter((i) => i >= 0);
    const b = new THREE.Box3();
    for (const i of vis) { leafObjs[i].geo.computeBoundingBox(); b.union(leafObjs[i].geo.boundingBox); }
    goal = camFor(b, 1.05);
    const u = shot.cam === 'net' ? 0 : smoothstep((shot.foldK + t) / totalFold);
    goal.el = 0.95 + (0.8 - 0.95) * u;
  }
  if (!cam) cam = { c: goal.c.clone(), d: goal.d, el: goal.el };
  const k = shot.cam === 'flat' ? 0.06 : 0.12;
  cam.c.lerp(goal.c, k); cam.d += (goal.d - cam.d) * k; cam.el += (goal.el - cam.el) * k;
  const az = -Math.PI / 2 + (timeIntoFlex > 0 ? timeIntoFlex * 0.035 : 0); // slow drift while flexing
  const dir = new THREE.Vector3(Math.cos(cam.el) * Math.cos(az), Math.cos(cam.el) * Math.sin(az), Math.sin(cam.el));
  camera.position.copy(cam.c).add(dir.multiplyScalar(cam.d));
  camera.lookAt(cam.c);
}
const totalFold = design.steps.length;

// ---------- compositing ----------
const out = document.getElementById('out');
const ctx = out.getContext('2d');
function composite(caption) {
  ctx.drawImage(renderer.domElement, 0, 0);
  const grad = ctx.createLinearGradient(0, 0, 0, 260);
  grad.addColorStop(0, 'rgba(20,42,35,0.55)'); grad.addColorStop(1, 'rgba(20,42,35,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, SIZE, 260);
  ctx.fillStyle = '#f8f9f6';
  ctx.font = '700 64px Alegreya';
  ctx.fillText(name, 64, 110);
  ctx.fillStyle = '#e5cf73';
  ctx.font = '500 34px "Alegreya Sans"';
  ctx.fillText(caption, 66, 160);
  ctx.fillStyle = 'rgba(248,249,246,0.75)';
  ctx.font = '400 26px "Alegreya Sans"';
  ctx.textAlign = 'right';
  ctx.fillText('Flexagon Lab', SIZE - 56, SIZE - 52);
  ctx.textAlign = 'left';
}

// ---------- run ----------
const status = document.getElementById('status');
async function run() {
  await document.fonts.load('700 64px Alegreya');
  await document.fonts.load('500 34px "Alegreya Sans"');
  await document.fonts.load('400 26px "Alegreya Sans"');
  let frame = 0, flexStart = null, tElapsed = 0;
  for (const shot of shots) {
    const n = Math.max(1, Math.round(shot.dur * FPS));
    if (shot.cam === 'flat' && flexStart === null) flexStart = tElapsed;
    for (let f = 0; f < n; f++) {
      const t = n === 1 ? 1 : f / (n - 1);
      shot.pose(t);
      placeCamera(shot, t, flexStart === null ? 0 : tElapsed - flexStart);
      renderer.render(scene, camera);
      composite(shot.caption);
      if (!PREVIEW) {
        const blob = await new Promise((r) => out.toBlob(r, 'image/png'));
        // text/plain keeps this a 'simple' request, so no CORS preflight is needed
        await fetch(`${SERVER}/frame?i=${frame}`, { method: 'POST', body: new Blob([blob], { type: 'text/plain' }) });
      } else await new Promise((r) => setTimeout(r, 1000 / FPS));
      frame++;
      tElapsed += 1 / FPS;
      if (frame % 15 === 0) status.textContent = `frame ${frame}`;
    }
  }
  status.textContent = `done: ${frame} frames (${(frame / FPS).toFixed(1)} s)`;
  if (!PREVIEW) await fetch(`${SERVER}/done`, { method: 'POST', body: JSON.stringify({ frames: frame, fps: FPS, design: KEY }) });
}
window.__record = { shots: shots.length, cycle };
run().catch((e) => { status.textContent = 'error: ' + e.message; console.error(e); });
