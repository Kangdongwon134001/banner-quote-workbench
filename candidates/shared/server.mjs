import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const here = dirname(fileURLToPath(import.meta.url));
export function startCandidate(kind, { port = 0, database = ':memory:' } = {}) {
  if (!['rental', 'proof'].includes(kind)) throw new Error('Unknown candidate');
  if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true });
  const db = new DatabaseSync(database);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  const api = kind === 'rental' ? createRental(db) : createProof(db);
  const server = createServer(async (req, res) => {
    function json(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(data));
    }
    try {
      const host = req.headers.host ?? '';
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return json(403, { error: '로컬 주소만 허용합니다.' });
      const origin = req.headers.origin;
      if (origin && origin !== `http://${host}`) return json(403, { error: '다른 출처의 요청은 허용하지 않습니다.' });
      const url = new URL(req.url, `http://${host}`);
      if (req.method === 'GET' && ['/', '/app.mjs'].includes(url.pathname)) {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        const type = file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end(readFileSync(join(here, '..', kind, file)));
      }
      if (req.method === 'GET' && url.pathname === '/style.css') {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        return res.end(readFileSync(join(here, 'style.css')));
      }
      if (!url.pathname.startsWith('/api/')) return json(404, { error: '경로를 찾을 수 없습니다.' });
      let body = {};
      if (req.method !== 'GET') {
        if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'JSON이 필요합니다.' });
        let size = 0, chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 6 * 1024 * 1024) return json(413, { error: '요청 크기가 너무 큽니다.' });
          chunks.push(chunk);
        }
        try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); }
        catch { return json(400, { error: 'JSON을 읽을 수 없습니다.' }); }
      }
      const result = api(req.method, url, body, req.headers);
      return json(result.status ?? 200, result.data ?? result);
    } catch (error) {
      return json(error.status ?? 400, { error: error.message || '요청에 실패했습니다.' });
    }
  });
  server.listen(port, '127.0.0.1');
  server.on('close', () => db.close());
  return server;
}

import { createRental } from '../rental/engine.mjs';
import { createProof } from '../proof/engine.mjs';

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const kind = process.argv[2] ?? 'rental';
  const server = startCandidate(kind, { port: Number(process.env.PORT ?? 4197),
    database: join(here, '..', kind, '.local', 'candidate.sqlite') });
  server.on('listening', () => console.log(`http://127.0.0.1:${server.address().port}`));
}
