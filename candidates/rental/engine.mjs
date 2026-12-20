function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function label(value, max = 80) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail('이름을 확인해 주세요.');
  return value.trim();
}
function integer(value, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail('수량이나 시간 범위를 확인해 주세요.');
  return n;
}
function timestamp(value) {
  const n = Date.parse(value);
  if (!Number.isFinite(n)) fail('날짜와 시간을 확인해 주세요.');
  return n;
}

// A half-open interval [start, end) permits the next booking at the exact release time.
// Compute peak simultaneous use, including the cleanup buffer, across the requested interval.
export function availableUnits(asset, bookings, start, end, now = Date.now()) {
  const stop = end + asset.buffer * 60000, events = [];
  for (const b of bookings) {
    if (b.asset_id !== asset.id || b.status === 'canceled') continue;
    const release = b.status === 'returned' ? b.returned_at + asset.buffer * 60000
      : b.status === 'out' && b.end_at < now ? Infinity : b.end_at + asset.buffer * 60000;
    const left = Math.max(start, b.start_at), right = Math.min(stop, release);
    if (left >= right) continue;
    events.push([left, b.quantity], [right, -b.quantity]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let used = 0, peak = 0;
  for (const [, delta] of events) { used += delta; peak = Math.max(peak, used); }
  return Math.max(0, asset.quantity - peak);
}

export function createRental(db, { now = Date.now } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, quantity INTEGER NOT NULL, buffer INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY, asset_id INTEGER NOT NULL REFERENCES assets(id), customer TEXT NOT NULL,
    quantity INTEGER NOT NULL, start_at INTEGER NOT NULL, end_at INTEGER NOT NULL,
    status TEXT NOT NULL, returned_at INTEGER);`);
  const assets = () => db.prepare('SELECT * FROM assets ORDER BY id').all();
  const bookings = () => db.prepare('SELECT * FROM bookings ORDER BY start_at, id').all();
  function interval(body) {
    const start = timestamp(body.start), end = timestamp(body.end);
    if (end <= start) fail('반납 시간은 시작 시간보다 늦어야 합니다.');
    if (end - start > 366 * 86400000) fail('예약 기간은 1년 이내로 입력해 주세요.');
    return { start, end };
  }
  function assetById(id) {
    const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(integer(id, 1, 2147483647));
    if (!asset) fail('장비를 찾을 수 없습니다.', 404);
    return asset;
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const value = fn(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return (method, url, body = {}) => {
    if (method === 'GET' && url.pathname === '/api/state') return { assets: assets(), bookings: bookings() };
    if (method === 'POST' && url.pathname === '/api/assets') {
      const name = label(body.name), quantity = integer(body.quantity, 1, 10000), buffer = integer(body.buffer ?? 0, 0, 10080);
      const result = db.prepare('INSERT INTO assets(name,quantity,buffer) VALUES(?,?,?)').run(name, quantity, buffer);
      return { id: Number(result.lastInsertRowid) };
    }
    if (method === 'POST' && url.pathname === '/api/availability') {
      const asset = assetById(body.assetId), { start, end } = interval(body);
      return { available: availableUnits(asset, bookings(), start, end, now()) };
    }
    if (method === 'POST' && url.pathname === '/api/bookings') {
      const { start, end } = interval(body), quantity = integer(body.quantity, 1, 10000), customer = label(body.customer);
      return transaction(() => {
        const asset = assetById(body.assetId), available = availableUnits(asset, bookings(), start, end, now());
        if (quantity > available) fail(`예약 가능한 수량은 ${available}개입니다.`, 409);
        const r = db.prepare(`INSERT INTO bookings(asset_id,customer,quantity,start_at,end_at,status)
          VALUES(?,?,?,?,?,'confirmed')`).run(asset.id, customer, quantity, start, end);
        return { id: Number(r.lastInsertRowid) };
      });
    }
    if (method === 'POST' && url.pathname === '/api/status') {
      return transaction(() => {
        const id = integer(body.id, 1, 2147483647);
        const row = db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
        if (!row) fail('예약을 찾을 수 없습니다.', 404);
        const transitions = { confirmed: ['out', 'canceled'], out: ['returned'], returned: [], canceled: [] };
        if (!transitions[row.status].includes(body.status)) fail('허용되지 않는 상태 변경입니다.', 409);
        if (body.status === 'out' && (now() < row.start_at || now() >= row.end_at))
          fail('예약 시간 안에 출고할 수 있습니다.', 409);
        if (body.status === 'out') {
          const asset = assetById(row.asset_id);
          // An overdue earlier rental can prevent physical pickup despite a valid future booking.
          const others = bookings().filter(b => b.id !== row.id);
          if (availableUnits(asset, others, now(), Math.min(row.end_at, now() + 1000), now()) < row.quantity)
            fail('미반납 장비로 인해 출고할 수 없습니다.', 409);
        }
        db.prepare('UPDATE bookings SET status=?, returned_at=? WHERE id=?')
          .run(body.status, body.status === 'returned' ? now() : null, id);
        return { id, status: body.status };
      });
    }
    fail('경로를 찾을 수 없습니다.', 404);
  };
}
