// Paints a magic flexagon's net in the browser: every picture is drawn in the frame the viewer
// sees it in, then mapped onto each leaf's corner region (kite) with an affine transform and a
// clip, so the paint follows the paper exactly. See src/core/magic.js for the plan.
import { magicSlots, kitePlan } from '../src/core/magic.js';
import { foldMarks } from '../src/core/printnet.js';

export const MAGIC_PALETTE = ['#e4572e', '#2b3a67', '#f2a922', '#7fb2d6', '#f28482', '#8e5572'];
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const PIC = 600; // picture canvas size in pixels
const R = 1.05; // the picture canvas covers face-frame coordinates -R..R (ring radius 1)
const DISC = 0.5; // what shows at the centre: the six centre kites reach about this far

/** Default pictures: one list per face, in the order the faces come up. */
export const MAGIC_DEFAULTS = {
  magic: [['🙁', '🙂'], ['NO', 'YES'], ['🌙', '☀️']],
  // faces with three pictures come back to earlier ones along the way, so these are sets, not stories
  magic6: [['🐶', '🐱', '🐰'], ['♠️', '♥️', '♦️'], ['🙁', '🙂'], ['🍎', '🍌', '🍇'], ['NO', 'YES'], ['🌙', '☀️']],
};

const isEmoji = (s) => /\p{Extended_Pictographic}/u.test(s);
/** Splits "🎂 HAPPY BIRTHDAY" into a leading emoji and the words after it. */
export function parsePicture(str) {
  const t = String(str || '').trim();
  const m = t.match(/^((?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️)+)\s*(.*)$/u);
  if (m && isEmoji(m[1])) return { emoji: m[1], text: m[2] };
  return { emoji: '', text: t };
}
const inkFor = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum < 150 ? '#f8f9f6' : '#25292c';
};

/** One picture, drawn in the face frame (x right, y up, ring radius 1) on the face colour. */
export function drawPicture(spec, bg) {
  const c = document.createElement('canvas');
  c.width = c.height = PIC;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, PIC, PIC);
  const px = (u) => (u / (2 * R)) * PIC; // face units to pixels
  const cx = PIC / 2, cy = PIC / 2;
  if (spec.photo) { // cover the centre disc
    const img = spec.photo, r = px(DISC + 0.04);
    const s = Math.max((2 * r) / img.width, (2 * r) / img.height);
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 2 * Math.PI); g.clip();
    g.drawImage(img, cx - (img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
    g.restore();
    return c;
  }
  const { emoji, text } = parsePicture(spec.text);
  const ink = inkFor(bg);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
  const fitText = (str, maxW, maxH, weight = 800) => {
    // largest size where the words fit in maxW on one or two lines
    const words = str.split(/\s+/).filter(Boolean);
    for (let size = maxH; size > 8; size -= 2) {
      g.font = `${weight} ${size}px "Alegreya Sans", "Helvetica Neue", Arial, sans-serif`;
      if (g.measureText(str).width <= maxW) return { size, lines: [str] };
      if (words.length > 1 && size * 2.1 <= maxH * 1.25) {
        let best = null;
        for (let i = 1; i < words.length; i++) {
          const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
          const w = Math.max(g.measureText(a).width, g.measureText(b).width);
          if (w <= maxW && (!best || w < best.w)) best = { w, lines: [a, b] };
        }
        if (best) return { size, lines: best.lines };
      }
    }
    return { size: 10, lines: [str] };
  };
  const drawLines = (fit, y) => {
    g.font = `800 ${fit.size}px "Alegreya Sans", "Helvetica Neue", Arial, sans-serif`;
    const h = fit.size * 0.95;
    fit.lines.forEach((l, i) => g.fillText(l, cx, y + (i - (fit.lines.length - 1) / 2) * h));
  };
  if (emoji && text) {
    g.font = `${px(0.42)}px ${EMOJI_FONT}`;
    g.fillText(emoji, cx, cy - px(0.17));
    drawLines(fitText(text.toUpperCase() === text ? text : text, px(0.78), px(0.2)), cy + px(0.27));
  } else if (emoji) {
    g.font = `${px(0.7)}px ${EMOJI_FONT}`;
    g.fillText(emoji, cx, cy + px(0.03));
  } else if (text) {
    drawLines(fitText(text, px(0.9), px(0.42)), cy + px(0.02));
  }
  return c;
}

/** Affine map taking three source points to three destination points, as [a, b, c, d, e, f]. */
function affine(src, dst) {
  const [[x0, y0], [x1, y1], [x2, y2]] = src;
  const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  const solve = (v0, v1, v2) => {
    const p = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det;
    const q = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / det;
    return [p, q, v0 - p * x0 - q * y0];
  };
  const [a, cc, e] = solve(dst[0][0], dst[1][0], dst[2][0]);
  const [b, d, f] = solve(dst[0][1], dst[1][1], dst[2][1]);
  return [a, b, cc, d, e, f]; // canvas order: x' = a x + c y + e, y' = b x + d y + f
}

/**
 * Plans a magic design once (slots, kite plan, net bounds); paint() then repaints it for any
 * pictures. pictures[face][pic] = { text, photo }, colours[face] = '#rrggbb'.
 */
export function magicPainter(design) {
  const slots = magicSlots(design);
  if (slots.error) return { error: slots.error };
  const plan = kitePlan(slots);
  const net = design.net;
  const tab = design.tab ? net.length - 1 : -1;
  const all = net.flat();
  const minx = Math.min(...all.map((p) => p[0])) - 0.15, miny = Math.min(...all.map((p) => p[1])) - 0.15;
  const maxx = Math.max(...all.map((p) => p[0])) + 0.15, maxy = Math.max(...all.map((p) => p[1])) + 0.15;

  const marks = foldMarks(design);
  function paint(pictures, colours, { ppu = 256, outlines = true, labels = false } = {}) {
    const W = Math.round((maxx - minx) * ppu), H = Math.round((maxy - miny) * ppu);
    const toPx = ([x, y]) => [(x - minx) * ppu, H - (y - miny) * ppu];
    const pics = pictures.map((list, fi) => list.map((spec) => drawPicture(spec || {}, colours[fi])));
    const sheet = (which) => {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      net.forEach((P, i) => {
        const Q = P.map(toPx);
        const poly = (pts) => { g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
        const e = plan[`${i}${which}`];
        g.fillStyle = i === tab ? '#c9cdc6' : e ? colours[e.face] : '#eceee9';
        poly(Q); g.fill();
        if (!e || i === tab) return;
        const K = Q.length;
        const cen = Q.reduce((s, p) => [s[0] + p[0] / K, s[1] + p[1] / K], [0, 0]);
        e.kites.forEach((kite, k) => {
          if (!kite) return;
          const pic = pics[e.face]?.[kite.pic];
          if (!pic) return;
          const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          g.save();
          poly([Q[k], mid(Q[k], Q[(k + 1) % K]), cen, mid(Q[k], Q[(k + K - 1) % K])]);
          g.clip();
          // picture pixels -> face frame -> this leaf's place in the net
          const toNet = affine(kite.corners.slice(0, 3), Q.slice(0, 3));
          const s = (2 * R) / PIC;
          const [a, b, c2, d, e2, f] = toNet;
          // face = (px * s - R, R - py * s)
          g.setTransform(a * s, b * s, -c2 * s, -d * s, a * -R + c2 * R + e2, b * -R + d * R + f);
          g.drawImage(pic, 0, 0);
          g.restore();
        });
      });
      if (outlines) {
        g.strokeStyle = 'rgba(37,41,44,0.75)'; g.lineWidth = Math.max(1, ppu / 200);
        net.forEach((P) => { const Q = P.map(toPx); g.beginPath(); Q.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke(); });
      }
      if (labels && which === 'F') { // fold order on the front, as on the plain printed nets
        const r = ppu * 0.085;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `700 ${r * 1.2}px "Helvetica Neue", Arial, sans-serif`;
        marks.forEach((m) => {
          const A = net[m.hinge], B = net[m.hinge + 1];
          const shared = A.filter((p) => B.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6));
          if (shared.length < 2) return;
          const [x, y] = toPx([(shared[0][0] + shared[1][0]) / 2, (shared[0][1] + shared[1][1]) / 2]);
          g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI);
          g.fillStyle = m.valley ? '#ffffff' : '#25292c'; g.fill();
          g.lineWidth = Math.max(1, ppu / 150); g.strokeStyle = '#25292c'; g.stroke();
          g.fillStyle = m.valley ? '#25292c' : '#ffffff';
          g.fillText(String(m.step), x, y + r * 0.05);
        });
        const label = (i, text) => {
          const Q = net[i].map(toPx);
          const [x, y] = Q.reduce((s2, p) => [s2[0] + p[0] / Q.length, s2[1] + p[1] / Q.length], [0, 0]);
          g.font = `700 ${ppu * 0.11}px "Helvetica Neue", Arial, sans-serif`;
          g.lineWidth = ppu * 0.025; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeText(text, x, y);
          g.fillStyle = '#25292c'; g.fillText(text, x, y);
        };
        label(0, '#1');
        if (tab >= 0) label(tab, 'glue');
      }
      return c;
    };
    return { front: sheet('F'), back: sheet('B'), bounds: [minx, miny, minx + W / ppu, miny + H / ppu], width: W, height: H, ppu };
  }
  return { slots, plan, paint, faces: slots.faces.map((f) => f.arrangements.length) };
}
