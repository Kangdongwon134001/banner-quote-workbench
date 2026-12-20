const $ = s => document.querySelector(s);
const token = new URLSearchParams(location.hash.slice(1)).get('review');
window.addEventListener('hashchange', () => location.reload());
let point = null, selected = null;
function el(tag, text, cls) { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; }
function notice(message, bad = false) { $('#notice').textContent = message; $('#notice').className = 'notice' + (bad ? ' error' : ''); }
async function request(path, data, review = false) {
  const headers = {}; if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (review) headers.Authorization = 'Bearer ' + token;
  const r = await fetch('/api/' + path, { method:data === undefined ? 'GET' : 'POST', headers, body:data === undefined ? undefined : JSON.stringify(data) });
  const result = await r.json(); if (!r.ok) throw new Error(result.error); return result;
}
function imageView(data, target, interactive = false) {
  const canvas = el('div', undefined, 'canvas'), image = el('img', undefined, 'preview'); image.src = data.image; image.alt = data.title;
  canvas.append(image);
  for (const [i,c] of data.comments.entries()) {
    const pin = el('span', String(i + 1), 'pin'); pin.style.left = c.x * 100 + '%'; pin.style.top = c.y * 100 + '%'; canvas.append(pin);
  }
  if (interactive) {
    const choose = (x,y) => {
    point = { x:Math.max(0,Math.min(1,x)), y:Math.max(0,Math.min(1,y)) };
    let marker = canvas.querySelector('.chosen'); if (!marker) { marker = el('span','●','pin chosen'); canvas.append(marker); }
    marker.style.left = point.x * 100 + '%'; marker.style.top = point.y * 100 + '%'; notice('의견 위치를 선택했습니다.');
    };
    canvas.tabIndex = 0; canvas.setAttribute('role','button');
    canvas.setAttribute('aria-label','시안 의견 위치 선택. 방향키로 이동하고 Enter로 선택하세요.');
    canvas.addEventListener('click', event => {
      const box = image.getBoundingClientRect();
      choose((event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height);
    });
    canvas.addEventListener('keydown', event => {
      const steps = {ArrowLeft:[-.05,0],ArrowRight:[.05,0],ArrowUp:[0,-.05],ArrowDown:[0,.05]};
      if (steps[event.key]) { event.preventDefault(); const [x,y] = steps[event.key]; choose((point?.x ?? .5)+x,(point?.y ?? .5)+y); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(point?.x ?? .5,point?.y ?? .5); }
    });
  }
  target.replaceChildren(canvas);
}
function comments(data, target) {
  target.replaceChildren(el('h3','검토 의견'));
  if (!data.comments.length) target.append(el('p','등록된 의견이 없습니다.','empty'));
  for (const [i,c] of data.comments.entries()) target.append(el('p', `${i + 1}. ${c.message}`, 'item'));
}
const decision = d => d === 'approved' ? '승인 완료' : d === 'changes' ? '수정 요청' : '검토 대기';
async function showVersion(id) {
  selected = id; const data = await request('version/' + id), area = $('#detail'); area.replaceChildren(el('h3', `버전 ${data.number} · ${decision(data.decision)}`));
  const img = el('div'); imageView(data,img); area.append(img);
  const notes = el('div', undefined, 'space'); comments(data,notes); area.append(notes);
  if (data.decision !== 'approved') {
    const share = el('button','검토 링크 만들기','primary'); share.onclick = async () => {
      try {
        const r = await request('invites',{versionId:id}), url = location.origin + '/#review=' + r.token;
        const input = el('input'); input.readOnly = true; input.value = url; input.setAttribute('aria-label','24시간 유효 검토 링크');
        area.append(input); input.select(); notice('24시간 유효한 로컬 검토 링크입니다.');
      } catch (e) { notice(e.message,true); }
    }; area.append(share);
  }
}
async function refreshAdmin() {
  const { projects } = await request('state'), select = $('#version-form select'), old = select.value; select.replaceChildren();
  const list = $('#projects'); list.replaceChildren();
  if (!projects.length) list.append(el('p','등록된 프로젝트가 없습니다.','empty'));
  for (const p of projects) {
    const option = el('option',p.title); option.value = p.id; select.append(option);
    const row = el('div', undefined, 'item'); row.append(el('h3',p.title));
    if (!p.versions.length) row.append(el('p','등록된 버전이 없습니다.','muted'));
    const actions = el('div', undefined, 'row');
    for (const v of p.versions) { const b = el('button', `v${v.number} · ${decision(v.decision)}`); b.onclick = () => showVersion(v.id).catch(e => notice(e.message,true)); actions.append(b); }
    row.append(actions); list.append(row);
  }
  if ([...select.options].some(o => o.value === old)) select.value = old;
  if (selected) await showVersion(selected);
}
function fileData(file) { return new Promise((resolve,reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(file); }); }
$('#project-form').onsubmit = async e => { e.preventDefault(); try { await request('projects',{title:new FormData(e.target).get('title')}); e.target.reset(); await refreshAdmin(); notice('프로젝트를 저장했습니다.'); } catch (err) { notice(err.message,true); } };
$('#version-form').onsubmit = async e => {
  e.preventDefault(); try {
    const file = $('#file').files[0]; if (!file || file.size > 3 * 1024 * 1024) throw new Error('3MB 이하 이미지를 선택하세요.');
    const r = await request('versions',{projectId:new FormData(e.target).get('projectId'), image:await fileData(file)});
    selected = r.id; e.target.reset(); await refreshAdmin(); notice('새 버전을 저장했습니다.');
  } catch (err) { notice(err.message,true); }
};
function sampleImage() {
  const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 550; const c = canvas.getContext('2d');
  c.fillStyle = '#e8d4af'; c.fillRect(0,0,900,550); c.fillStyle = '#244e43'; c.fillRect(0,0,300,550);
  c.fillStyle = '#fff2d9'; c.font = 'bold 56px sans-serif'; c.fillText('FIELD',40,100); c.fillText('NOTES',40,165);
  c.fillStyle = '#b45c3d'; c.beginPath(); c.arc(610,275,135,0,Math.PI*2); c.fill();
  c.fillStyle = '#244e43'; c.fillRect(365,465,430,10); return canvas.toDataURL('image/png').split(',')[1];
}
$('#sample').onclick = async () => { try {
  const p = await request('projects',{title:'샘플 포스터'}); const v = await request('versions',{projectId:p.id,image:sampleImage()});
  selected = v.id; await refreshAdmin(); notice('샘플 시안을 만들었습니다.');
} catch (err) { notice(err.message,true); } };
async function refreshReview() {
  const data = await request('review',undefined,true);
  $('#review-title').textContent = `${data.title} · v${data.number} · ${decision(data.decision)}`;
  imageView(data,$('#review-image'),data.decision !== 'approved'); comments(data,$('#comments'));
  for (const b of [$('#comment-form button'),$('#changes'),$('#approve')]) b.disabled = data.decision === 'approved';
  point = null;
}
$('#comment-form').onsubmit = async e => { e.preventDefault(); try {
  if (!point) throw new Error('이미지에서 의견 위치를 먼저 선택하세요.');
  await request('comments',{...point,message:new FormData(e.target).get('message')},true); e.target.reset(); await refreshReview(); notice('의견을 남겼습니다.');
} catch (err) { notice(err.message,true); } };
for (const [button, value] of [['#changes','changes'],['#approve','approved']]) $(button).onclick = async () => {
  try { await request('decision',{decision:value},true); await refreshReview(); notice('검토 결과를 저장했습니다.'); } catch (err) { notice(err.message,true); }
};
if (token) {
  $('#admin').hidden = true; $('#review').hidden = false; $('#title').textContent = '공유 시안 검토';
  $('#subtitle').textContent = '공유받은 버전의 의견을 남기고 승인 여부를 선택하세요.';
  refreshReview().catch(e => notice(e.message,true));
} else refreshAdmin().catch(e => notice(e.message,true));
