// Link preview cards (Open Graph images, 1200 x 630): the flexagon part-way through a pinch on the
// cutting mat, with a paper label giving its name and faces. Used by og.html for the fixed cards
// and by the site itself for the card of a design someone shares.
import * as THREE from 'three';
import { foldDesign } from '../src/core/fold.js';
import { flatPositions } from '../src/core/flatstate.js';
import { allPinches, pinchPose } from '../src/core/pinch.js';
import { exploreStates } from '../src/core/explore.js';
import { add3 } from '../src/core/geom.js';

const W = 1200, H = 630, GAP = 0.012;
export const PALETTE = ['#e4572e', '#2b3a67', '#f2a922', '#7fb2d6', '#f28482', '#8e5572', '#f4e285', '#b8a1d9', '#b5562b', '#3d5a99', '#f6c6c1', '#c99a2e', '#5c6b7a', '#f7a072', '#a05c7b', '#d6e5ee'];
let renderer = null;
const camera = new THREE.PerspectiveCamera(30, W / H, 0.01, 200);
camera.up.set(0, 0, 1);

function matPlane() {
  const c = document.createElement('canvas'); c.width = c.height = 500;
  const g = c.getContext('2d');
  g.fillStyle = '#2d5a4c'; g.fillRect(0, 0, 500, 500);
  g.strokeStyle = '#4c7a69'; g.lineWidth = 2;
  for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(i * 100, 0); g.lineTo(i * 100, 500); g.stroke(); g.beginPath(); g.moveTo(0, i * 100); g.lineTo(500, i * 100); g.stroke(); }
  g.strokeStyle = '#5e8b79'; g.lineWidth = 3; g.strokeRect(0, 0, 500, 500);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(36, 36);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ map: t, depthTest: false, depthWrite: false }));
  m.position.z = -0.02; m.renderOrder = -1;
  return m;
}

/**
 * Draws one card onto out (a 1200 x 630 canvas). paint: optional painted net ({ front, back,
 * bounds }) for designs with pictures; text: { title, sub, foot, noBrand }; u: how far into a pinch.
 */
export function renderCard(out, { design, paint = null, text = {}, u = 0.25 }) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
  }
  const folded = foldDesign(design);
  const S = folded.state;
  const ex = exploreStates(S, { symmetricOnly: true });
  const tab = design.tab ? design.net.length - 1 : -1;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#264d41');
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9b0a0', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(2, -3, 6); scene.add(sun);
  const sun2 = new THREE.DirectionalLight('#ffffff', 0.6); sun2.position.set(-2, 3, -5); scene.add(sun2);
  scene.add(matPlane());

  // part-way into a pinch, so the card shows paper moving rather than a flat shape
  const opt = allPinches(S).options.find((o) => o.symmetric);
  let tris;
  if (opt) {
    const r = pinchPose(S, opt, u, GAP);
    tris = r.tris.map((t, i) => t && t.map((p) => add3(p, r.offsets[i])));
  } else {
    const pos = flatPositions(S); tris = [];
    S.sectors.forEach((s) => s.forEach((p, layer) => { tris[p.leaf] = pos[p.leaf].map((q) => [q[0], q[1], (layer - (s.length - 1) / 2) * GAP]); }));
  }
  const colour = (i, side) => PALETTE[(ex.colours.map.get(`${i}${side}`) ?? 0) % PALETTE.length];
  // designs with pictures (the magic flexagon): map the painted net onto the leaves, as the viewer does
  const mk = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const tex = paint ? { bounds: paint.bounds, F: mk(paint.front), B: mk(paint.back) } : null;
  tris.forEach((t, i) => {
    if (!t || i === tab) return;
    const K = t.length;
    const pos = [];
    for (let f = 0; f < K - 2; f++) for (const p of [t[0], t[f + 1], t[f + 2]]) pos.push(...p);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const o = { roughness: 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
    const look = (side) => ({ color: colour(i, side) });
    if (tex) {
      const [x0, y0, x1, y1] = tex.bounds, P = design.net[i], uv = [];
      for (let f = 0; f < K - 2; f++) for (const vi of [0, f + 1, f + 2]) uv.push((P[vi][0] - x0) / (x1 - x0), (P[vi][1] - y0) / (y1 - y0));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    const mat = (side) => (tex ? { map: tex[side], color: '#ffffff' } : look(side));
    scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...o, ...mat('F'), side: THREE.FrontSide })));
    scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...o, ...mat('B'), side: THREE.BackSide })));
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3));
    scene.add(new THREE.LineLoop(eg, new THREE.LineBasicMaterial({ color: '#25292c', transparent: true, opacity: 0.5 })));
  });

  // frame the ring in the left part of the card (the label covers the right)
  const ringR = Math.max(...flatPositions(S).flat().map(([x, y]) => Math.hypot(x, y)));
  const c = new THREE.Vector3(0, 0, 0.2);
  const d = (ringR * 1.08) / Math.sin((camera.fov * Math.PI) / 360);
  const el = 1.0, az = -Math.PI / 2;
  camera.position.copy(c).add(new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)).multiplyScalar(d));
  camera.lookAt(c);
  camera.setViewOffset(W, H, 250, 0, W, H); // shifts the ring 250 px left of centre
  renderer.render(scene, camera);
  camera.clearViewOffset();

  // the label: a sheet of paper on the mat
  const g = out.getContext('2d');
  g.drawImage(renderer.domElement, 0, 0);
  const x0 = 700, y0 = 80, w = 440, h = 470;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 30; g.shadowOffsetY = 10;
  g.fillStyle = '#f8f9f6';
  g.beginPath(); g.roundRect(x0, y0, w, h, 10); g.fill();
  g.restore();
  const pad = 40;
  g.fillStyle = '#6a7075'; g.font = '500 26px "Alegreya Sans"'; g.textBaseline = 'alphabetic';
  if (!text.noBrand) g.fillText('Flexagon Lab', x0 + pad, y0 + pad + 22);
  // title, wrapped
  const title = text.title || design.name.replace(/\s*\(.*?\)\s*/g, '').replace(/, \d+ faces$/, '').trim();
  g.fillStyle = '#25292c';
  let size = 62;
  const lines = (sz) => { g.font = `700 ${sz}px Alegreya`; const words = title.split(' '); const L = []; let cur = ''; for (const wd of words) { const t = cur ? `${cur} ${wd}` : wd; if (g.measureText(t).width > w - 2 * pad && cur) { L.push(cur); cur = wd; } else cur = t; } L.push(cur); return L; };
  let L = lines(size);
  while ((L.length > 2 || L.some((l) => g.measureText(l).width > w - 2 * pad)) && size > 36) L = lines((size -= 4));
  let y = text.noBrand ? y0 + pad + size * 0.85 : y0 + pad + 22 + 26 + size;
  for (const l of L) { g.fillText(l, x0 + pad, y); y += size * 1.08; }
  y += 22 - size * 0.08;
  if (text.sub) { // a sentence instead of the face count
    g.font = '400 29px "Alegreya Sans"'; g.fillStyle = '#25292c';
    const words = text.sub.split(' '); let cur = '';
    for (const wd of words) { const t = cur ? `${cur} ${wd}` : wd; if (g.measureText(t).width > w - 2 * pad && cur) { g.fillText(cur, x0 + pad, y); y += 37; cur = wd; } else cur = t; }
    g.fillText(cur, x0 + pad, y);
  } else { // faces, as swatches of their colours
    const faceCols = [...new Set(ex.faces.map((f) => ex.colours.map.get(f[0])))];
    g.font = '400 29px "Alegreya Sans"'; g.fillStyle = '#25292c';
    g.fillText(`${ex.faces.length} faces, ${ex.nodes.length} states`, x0 + pad, y);
    y += 20;
    faceCols.slice(0, 11).forEach((cc, i) => {
      g.fillStyle = PALETTE[cc % PALETTE.length];
      g.beginPath(); g.roundRect(x0 + pad + i * 32, y, 25, 25, 3); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; g.stroke();
    });
  }
  g.font = '400 25px "Alegreya Sans"'; g.fillStyle = '#6a7075';
  g.fillText(text.foot || 'Fold it, flex it, print your own.', x0 + pad, y0 + h - pad);
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
  return out;
}

