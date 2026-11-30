// The site's Firebase project, reached through the Firestore REST API (no SDK).
// firestore.rules decide what this public key can do: add usage events, and add or read
// shared magic flexagons by their id. Nothing can be listed, changed or deleted from the web.
export const PROJECT = 'flexagon-lab';
export const API_KEY = 'AIzaSyCEc5Qs1SS9LT7ETpiUuh_gcNxgExtGQIk';
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/** Writes a new document (fails if the id exists), stamping field t with the server's time. */
export async function createDoc(collection, id, strings, { keepalive = false } = {}) {
  const fields = {};
  for (const [k, v] of Object.entries(strings)) fields[k] = { stringValue: v };
  const res = await fetch(`${DOCS}:commit?key=${API_KEY}`, {
    method: 'POST',
    keepalive,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
      update: { name: `projects/${PROJECT}/databases/(default)/documents/${collection}/${id}`, fields },
      updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    }] }),
  });
  if (!res.ok) throw new Error(`save failed (${res.status})`);
}

/** Reads one document's string fields, or null if there is none with that id. */
export async function getDoc(collection, id) {
  const res = await fetch(`${DOCS}/${collection}/${encodeURIComponent(id)}?key=${API_KEY}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`load failed (${res.status})`);
  const out = {};
  for (const [k, v] of Object.entries((await res.json()).fields || {})) if (typeof v.stringValue === 'string') out[k] = v.stringValue;
  return out;
}

/** A random id that is hard to guess: 20 characters from 62, about 119 bits. */
export function randomId(n = 20) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => abc[b % 62]).join('');
}
