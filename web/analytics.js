// Usage events. track() names what happened (no personal data: which button, which design, how
// the visitor arrived) and the sink writes it to Firestore in the site's own Firebase project.
// No cookies, nothing stored on the device; the session id is random per page load. Events are
// only sent from the live site, and not at all when the browser asks not to be tracked.
const queue = [];
let sink = null;
export function track(name, props = {}) {
  const e = { name, ...props };
  if (sink) sink(e);
  else if (queue.length < 50) queue.push(e);
}
export function setSink(fn) {
  sink = fn;
  for (const e of queue.splice(0)) fn(e);
}
// buttons whose clicks are worth counting, by id
const CLICKS = {
  foldAll: 'watch_fold', skip: 'skip_fold', tour: 'tour', share: 'share', magicCta: 'magic_open',
  playTrick: 'trick', printNet: 'print', svgFront: 'svg', svgBack: 'svg', search: 'lab_search',
  generate: 'lab_try', turnOver: 'turn_over', magicReset: 'magic_reset',
};
/** Counts clicks on the buttons above, design picks and lab results; design() names what is shown. */
export function watchClicks(design) {
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (CLICKS[b.id]) track(CLICKS[b.id], { design: design() });
    else if (b.closest('#designList')) setTimeout(() => track('design', { design: design() }));
    else if (b.closest('#results')) setTimeout(() => track('lab_load'));
    else if (b.closest('#flexButtons')) track('pinch', { design: design() });
  }, true);
}

// ---------- the Firestore sink ----------
const PROJECT = 'flexagon-lab';
const API_KEY = 'AIzaSyCEc5Qs1SS9LT7ETpiUuh_gcNxgExtGQIk'; // a public web key; firestore.rules limit it to adding events
const LIVE = /(^|\.)flexagon-lab\.(web\.app|firebaseapp\.com)$/.test(location.hostname);
const OPTED_OUT = navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true;
const SESSION = Math.random().toString(36).slice(2, 12);
let sent = 0;
function firestoreSink(e) {
  if (sent++ >= 40) return; // plenty for one visit
  const str = (v) => ({ stringValue: String(v).slice(0, 24) });
  const fields = { name: str(e.name), s: { stringValue: SESSION } };
  for (const k of ['design', 'via', 'screen']) if (e[k] !== undefined && e[k] !== null) fields[k] = str(e[k]);
  const id = `${SESSION}-${sent}`;
  const doc = `projects/${PROJECT}/databases/(default)/documents/events/${id}`;
  fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:commit?key=${API_KEY}`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ update: { name: doc, fields }, updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] }),
  }).catch(() => {});
}
if ((LIVE || new URLSearchParams(location.search).has('analytics-test')) && !OPTED_OUT) setSink(firestoreSink);
