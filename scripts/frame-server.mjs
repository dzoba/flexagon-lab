// Receives PNG frames from web/record.html and writes them to a folder.
// Usage: node scripts/frame-server.mjs <outDir> [port]
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2];
const port = +(process.argv[3] || 5299);
if (!outDir) { console.error('usage: frame-server.mjs <outDir> [port]'); process.exit(1); }
rmSync(outDir, { recursive: true, force: true }); // never mix frames from an earlier run
mkdirSync(outDir, { recursive: true });

createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (url.pathname === '/frame') {
      const name = url.searchParams.get('name'); // named images (link preview cards) instead of numbered frames
      const file = name && /^[\w-]+$/.test(name) ? `${name}.png` : `frame_${String(+url.searchParams.get('i')).padStart(5, '0')}.png`;
      writeFileSync(join(outDir, file), Buffer.concat(chunks));
      res.end('ok');
    } else if (url.pathname === '/done') {
      writeFileSync(join(outDir, 'DONE'), Buffer.concat(chunks));
      res.end('ok');
      console.log('DONE', Buffer.concat(chunks).toString());
      setTimeout(() => process.exit(0), 100);
    } else { res.statusCode = 404; res.end(); }
  });
}).listen(port, () => console.log(`frame server on ${port}, writing to ${outDir}`));
