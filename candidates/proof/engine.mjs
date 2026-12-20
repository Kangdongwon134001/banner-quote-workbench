import { createHash, randomBytes } from 'node:crypto';

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function text(value, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail('내용을 확인해 주세요.');
  return value.trim();
}
function id(value) {
  const n = Number(value); if (!Number.isInteger(n) || n < 1 || n > 2147483647) fail('잘못된 번호입니다.'); return n;
}
const hash = token => createHash('sha256').update(token).digest('hex');
function imageData(data) {
  if (typeof data !== 'string' || data.length > 5 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
    fail('이미지는 3MB 이하 PNG, JPEG, WebP로 올려 주세요.');
  const bytes = Buffer.from(data, 'base64');
  const png = bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217;
  const webp = bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if ((!png && !jpeg && !webp) || bytes.length > 3 * 1024 * 1024) fail('지원하지 않는 이미지입니다.');
  return { bytes, mime: png ? 'image/png' : jpeg ? 'image/jpeg' : 'image/webp' };
}

export function createProof(db, { now = Date.now } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, title TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL,
      number INTEGER NOT NULL, mime TEXT NOT NULL, image BLOB NOT NULL, decision TEXT,
      decided_at INTEGER, UNIQUE(project_id, number));
    CREATE TABLE IF NOT EXISTS invites(token_hash TEXT PRIMARY KEY, version_id INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, version_id INTEGER NOT NULL,
      x REAL NOT NULL, y REAL NOT NULL, message TEXT NOT NULL, created INTEGER NOT NULL);`);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  function version(v) {
    const row = db.prepare('SELECT * FROM versions WHERE id=?').get(id(v));
    if (!row) fail('작업 버전을 찾을 수 없습니다.', 404); return row;
  }
  function latest(v) {
    return db.prepare('SELECT MAX(number) AS n FROM versions WHERE project_id=?').get(v.project_id).n === v.number;
  }
  function reviewVersion(headers) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(headers.authorization ?? '')?.[1];
    if (!token) fail('검토 링크가 필요합니다.', 401);
    const invite = db.prepare('SELECT * FROM invites WHERE token_hash=?').get(hash(token));
    if (!invite || invite.expires <= now()) fail('검토 링크가 만료되었습니다.', 403);
    const v = version(invite.version_id);
    if (!latest(v)) fail('새 버전이 등록되어 이 링크는 종료되었습니다.', 409);
    return v;
  }
  function detail(v) {
    const project = db.prepare('SELECT title FROM projects WHERE id=?').get(v.project_id);
    return { id:v.id, projectId:v.project_id, title:project.title, number:v.number, decision:v.decision,
      image:`data:${v.mime};base64,${Buffer.from(v.image).toString('base64')}`,
      comments:db.prepare('SELECT id,x,y,message,created FROM comments WHERE version_id=? ORDER BY id').all(v.id) };
  }
  return (method, url, body = {}, headers = {}) => {
    if (method === 'GET' && url.pathname === '/api/state') {
      const projects = db.prepare('SELECT * FROM projects ORDER BY id DESC').all().map(p => ({
        ...p, versions:db.prepare('SELECT id,number,decision,decided_at FROM versions WHERE project_id=? ORDER BY number DESC').all(p.id)
      }));
      return { projects };
    }
    if (method === 'GET' && url.pathname === '/api/review') return detail(reviewVersion(headers));
    if (method === 'GET' && /^\/api\/version\/\d+$/.test(url.pathname)) return detail(version(url.pathname.split('/').at(-1)));
    if (method === 'POST' && url.pathname === '/api/projects') {
      const r = db.prepare('INSERT INTO projects(title) VALUES(?)').run(text(body.title, 80));
      return { id:Number(r.lastInsertRowid) };
    }
    if (method === 'POST' && url.pathname === '/api/versions') {
      const image = imageData(body.image);
      return transaction(() => {
        const projectId = id(body.projectId);
        if (!db.prepare('SELECT id FROM projects WHERE id=?').get(projectId)) fail('프로젝트가 없습니다.', 404);
        const n = (db.prepare('SELECT MAX(number) AS n FROM versions WHERE project_id=?').get(projectId).n ?? 0) + 1;
        const r = db.prepare('INSERT INTO versions(project_id,number,mime,image) VALUES(?,?,?,?)').run(projectId,n,image.mime,image.bytes);
        return { id:Number(r.lastInsertRowid), number:n };
      });
    }
    if (method === 'POST' && url.pathname === '/api/invites') {
      const v = version(body.versionId);
      if (!latest(v) || v.decision === 'approved') fail('현재 검토 중인 버전만 공유할 수 있습니다.', 409);
      const token = randomBytes(32).toString('hex'), expires = now() + 24 * 60 * 60 * 1000;
      db.prepare('INSERT INTO invites VALUES(?,?,?)').run(hash(token),v.id,expires);
      return { token, expires };
    }
    if (method === 'POST' && ['/api/comments','/api/decision'].includes(url.pathname)) {
      return transaction(() => {
        const v = reviewVersion(headers);
        if (v.decision === 'approved') fail('승인된 버전은 수정할 수 없습니다.', 409);
        if (url.pathname === '/api/comments') {
          const x = Number(body.x), y = Number(body.y);
          if (![x,y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) fail('표시 위치를 확인해 주세요.');
          db.prepare('INSERT INTO comments(version_id,x,y,message,created) VALUES(?,?,?,?,?)').run(v.id,x,y,text(body.message,1000),now());
          return { ok:true };
        }
        if (!['approved','changes'].includes(body.decision)) fail('검토 결과를 확인해 주세요.');
        db.prepare('UPDATE versions SET decision=?, decided_at=? WHERE id=?').run(body.decision,now(),v.id);
        return { ok:true };
      });
    }
    fail('경로를 찾을 수 없습니다.', 404);
  };
}
