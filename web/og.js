// Link preview cards (Open Graph images, 1200 × 630): the flexagon part-way through a pinch on the
// cutting mat, with a paper label giving its name and faces.
//   /og.html?design=hexagram          one preset
//   /og.html?all&server=http://localhost:5299   every card, posted to scripts/frame-server.mjs
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import { PRESETS } from '../src/core/presets.js';
import { magicPainter, MAGIC_DEFAULTS } from './magic-paint.js';
import { renderCard, PALETTE } from './card.js';

const params = new URLSearchParams(location.search);
const SERVER = params.get('server') || 'http://localhost:5299';

/** Renders one preset's card and returns it as a PNG blob. */
function card(key, text = {}) {
  const design = PRESETS[key]();
  let paint = null;
  if (design.magic) { // the magic flexagons show their default pictures
    const painter = magicPainter(design);
    const defaults = MAGIC_DEFAULTS[key] || [];
    const pictures = painter.faces.map((n, fi) => Array.from({ length: n }, (_, pi) => ({ text: defaults[fi]?.[pi] || '' })));
    const colours = painter.slots.faces.map((f) => PALETTE[f.colour % PALETTE.length]);
    paint = painter.paint(pictures, colours, { ppu: 256 });
  }
  const out = renderCard(document.getElementById('out'), { design, paint, text, u: +(params.get('u') ?? 0.25) });
  return new Promise((r) => out.toBlob(r, 'image/png'));
}

const status = (t) => { document.getElementById('status').textContent = t; };
await document.fonts.load('700 62px Alegreya');
await document.fonts.load('400 28px "Alegreya Sans"');
await document.fonts.load('500 26px "Alegreya Sans"');
// cards that are not one preset: the site itself, and the fallback for lab designs whose link
// was made without a saved card (old s/?g= links)
const SPECIAL = {
  site: ['hexahexaflexagon', { title: 'Flexagon Lab', noBrand: true, sub: 'Fold paper flexagons, flex them to find their hidden faces, and invent new ones.', foot: 'Print your own and fold it.' }],
  lab: ['hexagram', { title: 'A flexagon made in the lab', sub: 'Someone invented this one in Flexagon Lab. Open it to fold it and flex it.', foot: 'Print your own and fold it.' }],
};
const EXTRA = {
  magic: { title: 'Make a magic flexagon', sub: 'Each face changes its picture the next time it comes round. Put your own pictures on it.', foot: 'Print it and fold it.' },
  magic6: { title: 'Make a magic flexagon', sub: 'Six faces and fifteen pictures. Put your own pictures on it.', foot: 'Print it and fold it.' },
};
const render = (k) => (SPECIAL[k] ? card(...SPECIAL[k]) : card(k, EXTRA[k]));
if (params.has('all')) {
  const keys = [...Object.keys(SPECIAL), ...Object.keys(PRESETS)];
  for (const k of keys) {
    status(`Rendering ${k}…`);
    const blob = await render(k);
    await fetch(`${SERVER}/frame?name=${k}`, { method: 'POST', body: new Blob([blob], { type: 'text/plain' }) }); // text/plain avoids a CORS preflight
  }
  await fetch(`${SERVER}/done`, { method: 'POST', body: keys.join(',') });
  status(`Done: ${keys.length} cards.`);
} else {
  await render(params.get('design') || 'site');
  status('Rendered (preview only).');
}
