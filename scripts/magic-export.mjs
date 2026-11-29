// Export the data needed to paint a "magic" flexagon: one where each face shows a different
// picture the second time it comes round.
//
// Follows the physical flex sequence (pinch from the front each time, turning over only when the
// front won't pinch) and records, for every face, the arrangements it appears in, in the frame
// the viewer actually sees (counter-clockwise from the viewer's side). For each leaf side it
// records its corners' positions in each arrangement, so a painter can map net pixels to pictures.
//
// Usage: node scripts/magic-export.mjs <design> <out.json>
import { writeFileSync } from 'node:fs';
import { PRESETS } from '../src/core/presets.js';
import { foldDesign } from '../src/core/fold.js';
import { exploreStates } from '../src/core/explore.js';
import { allPinches } from '../src/core/pinch.js';
import { flatPositions, frontUp, turnOver, stateKey } from '../src/core/flatstate.js';

const key = process.argv[2] || 'trihexaflexagon';
const out = process.argv[3] || 'magic.json';
const design = PRESETS[key]();
const folded = foldDesign(design);
const ex = exploreStates(folded.state, { symmetricOnly: true });
const colourOf = (side) => ex.colours.map.get(side);

/** What the viewer sees on the top of state S: per sector, the leaf side and its 2D corner positions. */
function view(S) {
  const pos = flatPositions(S);
  return S.sectors.map((s) => {
    const p = s[s.length - 1];
    return { side: `${p.leaf}${frontUp(S, p) ? 'F' : 'B'}`, leaf: p.leaf, centre: p.vC, corners: pos[p.leaf] };
  });
}
const arrKey = (v) => {
  const seq = v.map((x) => `${x.side}@${x.centre}`);
  let best = null;
  for (let r = 0; r < seq.length; r++) { const k = [...seq.slice(r), ...seq.slice(0, r)].join(' '); if (!best || k < best) best = k; }
  return best;
};

// walk: record top and (turned over) bottom views of each physical state
let S = folded.state;
const steps = []; // human-readable route
const appearances = new Map(); // colour -> [{ arrKey, view, when }]
const record = (S, label) => {
  for (const [side, V] of [['top', view(S)], ['bottom', view(turnOver(S))]]) {
    const c = colourOf(V[0].side);
    if (!appearances.has(c)) appearances.set(c, []);
    const k = arrKey(V);
    if (!appearances.get(c).some((a) => a.key === k)) appearances.get(c).push({ key: k, view: V, when: `${label}, ${side}` });
  }
};
record(S, 'start');
const seen = new Set([stateKey(S, false)]);
for (let i = 1; i <= 12; i++) {
  let opts = allPinches(S).options.filter((o) => o.symmetric);
  let move = 'pinch';
  if (!opts.length) { S = turnOver(S); opts = allPinches(S).options.filter((o) => o.symmetric); move = 'turn over, then pinch'; }
  if (!opts.length) break;
  S = opts[0].next;
  steps.push(move);
  record(S, `after ${i} flex${i > 1 ? 'es' : ''} (${steps.join(', ')})`);
  const k = stateKey(S, false);
  if (seen.has(k)) break;
  seen.add(k);
}

const faces = [...appearances.entries()].map(([colour, list]) => ({ colour, arrangements: list.map((a) => ({ when: a.when, view: a.view })) }));
writeFileSync(out, JSON.stringify({ design: key, net: design.net, tab: design.tab, steps, faces }, null, 1));
for (const f of faces) console.log(`colour ${f.colour}: ${f.arrangements.length} arrangements:`, f.arrangements.map((a) => a.when).join(' | '));
