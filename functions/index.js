// Shared designs with their own link previews.
//   /x/<id>      a small page whose Open Graph tags describe that design, which forwards to the app
//   /x/<id>.jpg  its preview card, drawn in the sharer's browser when they pressed Share
// Both read shares/<id> in Firestore (written by the site, see firestore.rules). Hosting sends
// /x/** here (firebase.json) and its CDN caches the answers.
import { onRequest } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp();
const db = getFirestore();
const SITE = 'https://flexagon-lab.web.app';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Where the link opens in the app, and what its preview says. */
function describe(id, doc) {
  const k = /^[a-z0-9]{1,24}$/.test(doc.k || '') ? doc.k : null;
  if (k === 'generated' && typeof doc.g === 'string') {
    return {
      go: `/?g=${encodeURIComponent(doc.g)}`,
      title: 'A flexagon made in the lab',
      text: 'Someone invented this flexagon in Flexagon Lab. Open it to watch it fold, flex it, and print your own.',
    };
  }
  if (k) {
    const photos = Object.keys(doc).some((f) => /^p\d+$/.test(f));
    return {
      go: `/?design=${k}&p=${id}`,
      title: k === 'magic6' ? 'A magic hexahexaflexagon' : 'A magic flexagon',
      text: `Each face changes its picture the next time it comes round. Open it to see the trick${photos ? ' with these photos' : ''}, then print it and fold it.`,
    };
  }
  return null;
}

function page({ id, go, title, text }) {
  const url = `${SITE}/x/${id}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} · Flexagon Lab</title>
<meta name="description" content="${esc(text)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Flexagon Lab" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(text)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${url}.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(text)}" />
<meta name="twitter:image" content="${url}.jpg" />
<link rel="canonical" href="${url}" />
<script>location.replace(${JSON.stringify(go)} + location.hash);</script>
</head>
<body><p><a href="${esc(go)}">Open ${esc(title.toLowerCase())} in Flexagon Lab</a></p></body>
</html>`;
}

export const share = onRequest({ region: 'us-central1', memory: '256MiB', maxInstances: 5 }, async (req, res) => {
  const m = req.path.match(/^\/x\/([A-Za-z0-9]{16,32})(\.jpg)?\/?$/);
  const snap = m ? await db.collection('shares').doc(m[1]).get() : null;
  const doc = snap?.exists ? snap.data() : null;
  if (m?.[2]) { // the card
    const card = typeof doc?.card === 'string' && doc.card.startsWith('data:image/jpeg;base64,') ? doc.card : null;
    if (!card) { res.redirect(302, `${SITE}/og/lab.jpg`); return; }
    res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400').type('image/jpeg').send(Buffer.from(card.slice(card.indexOf(',') + 1), 'base64'));
    return;
  }
  const d = doc && describe(m[1], doc);
  if (!d) {
    res.status(404).set('Cache-Control', 'public, max-age=300').type('html')
      .send(`<!doctype html><meta charset="utf-8"><title>Flexagon Lab</title><script>location.replace('/')</script><p>This link does not lead to a design any more. <a href="/">Open Flexagon Lab</a></p>`);
    return;
  }
  // shares never change, so the page can be cached; a deleted share falls out within a day
  res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400').type('html').send(page({ id: m[1], ...d }));
});
