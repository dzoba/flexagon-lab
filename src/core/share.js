// Share codes: a generated design packed into a short URL-safe string, so a link can carry it.
//
// The code holds the recipe, not the coordinates: the paper shape, one period of strip choices
// and the fold steps. decodeDesign rebuilds the strip with walkStrip, which is deterministic, so the
// net comes out identical. Format (version 1), fields joined by '.':
//   1 . shape . centre . period . steps
//   period: one token per leaf, edge letter (c = ccw, w = cw, o = outer) + outer index + 'f' if folded
//   steps : hinge + 'o'/'u' (over/under) + optional 't' + tuck depth, joined by '_'
import { SHAPES, triangleFromAngles, walkStrip } from './generate.js';

const EDGE = { ccw: 'c', cw: 'w', outer: 'o' };
const EDGE_BACK = { c: 'ccw', w: 'cw', o: 'outer' };

/** Returns a share code for a generated design, or null if the design was not generated. */
export function encodeDesign(design) {
  const g = design.generated;
  if (!g || !g.period || typeof g.shape !== 'string') return null;
  const period = g.period.map((c) => `${EDGE[c.edge]}${c.outer || 0}${c.fold ? 'f' : ''}`).join('');
  const steps = design.steps.map((s) => `${s.hinge}${s.dir === 'over' ? 'o' : 'u'}${s.tuck !== undefined ? `t${s.tuck}` : ''}`).join('_');
  return ['1', g.shape, g.centre, period, steps].join('.');
}

/** Rebuilds a design from a share code. Returns { design } or { error }. */
export function decodeDesign(code) {
  const parts = String(code).split('.');
  if (parts.length !== 5 || parts[0] !== '1') return { error: 'This link is not a flexagon share code this version understands.' };
  const [, shape, centreS, periodS, stepsS] = parts;
  const spec = SHAPES[shape];
  if (!spec) return { error: `Unknown paper shape "${shape}".` };
  const ci0 = +centreS;
  if (!Number.isInteger(ci0) || ci0 < 0 || ci0 >= spec.angles.length) return { error: 'Bad centre corner in the link.' };
  const toks = periodS.match(/[cwo]\d+f?/g) || [];
  if (!toks.length || toks.join('') !== periodS) return { error: 'Bad strip pattern in the link.' };
  const period = toks.map((t) => ({ edge: EDGE_BACK[t[0]], outer: parseInt(t.slice(1), 10), fold: t.endsWith('f') }));
  const steps = [];
  for (const t of stepsS ? stepsS.split('_') : []) {
    const m = t.match(/^(\d+)([ou])(?:t(\d+))?$/);
    if (!m) return { error: 'Bad fold steps in the link.' };
    const s = { hinge: +m[1], dir: m[2] === 'o' ? 'over' : 'under' };
    if (m[3] !== undefined) s.tuck = +m[3];
    steps.push(s);
  }
  const n = Math.round(360 / spec.angles[ci0]);
  const reps = n % 2 === 0 ? n / 2 : n;
  const choices = [];
  for (let r = 0; r < reps; r++) choices.push(...period.map((c) => ({ ...c })));
  const tri0 = spec.poly ? spec.poly.map((p) => [...p]) : triangleFromAngles(spec.angles);
  const walk = walkStrip(tri0, ci0, choices);
  if (!walk) return { error: 'The strip in this link does not lay out.' };
  const P = period.length;
  return {
    design: {
      name: `Shared ${spec.label.replace(/\s*\(.*?\)/g, '').toLowerCase()} flexagon`,
      blurb: `Someone made this in the lab and shared it: ${n}-sector ring, ${P * reps} leaves, a ${P}-leaf pattern repeated ${reps}×.`,
      net: walk.net,
      steps,
      tab: true,
      generated: { shape, leaves: P, n, advance: n / reps, centre: ci0, period },
    },
  };
}
