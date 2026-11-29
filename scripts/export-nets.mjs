// Write printable SVG nets (front + back) and folding steps for every preset into ./nets
// Usage: node scripts/export-nets.mjs [edge length in mm, default 30]
import { writeFileSync, mkdirSync } from 'node:fs';
import { PRESETS } from '../src/core/presets.js';
import { foldDesign } from '../src/core/fold.js';
import { exploreStates } from '../src/core/explore.js';
import { netSVG, foldInstructions } from '../src/core/printnet.js';

// card-stock colours, chosen to stand out against the green mat (no greens or teals)
const PALETTE = ['#e4572e', '#2b3a67', '#f2a922', '#7fb2d6', '#f28482', '#8e5572', '#f4e285', '#b8a1d9', '#b5562b', '#3d5a99', '#f6c6c1', '#c99a2e', '#5c6b7a', '#f7a072', '#a05c7b', '#d6e5ee'];
const edgeMm = +(process.argv[2] || 30);
mkdirSync('nets', { recursive: true });
for (const [key, make] of Object.entries(PRESETS)) {
  const d = make();
  const ex = exploreStates(foldDesign(d).state, { symmetricOnly: true });
  const seen = new Set(ex.faces.flatMap((f) => f.map((s) => ex.colours.map.get(s))));
  for (const side of ['front', 'back']) {
    writeFileSync(`nets/${key}-${side}.svg`, netSVG(d, { side, colours: ex.colours.map, palette: PALETTE, seen, edgeMm, title: d.name }));
    writeFileSync(`nets/${key}-${side}-clean.svg`, netSVG(d, { side, colours: ex.colours.map, palette: PALETTE, seen, edgeMm, labels: false }));
  }
  writeFileSync(`nets/${key}-steps.txt`, `${d.name}\n${d.blurb || ''}\n\n${foldInstructions(d).join('\n')}\n`);
  console.log(`nets/${key}-{front,back}.svg`);
}
