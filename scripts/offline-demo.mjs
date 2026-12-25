import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
// Only serve bundled assets. Never use request paths as filesystem paths.
const files = new Map();
function index(dir, prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    const url = prefix + '/' + entry.name;
    if (entry.isDirectory()) index(path, url);
    if (entry.isFile() && types[extname(path)]) files.set(url, path);
  }
}
index(fileURLToPath(new URL('../site/', import.meta.url)));
files.set('/', files.get('/index.html'));
files.set('/deck', files.get('/deck.html'));

const origin = 'http://localhost:5251';
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self' data: blob: 'unsafe-inline'; connect-src 'self' data: blob:");
  const url = req.url.split('?')[0];
  if (url === '/deck/') return res.writeHead(302, { Location: '/deck' }).end();
  if (url === '/api/visit') return res.writeHead(204).end();
  if (url.startsWith('/api/')) {
    const error = 'Offline demo. Open the Seed-42 Reference for recorded results.';
    return res.writeHead(503, { 'Content-Type': types['.json'] }).end(JSON.stringify({ error }));
  }
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  const path = files.get(url);
  if (!path) return res.writeHead(404).end();
  try {
    const type = extname(path);
    if (req.method === 'HEAD') return res.writeHead(200, { 'Content-Type': types[type] }).end();
    let body = readFileSync(path);
    if (type === '.html') {
      // Avoid waiting for remote fonts on an unreliable connection.
      body = body.toString().replace(/<link\b[^>]*href="https:\/\/fonts\.[^>]*>/gi, '');
    }
    res.writeHead(200, { 'Content-Type': types[type] }).end(body);
  } catch {
    res.writeHead(500).end('Could not read demo file.');
  }
});
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? 'Port 5251 is in use. Close the previous demo and retry.' : error.message);
  process.exitCode = 1;
});
server.listen(5251, '127.0.0.1', () => {
  console.log('PhysioLogic-3D offline demo:', origin, '\nPitch deck:', origin + '/deck');
  console.log('Choose Open Seed-42 Reference for 40 tasks. Live generation and model APIs are offline.');
  console.log('Keep this window open. Press Ctrl+C to stop.');
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', origin], { windowsHide: true })
      .on('error', () => console.log('Open the demo address in your browser.'));
  }
});
