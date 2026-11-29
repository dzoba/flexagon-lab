// Printable nets: SVG for the front and back of the strip, plus folding instructions.
//
// Pure string building (no DOM), so it runs in the browser and in node.
// Units are millimetres in the SVG; `edgeMm` sets the length of a unit leaf edge.

import { netHinges } from './strip.js';
import { simulateFolds } from './fold.js';
import { signedArea2, sub2, ptKey } from './geom.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Rotate the net so its long axis is horizontal (tries every edge direction, keeps the flattest). */
function orient(net) {
  let best = null;
  const dirs = new Set();
  for (const P of net) for (let i = 0; i < P.length; i++) {
    const d = sub2(P[(i + 1) % P.length], P[i]);
    dirs.add(Math.round(Math.atan2(d[1], d[0]) * 1e6) / 1e6);
  }
  for (const a of dirs) {
    const c = Math.cos(-a), s = Math.sin(-a);
    const pts = net.map((P) => P.map(([x, y]) => [x * c - y * s, x * s + y * c]));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const P of pts) for (const [x, y] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const w = maxX - minX, h = maxY - minY;
    const score = h / w; // prefer long and thin
    if (w >= h && (!best || score < best.score - 1e-9)) best = { score, pts, minX, minY, w, h };
  }
  if (!best) { // fallback: identity
    const pts = net.map((P) => P.map((p) => [...p]));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const P of pts) for (const [x, y] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    best = { pts, minX, minY, w: maxX - minX, h: maxY - minY };
  }
  return best;
}

/**
 * For each fold step: which hinge, and whether it is a valley or a mountain *as seen on the
 * front of the paper*. A fold that brings the front faces together is a valley.
 */
export function foldMarks(design) {
  const { frames, hinges } = simulateFolds(design);
  return design.steps.map((st, k) => {
    const h = hinges[st.hinge];
    const P = frames[k].pos[h.l1];
    const frontUp = signedArea2(P[0], P[1], P[2]) > 0;
    const goesUp = st.dir === 'over';
    return { step: k + 1, hinge: st.hinge, valley: frontUp === goesUp, tuck: st.tuck };
  });
}

/**
 * SVG of one side of the net.
 *   side      : 'front' | 'back' (the back is mirrored left-right, for double-sided printing)
 *   colours   : Map from "leafF"/"leafB" to a colour index (from exploreStates), optional
 *   palette   : array of CSS colours
 *   faceLabel : Map colour index -> label shown in each leaf (defaults to index+1)
 *   edgeMm    : length of a unit edge in millimetres
 *   labels    : false for a clean print — colours, cut and crease lines only (no numbers or text)
 */
export function netSVG(design, { side = 'front', colours = null, palette = [], seen = null, edgeMm = 30, title = '', labels = true } = {}) {
  if (!labels) title = '';
  const net = design.net;
  const N = net.length;
  const tab = design.tab ? N - 1 : -1;
  const { pts, minX, minY, w, h } = orient(net);
  const margin = 0.25;
  const W = (w + 2 * margin) * edgeMm, H = (h + 2 * margin) * edgeMm + (title ? 8 : 0);
  const mirror = side === 'back';
  const X = (x) => ((mirror ? (minX + w - x) : (x - minX)) + margin) * edgeMm;
  const Y = (y) => ((minY + h - y) + margin) * edgeMm + (title ? 8 : 0); // svg y grows downward
  const hinges = netHinges(net);
  const marks = foldMarks(design);
  const markOf = new Map(marks.map((m) => [m.hinge, m]));
  const font = Math.max(2.2, edgeMm * 0.16);
  // faces numbered 1..N in a stable order (colour groups that never show stay unnumbered)
  const faceNo = new Map();
  if (colours) [...new Set([...colours.values()])].filter((c) => !seen || seen.has(c)).sort((a, b) => a - b).forEach((c, i) => faceNo.set(c, i + 1));
  // label anchor: the incentre, sized by the inradius, so labels fit thin leaves
  const incircle = (P) => {
    let per = 0, cx = 0, cy = 0, area = 0;
    for (let k = 0; k < P.length; k++) {
      const a = P[k], b = P[(k + 1) % P.length], c = P[(k + P.length - 1) % P.length];
      const opp = Math.hypot(b[0] - c[0], b[1] - c[1]); // weight vertex by the opposite side (exact for triangles)
      per += Math.hypot(b[0] - a[0], b[1] - a[1]);
      area += a[0] * b[1] - b[0] * a[1];
      cx += a[0] * opp; cy += a[1] * opp;
    }
    const wsum = P.reduce((t, a, k) => t + Math.hypot(P[(k + 1) % P.length][0] - P[(k + P.length - 1) % P.length][0], P[(k + 1) % P.length][1] - P[(k + P.length - 1) % P.length][1]), 0);
    const centre = P.length === 3 ? [cx / wsum, cy / wsum] : [P.reduce((t, p) => t + p[0], 0) / P.length, P.reduce((t, p) => t + p[1], 0) / P.length];
    return { centre, r: Math.abs(area) / per };
  };
  const minInr = Math.min(...pts.map((P) => incircle(P).r)) * edgeMm;
  const circleR = Math.min(font * 0.62, minInr * 0.55);

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(2)}mm" height="${H.toFixed(2)}mm" viewBox="0 0 ${W.toFixed(3)} ${H.toFixed(3)}">`);
  out.push(`<rect width="100%" height="100%" fill="white"/>`);
  if (title) out.push(`<text x="${(margin * edgeMm).toFixed(2)}" y="6" font-family="Helvetica, Arial, sans-serif" font-size="4" fill="#333">${esc(title)} — ${side}${mirror ? ' (mirrored: print on the back of the sheet)' : ''}</text>`);

  // leaves
  pts.forEach((P, i) => {
    const key = `${i}${side === 'front' ? 'F' : 'B'}`;
    let fill = '#ffffff', label = '';
    if (i === tab) { fill = '#e4e0d8'; label = side === 'front' ? 'glue' : ''; }
    else if (colours && colours.has(key) && (!seen || seen.has(colours.get(key)))) {
      const c = colours.get(key);
      fill = palette[c % palette.length] || '#ddd';
      label = String(faceNo.get(c) ?? '');
    }
    const d = P.map(([x, y], k) => `${k ? 'L' : 'M'}${X(x).toFixed(3)},${Y(y).toFixed(3)}`).join('') + 'Z';
    out.push(`<path d="${d}" fill="${fill}" fill-opacity="0.85" stroke="none"/>`);
    const { centre: [cx, cy], r: inr } = incircle(P);
    const f = Math.min(font, inr * edgeMm * 1.1);
    if (labels && label) out.push(`<text x="${X(cx).toFixed(2)}" y="${(Y(cy) + f * 0.2).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${f.toFixed(2)}" fill="#1d1a17" fill-opacity="0.8">${esc(label)}</text>`);
    if (labels && i !== tab) out.push(`<text x="${X(cx).toFixed(2)}" y="${(Y(cy) + f * 0.75).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${(f * 0.38).toFixed(2)}" fill="#1d1a17" fill-opacity="0.55">#${i + 1}</text>`);
  });

  // edges: hinge edges are creases, everything else is a cut line
  const hingeKey = new Set(hinges.map((hh) => [ptKey(net[hh.l1][hh.v1[0]]), ptKey(net[hh.l1][hh.v1[1]])].sort().join('|')));
  const drawn = new Set();
  pts.forEach((P, i) => {
    for (let k = 0; k < P.length; k++) {
      const a = net[i][k], b = net[i][(k + 1) % P.length];
      const key = [ptKey(a), ptKey(b)].sort().join('|');
      if (drawn.has(key)) continue;
      drawn.add(key);
      const pa = P[k], pb = P[(k + 1) % P.length];
      const line = `x1="${X(pa[0]).toFixed(3)}" y1="${Y(pa[1]).toFixed(3)}" x2="${X(pb[0]).toFixed(3)}" y2="${Y(pb[1]).toFixed(3)}"`;
      if (hingeKey.has(key)) out.push(`<line ${line} stroke="#555" stroke-width="0.25" stroke-dasharray="1.2 1"/>`);
      else out.push(`<line ${line} stroke="#111" stroke-width="0.35"/>`);
    }
  });

  // fold-step marks at the hinges that are folded during construction
  hinges.forEach((hh, idx) => {
    const m = markOf.get(idx);
    if (!m || !labels) return;
    const P = pts[hh.l1];
    const a = P[hh.v1[0]], b = P[hh.v1[1]];
    const mx = (X(a[0]) + X(b[0])) / 2, my = (Y(a[1]) + Y(b[1])) / 2;
    const valley = side === 'front' ? m.valley : !m.valley; // flipping the paper swaps them
    const r = circleR;
    out.push(`<circle cx="${mx.toFixed(2)}" cy="${my.toFixed(2)}" r="${r.toFixed(2)}" fill="${valley ? '#ffffff' : '#1d1a17'}" stroke="#1d1a17" stroke-width="0.3"/>`);
    out.push(`<text x="${mx.toFixed(2)}" y="${(my + r * 0.42).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${(r * 1.15).toFixed(2)}" fill="${valley ? '#1d1a17' : '#ffffff'}">${m.step}</text>`);
  });
  out.push('</svg>');
  return out.join('\n');
}

/** Plain-language folding steps, matching the numbered marks on the net. */
export function foldInstructions(design) {
  const marks = foldMarks(design);
  const lines = [
    'Cut out the strip along the solid lines. Crease every dashed line firmly in both directions before folding.',
    'Numbered circles mark the folds, in order. White circle = valley fold (the front faces come together); black circle = mountain fold, as seen on the front side.',
  ];
  marks.forEach((m, k) => {
    const st = design.steps[k];
    let s = `${m.step}. Fold at circle ${m.step} (${m.valley ? 'valley' : 'mountain'} on the front side)`;
    if (st.label) s += ` — ${st.label}`;
    if (m.tuck !== undefined) s += `. Lift the first ${m.tuck + 1} ${m.tuck ? 'leaves' : 'leaf'} (#1${m.tuck ? `–#${m.tuck + 1}` : ''}) and slide the folded part underneath ${m.tuck ? 'them' : 'it'}`;
    lines.push(s + '.');
  });
  if (design.tab) lines.push(`${marks.length + 1}. Glue the grey tab face-to-face onto leaf #1. The flexagon is done: pinch it to flex.`);
  return lines;
}
