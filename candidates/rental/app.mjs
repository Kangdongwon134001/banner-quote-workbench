const $ = s => document.querySelector(s);
function el(tag, text, cls) { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; }
function notice(message, bad = false) { $('#notice').textContent = message; $('#notice').className = 'notice' + (bad ? ' error' : ''); }
async function request(path, data) {
  const r = await fetch('/api/' + path, data === undefined ? {} : { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data) });
  const result = await r.json(); if (!r.ok) throw new Error(result.error); return result;
}
function values(form) {
  const data = Object.fromEntries(new FormData(form));
  if (data.start && data.end) { data.start = new Date(data.start).toISOString(); data.end = new Date(data.end).toISOString(); }
  return data;
}
const time = n => new Date(n).toLocaleString('ko-KR', { dateStyle:'short', timeStyle:'short' });
const labels = { confirmed:'예약 확정', out:'출고 중', returned:'반납 완료', canceled:'취소' };
async function refresh() {
  const { assets, bookings } = await request('state');
  const select = $('#booking-form select'), previous = select.value; select.replaceChildren();
  for (const a of assets) { const option = el('option', a.name); option.value = a.id; select.append(option); }
  if (assets.some(a => String(a.id) === previous)) select.value = previous;
  const list = $('#assets'); list.replaceChildren();
  if (!assets.length) list.append(el('p','등록된 장비가 없습니다.','empty'));
  for (const a of assets) list.append(el('p', `${a.name} · ${a.quantity}개 · 정리 ${a.buffer}분`, 'item'));
  const rows = $('#bookings'); rows.replaceChildren(el('h2','예약 목록'));
  if (!bookings.length) rows.append(el('p','예약이 없습니다.','empty'));
  for (const b of bookings) {
    const row = el('div', undefined, 'item');
    row.append(el('h3', `${b.customer} · ${assets.find(a => a.id === b.asset_id)?.name} ${b.quantity}개`));
    row.append(el('p', `${time(b.start_at)} ~ ${time(b.end_at)}`, 'muted'), el('span',labels[b.status],'tag'));
    const actions = b.status === 'confirmed' ? [['out','출고'],['canceled','취소']] : b.status === 'out' ? [['returned','반납']] : [];
    const buttons = el('div', undefined, 'row');
    for (const [status, label] of actions) { const button = el('button', label); button.onclick = async () => {
      try { await request('status', { id:b.id, status }); await refresh(); notice('상태를 변경했습니다.'); }
      catch (e) { notice(e.message, true); }
    }; buttons.append(button); }
    row.append(buttons); rows.append(row);
  }
}
for (const [id, path] of [['asset-form','assets'],['booking-form','bookings']]) {
  const form = $('#' + id); form.addEventListener('submit', async event => {
    event.preventDefault(); try { await request(path, values(form)); form.reset(); await refresh(); notice('저장했습니다.'); }
    catch (e) { notice(e.message, true); }
  });
}
$('#check').onclick = async () => {
  const form = $('#booking-form'); if (!form.reportValidity()) return;
  try { const r = await request('availability', values(form)); notice(`예약 가능 수량 ${r.available}개`); }
  catch (e) { notice(e.message, true); }
};
refresh().catch(e => notice(e.message, true));
