// Usage summary for Flexagon Lab, read from the events the site writes to Firestore.
// Uses your own Google credentials (gcloud), so only someone with access to the project can run it.
// Usage: npm run stats [-- days]      (default: the last 7 days)
import { execSync } from 'node:child_process';

const PROJECT = 'flexagon-lab';
const days = +(process.argv[2] || 7);
const since = new Date(Date.now() - days * 86400e3).toISOString();
const token = execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();

async function fetchEvents() {
  const out = [];
  let after = null;
  for (;;) {
    const query = {
      structuredQuery: {
        from: [{ collectionId: 'events' }],
        where: { fieldFilter: { field: { fieldPath: 't' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: since } } },
        orderBy: [{ field: { fieldPath: 't' } }],
        limit: 5000,
        ...(after ? { startAt: { values: [{ timestampValue: after }], before: false } } : {}),
      },
    };
    const res = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT },
      body: JSON.stringify(query),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const rows = (await res.json()).filter((r) => r.document).map((r) => {
      const f = r.document.fields;
      const v = (k) => f[k]?.stringValue;
      return { name: v('name'), design: v('design'), via: v('via'), screen: v('screen'), s: v('s'), t: f.t?.timestampValue };
    });
    out.push(...rows);
    if (rows.length < 5000) break;
    after = rows[rows.length - 1].t;
  }
  return out;
}

const ev = await fetchEvents();
const count = (rows, key) => {
  const m = new Map();
  for (const r of rows) { const k = typeof key === 'function' ? key(r) : r[key]; if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
const table = (title, rows) => {
  console.log(`\n${title}`);
  if (!rows.length) { console.log('  (none)'); return; }
  const w = Math.max(...rows.map(([k]) => String(k).length));
  for (const [k, n] of rows) console.log(`  ${String(k).padEnd(w)}  ${n}`);
};

const visits = ev.filter((e) => e.name === 'arrive');
const sessions = new Set(ev.map((e) => e.s));
console.log(`Flexagon Lab, last ${days} day${days === 1 ? '' : 's'}: ${visits.length} visits, ${ev.length} events`);
table('Visits per day', count(visits, (e) => e.t.slice(0, 10)).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
table('How they arrived', count(visits, 'via'));
table('Screen', count(visits, 'screen'));
table('What they did (events)', count(ev.filter((e) => e.name !== 'arrive'), 'name'));
// share of visits that did each thing at least once
const did = (name) => new Set(ev.filter((e) => e.name === name).map((e) => e.s)).size;
const pct = (n) => (visits.length ? `${Math.round((100 * n) / visits.length)}%` : '-');
table('Visits that…', [
  ['opened the magic maker', did('magic_open')], ['edited a magic picture', did('magic_edit')], ['added a photo', did('magic_photo')],
  ['played the trick', did('trick')], ['printed', did('print')], ['shared', did('share')], ['shared photos', did('photo_share')], ['searched the lab', did('lab_search')],
  ['pinched by hand', did('pinch')], ['picked another design', did('design')],
].map(([k, n]) => [`${k}`, `${n} (${pct(n)})`]));
table('Designs picked', count(ev.filter((e) => e.name === 'design'), 'design'));
table('Printed', count(ev.filter((e) => e.name === 'print'), 'design'));
console.log(`\n${sessions.size} distinct page loads sent events.`);
