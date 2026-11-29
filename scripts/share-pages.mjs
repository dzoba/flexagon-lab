// Writes the small static pages that shared links point at. Link previews (Twitter, iMessage,
// Slack, ...) read Open Graph tags without running JavaScript, so each shareable thing needs its
// own HTML file naming its own card image. Each page then sends the visitor on to the app.
//   web/public/d/<preset>/index.html   a preset, card og/<preset>.jpg
//   web/public/s/index.html            a lab design (?g=<share code>), card og/lab.jpg
// Cards are rendered by web/og.html?all (see README). Usage: npm run share-pages
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { PRESETS } from '../src/core/presets.js';
import { foldDesign } from '../src/core/fold.js';
import { exploreStates } from '../src/core/explore.js';

export const SITE = 'https://flexagon-lab.web.app/';
// pages are also published on the old GitHub Pages address, which forwards to the same path here
const FORWARD = `<script>if (/github\\.io$/.test(location.hostname)) location.replace('https://flexagon-lab.web.app' + location.pathname.replace(/^\\/flexagon-lab/, '') + location.search + location.hash);</script>`;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page({ title, description, image, url, go }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Flexagon Lab" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  ${FORWARD}
  <script>location.replace(${go});</script>
  <style>body { font-family: Georgia, serif; background: #2d5a4c; color: #f8f9f6; padding: 40px; } a { color: #e5cf73; }</style>
</head>
<body>
  <p>Opening <a id="go" href="../">${esc(title)}</a>…</p>
  <script>document.getElementById('go').href = ${go};</script>
</body>
</html>
`;
}

for (const [key, make] of Object.entries(PRESETS)) {
  const d = make();
  const name = d.name.replace(/\s*\(.*?\)\s*/g, '').trim();
  const ex = exploreStates(foldDesign(d).state, { symmetricOnly: true });
  if (!existsSync(`web/public/og/${key}.jpg`)) console.warn(`no card for ${key}: render web/og.html?all first`);
  mkdirSync(`web/public/d/${key}`, { recursive: true });
  writeFileSync(`web/public/d/${key}/index.html`, page({
    title: `${name} · Flexagon Lab`,
    description: `A paper flexagon with ${ex.faces.length} faces. Watch it fold, flex it to find every face, then print your own.`,
    image: `${SITE}og/${key}.jpg`,
    url: `${SITE}d/${key}/`,
    go: `${JSON.stringify(`../../?design=${key}`)} + location.search.replace(/^\\?/, '&') + location.hash`,
  }));
}
mkdirSync('web/public/s', { recursive: true });
writeFileSync('web/public/s/index.html', page({
  title: 'A flexagon made in Flexagon Lab',
  description: 'Someone invented this paper flexagon in the lab. Open it to watch it fold, flex it, and print your own.',
  image: `${SITE}og/lab.jpg`,
  url: `${SITE}s/`,
  go: "'../' + location.search + location.hash",
}));
console.log(`wrote ${Object.keys(PRESETS).length} preset pages and the lab page`);

writeFileSync('web/public/404.html', `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Not found · Flexagon Lab</title>
  ${FORWARD}
  <style>body { font-family: Georgia, serif; background: #2d5a4c; color: #f8f9f6; padding: 40px; } a { color: #e5cf73; }</style>
</head>
<body><p>There is nothing at this address. <a href="/">Go to Flexagon Lab</a>.</p></body>
</html>
`);
