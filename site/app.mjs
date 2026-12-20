import { calculateQuote, validateMaterial, formatWon, formatArea } from './model.mjs';
import { blankTariff, priceTariff } from './pricing.mjs';

const $ = selector => document.querySelector(selector);
const app = $('#app'), editor = $('#editor'), preview = $('#preview');
const KEY = 'printfit-workbench-v1';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = value => structuredClone(value);
const uid = () => crypto.randomUUID();
const icons = {
  quote: '<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-2v6l4 2"/>',
  roll: '<path d="M5 4h12a4 4 0 0 1 4 4v10a3 3 0 0 1-3 3H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4m0 0a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4m0-13h14M7 8v9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  device: '<path d="M4 4h16v12H4zM8 20h8m-4-4v4"/>',
  ruler: '<path d="m3 15 12-12 6 6L9 21zM12 6l3 3m-6 0 3 3m-6 0 3 3"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  save: '<path d="M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  edit: '<path d="m4 16 11-11 4 4L8 20H4zM13 7l4 4"/>',
  print: '<path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11h1"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] ?? ''}</svg>`;
const brand = `<svg class="brand-mark" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"><path d="M10 10h23a7 7 0 0 1 7 7v17a5 5 0 0 1-5 5H15a7 7 0 0 1-7-7V17a7 7 0 0 1 7-7z"/><path d="M15 10a7 7 0 0 1 7 7v15a7 7 0 0 1-7 7m7-22h18M15 17v15m12-9h8m-8 5h8m-8 5h5"/></svg>`;
const button = (action, label, glyph = '', cls = '', extra = '') => `<button type="button" class="btn ${cls}" data-action="${action}" ${extra}>${glyph ? icon(glyph) : ''}${label}</button>`;
const blankLine = () => ({ width: '', height: '', qty: '1', finish: 'none', rotate: false });
const blankDraft = () => ({ title: '', materialId: '', material: null, lines: [blankLine()], edge: '0', gap: '0', lead: '0', labor: '', margin: '', vatRate: '10', priceMode: 'cost', tariff: blankTariff(), quoteInfo: {}, seriesId: null });
const emptyStore = () => ({ version: 1, materials: [], jobs: [], tariffs: [] });
let storageIssue = false;
function readStore() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? validateStore(JSON.parse(raw)) : emptyStore();
  } catch { storageIssue = true; return emptyStore(); }
}
function validateStore(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.materials) || !Array.isArray(value.jobs)
    || value.materials.length > 100 || value.jobs.length > 500) throw new Error('백업 형식을 확인해 주세요.');
  const materials = value.materials.map(m => {
    const clean = validateMaterial(m);
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(clean.id)) throw new Error('원단 ID가 올바르지 않습니다.');
    return clean;
  });
  if (new Set(materials.map(m => m.id)).size !== materials.length) throw new Error('원단 ID가 중복되었습니다.');
  const tariffs = value.tariffs ?? [];
  if (!Array.isArray(tariffs) || tariffs.length > 100) throw new Error('가격표 형식을 확인해 주세요.');
  for (const t of tariffs) {
    if (!t || typeof t.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(t.id) || typeof t.name !== 'string' || !t.name.trim() || t.name.length > 60
      || t.vatRate == null || t.vatRate === '' || !Number.isFinite(Number(t.vatRate)) || Number(t.vatRate) < 0 || Number(t.vatRate) > 100)
      throw new Error('가격표 형식을 확인해 주세요.');
    priceTariff([], t.tariff, Number(t.vatRate));
  }
  if (new Set(tariffs.map(t => t.id)).size !== tariffs.length) throw new Error('가격표 ID가 중복되었습니다.');
  const jobs = value.jobs.map(j => {
    if (!j || typeof j.id !== 'string' || typeof j.seriesId !== 'string' || !Number.isInteger(j.revision) || j.revision < 1
      || typeof j.draft?.title !== 'string' || !j.draft.title.trim() || j.draft.title.length > 80 || !Number.isFinite(Date.parse(j.savedAt)))
      throw new Error('견적 기록 형식을 확인해 주세요.');
    if (j.draft.quoteInfo != null && (typeof j.draft.quoteInfo !== 'object' || Array.isArray(j.draft.quoteInfo)
      || Object.values(j.draft.quoteInfo).some(v => typeof v !== 'string' || v.length > 80)))
      throw new Error('견적서 발행 정보 형식을 확인해 주세요.');
    calculateQuote(j.draft, j.draft.material);
    return j;
  });
  return { version: 1, materials, jobs, tariffs };
}
let realStore = readStore(), demoStore = null, demo = false, draft = blankDraft(), priorDraft = null;
let view = 'compose', previewLine = 0, query = '', noticeTimer;
const store = () => demo ? demoStore : realStore;
function notify(message) {
  $('#notice').textContent = message;
  clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { $('#notice').textContent = ''; }, 3200);
}
function persist() {
  if (demo) return;
  try { localStorage.setItem(KEY, JSON.stringify(realStore)); storageIssue = false; }
  catch { storageIssue = true; notify('저장 공간을 확인해 주세요. 백업 파일을 내려받을 수 있어요.'); }
}
const finishName = { none: '없음', eyelet: '타공', sewing: '재봉' };
const nav = [ ['compose', '견적 작업실', 'quote'], ['history', '작업 내역', 'history'], ['materials', '원단 단가표', 'roll'], ['tariffs', '판매 가격표', 'ruler'] ];
function shell(content) {
  const current = nav.find(n => n[0] === view)?.[1] ?? '';
  return `<div class="shell"><aside class="sidebar"><div class="brand">${brand}<div><strong>현수막 견적실</strong><small>출력 견적 작업실</small></div></div>
    <nav class="nav" aria-label="작업 메뉴">${nav.map(([id, label, glyph]) => `<button type="button" data-action="nav" data-view="${id}" ${view === id ? 'aria-current="page"' : ''}>${icon(glyph)}${label}</button>`).join('')}</nav>
    <div class="side-bottom"><p>자료 관리</p><button type="button" class="side-action" data-action="export">${icon('download')}백업 내보내기</button>
    <button type="button" class="side-action" data-action="import">${icon('upload')}백업 불러오기</button></div></aside>
    <main class="main"><header class="topbar"><span class="crumb">작업실 / ${current}</span><span class="storage-note">${icon('device')}${demo ? '예제는 임시 저장' : '이 브라우저에 저장'}</span></header>
    <div class="content">${demo ? `<div class="demo-banner"><span>예제 작업 중입니다. 변경 내용은 임시로만 보관해요.</span>${button('exit-demo', '실제 작업으로', '', 'small')}</div>` : ''}
    ${storageIssue ? '<p class="error">기존 자료를 읽거나 저장하지 못했습니다. 백업 상태를 확인해 주세요.</p>' : ''}${content}
    <div class="mobile-backup actions">${button('export', '백업 내보내기', 'download', 'small')}${button('import', '백업 불러오기', 'upload', 'small')}</div>
    </div></main></div><input id="backup-file" type="file" accept="application/json,.json" hidden>`;
}
function head(title, description, actions = '') {
  return `<div class="page-head"><div><h1>${title}</h1><p>${description}</p></div><div class="actions">${actions}</div></div>`;
}
function field(label, name, value, unit = '', attrs = '') {
  const id = 'field-' + name;
  return `<div class="field"><label for="${id}">${label}</label><div class="with-unit"><input id="${id}" data-field="${name}" value="${escape(value)}" ${attrs}>${unit ? `<span class="unit">${unit}</span>` : ''}</div></div>`;
}
function lineField(label, index, name, value, unit, max = 20000) {
  const id = `line-${index}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label><div class="with-unit"><input id="${id}" type="number" min="1" max="${max}" step="1" inputmode="numeric" data-line="${index}" data-line-field="${name}" value="${escape(value)}"><span class="unit">${unit}</span></div></div>`;
}
function lineBlock(line, index) {
  return `<section class="line-block"><div class="line-title"><h3>규격 ${index + 1}</h3>${draft.lines.length > 1 ? button('remove-line', '삭제', 'trash', 'small ghost', `data-index="${index}"`) : ''}</div>
    <div class="fields-three">${lineField('가로', index, 'width', line.width, 'mm')}${lineField('세로', index, 'height', line.height, 'mm')}${lineField('수량', index, 'qty', line.qty, '장', 1000)}</div>
    <div class="field"><label for="finish-${index}">후가공</label><select id="finish-${index}" data-line="${index}" data-line-field="finish">${Object.entries(finishName).map(([key, label]) => `<option value="${key}" ${line.finish === key ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
    <label class="check"><input type="checkbox" data-line="${index}" data-line-field="rotate" ${line.rotate ? 'checked' : ''}>규격 회전 허용</label></section>`;
}
function tariffFields() {
  const t = draft.tariff ??= blankTariff();
  const input = (label, key, unit = '', step = 'any') => `<div class="field"><label for="price-${key}">${label}</label><div class="with-unit"><input id="price-${key}" data-price="${key}" type="number" min="0" step="${step}" value="${escape(t[key])}">${unit ? `<span class="unit">${unit}</span>` : ''}</div></div>`;
  const select = (label, key, values) => `<div class="field"><label for="price-${key}">${label}</label><select id="price-${key}" data-price="${key}">${Object.entries(values).map(([v, l]) => `<option value="${v}" ${t[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  const fixed = t.fixed.map((f, i) => `<div class="line-block"><div class="line-title"><h3>고정가 ${i + 1}</h3>${button('remove-fixed', '삭제', 'trash', 'small ghost', `data-index="${i}"`)}</div><div class="fields-three">${[['가로', 'width', 'mm'], ['세로', 'height', 'mm'], ['장당 판매가', 'unit', '원']].map(([label, k, unit]) => `<div class="field"><label for="fixed-${i}-${k}">${label}</label><div class="with-unit"><input id="fixed-${i}-${k}" type="number" min="0" step="any" data-fixed="${i}" data-fixed-key="${k}" value="${escape(f[k])}"><span class="unit">${unit}</span></div></div>`).join('')}</div><div class="field"><label for="fixed-${i}-finish">후가공</label><select id="fixed-${i}-finish" data-fixed="${i}" data-fixed-key="finish">${Object.entries(finishName).map(([k, label]) => `<option value="${k}" ${f.finish === k ? 'selected' : ''}>${label}</option>`).join('')}</select></div></div>`).join('');
  return `<div class="stack tariff-fields">
    <div class="field"><label for="saved-tariff">저장한 판매 가격표</label><div class="field-row"><select id="saved-tariff" data-tariff-select><option value="">가격표 선택</option>${(store().tariffs ?? []).map(p => `<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('')}</select>${button('save-pricebook', '저장', 'save', 'small')}</div></div>
    ${select('가격 공식', 'method', { base: '기본료 + 초과 면적 단가', threshold: '기준 면적 이하 기본료, 초과 시 전체 면적 단가' })}
    ${select('최소·올림 적용', 'scope', { sheet: '장마다 적용', batch: '같은 규격의 수량을 합쳐 적용' })}
    ${select('표시 가격 기준', 'basis', { supply: '부가세 별도', inclusive: '부가세 포함' })}
    <div class="fields-two">${input('기준 면적', 'minArea', '㎡')}${input('면적 올림 단위 (0은 없음)', 'step', '㎡')}</div>
    <div class="fields-two">${input('기본료', 'base', '원')}${input('면적 단가', 'rate', '원/㎡')}</div>
    <div class="fields-two">${input('타공 추가료', 'eyelet', '원')}${select('타공 기준', 'eyeletBasis', { sheet: '장당', area: '청구 면적당' })}</div>
    <div class="fields-two">${input('재봉 추가료', 'sewing', '원')}${select('재봉 기준', 'sewingBasis', { sheet: '장당', area: '청구 면적당' })}</div>
    <details><summary>규격 고정가와 배송</summary><div class="stack">${fixed}${button('add-fixed', '고정가 추가', 'plus', 'small', t.fixed.length >= 20 ? 'disabled' : '')}
    <p class="help">고정가는 규격과 후가공이 모두 일치하면 장당 최종 판매가로 적용합니다.</p>
    <div class="fields-two">${input('배송 청구액', 'shipping', '원')}${input('무료 배송 기준 (0은 미적용)', 'shippingFreeAt', '원')}</div>
    ${input('실제 배송 원가 (부가세 별도)', 'deliveryCost', '원')}</div></details>
    <p class="help">같은 규격을 한 줄에 모아 입력하세요. 배송 청구액은 주문당 한 번 적용하고 무료 배송 기준은 상품 소계에 적용해요.</p></div>`;
}
function quoteInfoFields() {
  const info = draft.quoteInfo ??= {};
  return `<details><summary>견적서 발행 정보</summary><div class="stack">${[
    ['공급 업체', 'supplier', 'text'], ['받는 분 또는 업체', 'recipient', 'text'],
    ['연락처', 'contact', 'text'], ['견적 유효기간', 'validUntil', 'date']
  ].map(([label, key, type]) => `<div class="field"><label for="info-${key}">${label}</label><input id="info-${key}" data-info="${key}" type="${type}" maxlength="80" value="${escape(info[key] ?? '')}"></div>`).join('')}
  <p class="help">입력한 정보는 고객용 견적서와 저장 기록에 표시돼요.</p></div></details>`;
}
function compose() {
  const materials = store().materials;
  const hasSnapshot = draft.material && !materials.some(m => m.id === draft.materialId);
  const options = `<option value="">원단 선택</option>${materials.map(m => `<option value="${escape(m.id)}" ${m.id === draft.materialId ? 'selected' : ''}>${escape(m.name)} · ${escape(m.width)} mm</option>`).join('')}${hasSnapshot ? `<option value="${escape(draft.materialId)}" selected>${escape(draft.material.name)} (기존 기준)</option>` : ''}`;
  const changed = draft.material && materials.some(m => m.id === draft.materialId && JSON.stringify(m) !== JSON.stringify(draft.material));
  return head('견적 작업실', '원단 사용량과 제작 원가를 계산하고 고객용 견적서를 만드세요.', button('demo', '예제로 시작', 'ruler')) +
    `<div class="workspace"><section class="sheet"><div class="sheet-head"><h2><span class="section-number">01</span>주문 규격</h2></div><div class="sheet-body stack">
    ${field('작업명', 'title', draft.title, '', 'type="text" maxlength="80" placeholder="작업명을 입력하세요"')}
    <div class="field"><label for="material-select">기준 원단</label><div class="field-row"><select id="material-select" data-field="materialId">${options}</select>${button('new-material', '등록', 'plus', 'small')}</div>
    ${!materials.length ? '<small>먼저 업체에서 사용하는 원단 단가를 등록하세요.</small>' : ''}
    ${changed ? button('refresh-material', '최신 단가 다시 적용', '', 'small') : ''}</div>
    <div class="divider"></div>${draft.lines.map(lineBlock).join('')}
    ${button('add-line', '규격 추가', 'plus', 'small', draft.lines.length >= 20 ? 'disabled' : '')}
    <details><summary>원단 배치 조건</summary><div class="stack"><div class="fields-three">
    ${field('양쪽 여백', 'edge', draft.edge, 'mm', 'type="number" min="0" max="5000" step="1"')}
    ${field('장 사이 간격', 'gap', draft.gap, 'mm', 'type="number" min="0" max="5000" step="1"')}
    ${field('시작·끝 여유', 'lead', draft.lead, 'mm', 'type="number" min="0" max="5000" step="1"')}</div>
    <p class="help">양쪽 여백은 좌우 각각, 시작·끝 여유는 앞뒤 각각 적용해요. 규격별로 따로 배치합니다.</p></div></details>
    <div class="divider"></div><div class="field"><label for="price-mode">가격 계산 방식</label><select id="price-mode" data-field="priceMode"><option value="cost" ${(draft.priceMode ?? 'cost') === 'cost' ? 'selected' : ''}>원가와 목표 이익률</option><option value="tariff" ${draft.priceMode === 'tariff' ? 'selected' : ''}>업체 판매 가격표</option></select></div>
    ${draft.priceMode === 'tariff' ? tariffFields() : ''}
    <div class="fields-two">
    ${field('작업비', 'labor', draft.labor, '원', 'type="number" min="0" max="100000000" step="1" placeholder="직접 입력"')}
    ${draft.priceMode === 'tariff' ? '' : field('목표 이익률', 'margin', draft.margin, '%', 'type="number" min="0" max="95" step="any" placeholder="직접 입력"')}</div>
    ${field('부가세율', 'vatRate', draft.vatRate, '%', 'type="number" min="0" max="100" step="any"')}
    <p class="help">${draft.priceMode === 'tariff' ? '판매 가격표와 제작 원가를 비교해 차익을 확인합니다.' : '이익률은 공급가 대비 제작 차익 기준입니다.'} 작업비에 인건비·전기료·장비비를 반영하고 세율을 확인하세요.</p>
    ${quoteInfoFields()}
    </div></section><section class="sheet"><div class="sheet-head"><h2><span class="section-number">02</span>배치와 견적</h2>${icon('ruler')}</div><div class="sheet-body" id="summary"></div></section></div>`;
}
function drawing(row, material) {
  if (!row || !material) return `<div class="drawing"><svg viewBox="0 0 400 185" role="img" aria-label="원단 배치 미계산"><g fill="none" stroke="var(--line-dark)" stroke-width="1.5"><path d="M128 50h134v80H128zM128 50c-17 0-17 80 0 80m134-80c17 0 17 80 0 80"/><path d="M132 60h119M132 120h119" stroke-dasharray="4 4"/></g></svg></div>`;
  const shown = Math.min(row.qty, 16), rows = Math.ceil(shown / row.columns);
  const length = rows * row.height + Math.max(0, rows - 1) * row.gap + 2 * row.lead;
  const scale = Math.min(280 / material.width, 126 / length), w = material.width * scale, h = length * scale;
  const x = (400 - w) / 2, y = (165 - h) / 2 + 12;
  let cells = '';
  for (let i = 0; i < shown; i++) {
    const col = i % row.columns, r = Math.floor(i / row.columns);
    const left = x + (row.edge + col * (row.width + row.gap)) * scale;
    const top = y + (row.lead + r * (row.height + row.gap)) * scale;
    cells += `<rect x="${left}" y="${top}" width="${row.width * scale}" height="${row.height * scale}" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1"/>`;
  }
  return `<div class="drawing"><svg viewBox="0 0 400 200" role="img" aria-label="원단 폭 ${escape(material.width)} 밀리미터, 배치 일부 미리보기">
    <path d="M${x} 28v-8m${w} 8v-8M${x} 24h${w}" fill="none" stroke="var(--ink-2)"/>
    <text x="200" y="15" text-anchor="middle" fill="var(--ink)" font-size="12">${formatArea(material.width)} mm</text>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="var(--surface)" stroke="var(--line-dark)"/>${cells}</svg></div>`;
}
function currentQuote() {
  if (!draft.material) throw new Error('기준 원단을 먼저 등록하거나 선택해 주세요.');
  return calculateQuote(draft, draft.material);
}
function updateSummary() {
  if (!$('#summary')) return;
  let result;
  try { result = currentQuote(); } catch (error) {
    $('#summary').innerHTML = drawing() + `<p class="empty-note">${escape(error.message)}</p>` +
      `<div class="summary-actions">${button('preview-current', '견적서 보기', 'eye', '', 'disabled')}${button('save-job', '작업 저장', 'save', 'primary', 'disabled')}</div>`;
    return;
  }
  previewLine = Math.min(previewLine, result.rows.length - 1);
  const row = result.rows[previewLine], canSave = !!draft.title.trim();
  $('#summary').innerHTML = `${result.rows.length > 1 ? `<div class="field"><label for="preview-line">배치 미리보기 규격</label><select id="preview-line" data-preview-line>${result.rows.map((_, i) => `<option value="${i}" ${i === previewLine ? 'selected' : ''}>규격 ${i + 1}</option>`).join('')}</select></div>` : ''}
    ${drawing(row, draft.material)}<p class="drawing-caption">${row.qty > 16 ? '앞 16장 배치 미리보기' : '규격별 배치 미리보기'}${row.rotated ? ' (회전 적용)' : ''}</p>
    <div class="measures"><div><small>원단 길이</small><strong>${formatArea(result.length / 1000)} m</strong></div>
    <div><small>사용 면적</small><strong>${formatArea(result.rollArea)} ㎡</strong></div><div><small>잔여 면적</small><strong>${formatArea(result.wasteArea)} ㎡</strong></div></div>
    <dl class="costs">${[['원단비', result.materialCost], ['잉크비', result.inkCost], ['후가공비', result.finishCost], ['작업비', result.labor], ...(result.tariff ? [['배송 원가', result.deliveryCost]] : []), ['제작 차익', result.profit], ['부가세', result.tax]].map(([label, amount]) => `<div><dt>${label}</dt><dd>${formatWon(amount)}</dd></div>`).join('')}</dl>
    ${result.tariff ? `<p class="help">판매 가격표 기준 상품 ${formatWon(result.tariff.products)} · 배송 청구 ${formatWon(result.tariff.chargedShipping)} (입력한 가격 기준)</p>${result.profit < 0 ? '<p class="error" role="alert">판매 공급가가 제작 원가보다 낮습니다. 단가와 작업비를 확인하세요.</p>' : ''}` : ''}
    <div class="total"><small>고객 견적 합계</small><strong>${formatWon(result.total)}</strong></div>
    ${!canSave ? '<p class="empty-note">작업명을 입력하면 저장과 견적서 출력이 열려요.</p>' : ''}
    <div class="summary-actions">${button('preview-current', '견적서 보기', 'eye', '', canSave ? '' : 'disabled')}${button('save-job', '작업 저장', 'save', 'primary', canSave ? '' : 'disabled')}</div>
    <p class="empty-note">규격별 배치 면적 기준입니다. 서로 다른 규격의 합동 배치는 계산하지 않아요.</p>`;
}
function historyView() {
  return head('작업 내역', '저장된 견적의 단가와 변경 이력을 확인하세요.', button('new-job', '새 견적', 'plus', 'primary')) +
    `<section class="sheet"><div class="sheet-head"><h2>저장된 견적</h2></div><div class="sheet-body"><div class="field"><label for="history-search">작업명 검색</label><input id="history-search" data-search value="${escape(query)}" placeholder="작업명 검색"></div></div><div id="history-rows"></div></section>`;
}
function historyRows() {
  const target = $('#history-rows'); if (!target) return;
  const jobs = [...store().jobs].reverse().filter(j => j.draft.title.toLowerCase().includes(query.toLowerCase()));
  target.innerHTML = jobs.length ? `<div class="list-sheet"><table><thead><tr><th>작업명</th><th>버전</th><th>견적 합계</th><th>저장일</th><th>작업</th></tr></thead><tbody>${jobs.map(j => `<tr><td>${escape(j.draft.title)}<br><small>${escape(j.draft.material.name)}</small></td><td>${j.revision}차</td><td>${formatWon(calculateQuote(j.draft, j.draft.material).total)}</td><td>${escape(new Date(j.savedAt).toLocaleDateString('ko-KR'))}</td><td><div class="actions">${button('load-job', '수정', 'edit', 'small', `data-id="${escape(j.id)}"`)}${button('preview-job', '보기', '', 'small', `data-id="${escape(j.id)}"`)}${button('delete-job', '삭제', '', 'small danger', `data-id="${escape(j.id)}"`)}</div></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty-state">저장된 작업이 없어요. 견적 작업실에서 첫 작업을 저장하세요.</p>';
}
function materialView() {
  const materials = store().materials;
  return head('원단 단가표', '업체에서 사용하는 원단과 후가공 단가를 관리하세요.', button('new-material', '원단 등록', 'plus', 'primary')) +
    `<section class="sheet"><div class="sheet-head"><h2>등록 원단</h2></div>${materials.length ? `<div class="list-sheet"><table><thead><tr><th>원단</th><th>폭</th><th>원단비 / ㎡</th><th>잉크비 / ㎡</th><th>타공 / 재봉</th><th>작업</th></tr></thead><tbody>${materials.map(m => `<tr><td>${escape(m.name)}</td><td>${escape(m.width)} mm</td><td>${formatWon(m.materialRate)}</td><td>${formatWon(m.inkRate)}</td><td>${formatWon(m.eyeletRate)} / ${formatWon(m.sewingRate)}</td><td><div class="actions">${button('edit-material', '수정', 'edit', 'small', `data-id="${escape(m.id)}"`)}${button('delete-material', '삭제', '', 'small danger', `data-id="${escape(m.id)}"`)}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty-state">등록된 원단이 없어요. 실제 단가표를 먼저 등록하세요.</p>'}</section>`;
}
function tariffsView() {
  const tariffs = store().tariffs ?? [];
  return head('판매 가격표', '반복 사용하는 가격 공식과 규격별 고정가를 관리하세요.') +
    `<section class="sheet"><div class="sheet-head"><h2>저장한 가격표</h2></div>${tariffs.length ? `<div class="list-sheet"><table><thead><tr><th>가격표</th><th>기준</th><th>작업</th></tr></thead><tbody>${tariffs.map(t => `<tr><td>${escape(t.name)}</td><td>${t.tariff.scope === 'batch' ? '동일 규격 합산' : '장별'} · VAT ${escape(t.vatRate)}%</td><td><div class="actions">${button('apply-pricebook', '견적에 적용', '', 'small', `data-id="${escape(t.id)}"`)}${button('delete-pricebook', '삭제', '', 'small danger', `data-id="${escape(t.id)}"`)}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty-state">견적 작업실에서 업체 판매 가격표를 설정하고 저장하세요.</p>'}</section>`;
}
function render() {
  app.innerHTML = shell(view === 'compose' ? compose() : view === 'history' ? historyView() : view === 'tariffs' ? tariffsView() : materialView());
  if (view === 'compose') updateSummary();
  if (view === 'history') historyRows();
}
function pricebookEditor() {
  priceTariff([], draft.tariff, Number(draft.vatRate));
  if (draft.vatRate === '' || !Number.isFinite(Number(draft.vatRate)) || Number(draft.vatRate) < 0 || Number(draft.vatRate) > 100)
    throw new Error('부가세율을 확인해 주세요.');
  editor.innerHTML = `<div class="dialog-head"><h2 id="editor-title">판매 가격표 저장</h2>${button('close-editor', '닫기', 'close', 'small ghost')}</div><form class="dialog-body stack" id="pricebook-form"><div class="field"><label for="pricebook-name">가격표 이름</label><input id="pricebook-name" name="name" maxlength="60" required></div><p class="error" id="pricebook-error" role="alert"></p><button class="btn primary" type="submit">가격표 저장</button></form>`;
  editor.showModal();
}
function applyPricebook(id) {
  const p = (store().tariffs ?? []).find(t => t.id === id);
  if (!p) throw new Error('가격표를 찾지 못했어요.');
  draft.priceMode = 'tariff'; draft.tariff = clone(p.tariff); draft.vatRate = p.vatRate;
  view = 'compose'; render(); notify('가격표를 적용했어요.');
}
function materialEditor(id = null) {
  const existing = store().materials.find(m => m.id === id);
  const m = existing ?? { name: '', width: '', materialRate: '', inkRate: '', eyeletRate: '0', sewingRate: '0' };
  const input = (label, key, unit, type = 'number') => `<div class="field"><label for="mat-${key}">${label}</label><div class="with-unit"><input id="mat-${key}" name="${key}" type="${type}" ${type === 'number' ? 'min="0" step="any"' : 'maxlength="60"'} value="${escape(m[key])}" required>${unit ? `<span class="unit">${unit}</span>` : ''}</div></div>`;
  editor.innerHTML = `<div class="dialog-head"><h2 id="editor-title">${existing ? '원단 수정' : '원단 등록'}</h2>${button('close-editor', '닫기', 'close', 'small ghost')}</div>
    <form class="dialog-body stack" id="material-form" data-id="${escape(id ?? '')}">${input('원단명', 'name', '', 'text')}${input('원단 폭', 'width', 'mm')}
    <div class="fields-two">${input('원단 단가', 'materialRate', '원/㎡')}${input('잉크 단가', 'inkRate', '원/㎡')}</div>
    <div class="fields-two">${input('타공 단가', 'eyeletRate', '원/장')}${input('재봉 단가', 'sewingRate', '원/장')}</div>
    <p class="help">후가공 비용이 없으면 0원을 입력하세요. 저장한 단가는 이후 견적에 적용됩니다.</p>
    <p class="error" id="material-error" role="alert"></p><button class="btn primary" type="submit">원단 저장</button></form>`;
  editor.showModal();
}
function quotePaper(d, result, revision = 1, savedAt = new Date()) {
  const info = d.quoteInfo ?? {};
  const details = [['공급 업체', info.supplier], ['수신', info.recipient], ['연락처', info.contact], ['유효기간', info.validUntil]].filter(([, v]) => v);
  return `<article class="quote-paper"><h3>제작 견적서</h3><p>${escape(d.title)}</p><p class="help">${escape(new Date(savedAt).toLocaleDateString('ko-KR'))} · ${revision}차 견적</p>
    ${details.length ? `<dl class="costs">${details.map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>` : ''}
    <div class="list-sheet"><table><thead><tr><th>규격</th><th>수량</th><th>후가공</th></tr></thead><tbody>${d.lines.map(l => `<tr><td>${escape(l.width)} × ${escape(l.height)} mm</td><td>${escape(l.qty)}장</td><td>${finishName[l.finish]}</td></tr>`).join('')}</tbody></table></div>
    ${result.tariff?.chargedShipping ? '<p class="help">배송 청구액이 합계에 포함되어 있습니다.</p>' : ''}<div class="total"><small>공급가</small><strong>${formatWon(result.supply)}</strong></div><p>부가세 ${escape(d.vatRate)}% · ${formatWon(result.tax)}</p><div class="total"><small>합계</small><strong>${formatWon(result.total)}</strong></div></article>`;
}
let printContent = '';
function openPreview(d, revision = 1, savedAt = new Date()) {
  const result = calculateQuote(d, d.material);
  printContent = quotePaper(d, result, revision, savedAt);
  preview.innerHTML = `<div class="dialog-head"><h2 id="preview-title">고객용 견적서</h2>${button('close-preview', '닫기', 'close', 'small ghost')}</div>
    <div class="dialog-body">${printContent}<p class="empty-note">내부 원가와 이익률은 고객용 견적서에 표시하지 않아요.</p>
    <div class="dialog-actions">${button('print', '인쇄 또는 PDF 저장', 'print', 'primary')}</div></div>`;
  preview.showModal();
}
function loadDemo() {
  if (demo) { notify('이미 예제 작업 중이에요.'); return; }
  priorDraft = clone(draft);
  const m = { id: 'sample-material', name: '예제 현수막천', width: 1270, materialRate: 2000, inkRate: 500, eyeletRate: 1000, sewingRate: 1500 };
  demoStore = { version: 1, materials: [m], jobs: [] }; demo = true;
  draft = { ...blankDraft(), title: '예제 매장 현수막', materialId: m.id, material: clone(m), lines: [{ width: '1000', height: '2000', qty: '3', finish: 'eyelet', rotate: false }], labor: '8000', margin: '20' };
  view = 'compose'; previewLine = 0; render();
}
function exitDemo() {
  demo = false; demoStore = null; draft = priorDraft ?? blankDraft(); priorDraft = null; view = 'compose'; previewLine = 0; render();
}
function saveJob() {
  if (!draft.title.trim()) throw new Error('작업명을 입력해 주세요.');
  currentQuote();
  if (store().jobs.length >= 500) throw new Error('저장 한도 500건에 도달했습니다.');
  const seriesId = draft.seriesId ?? uid();
  const revision = Math.max(0, ...store().jobs.filter(j => j.seriesId === seriesId).map(j => j.revision)) + 1;
  draft.seriesId = seriesId;
  store().jobs.push({ id: uid(), seriesId, revision, savedAt: new Date().toISOString(), draft: clone(draft) });
  persist(); render(); notify(`${revision}차 작업을 저장했어요.`);
}
function downloadBackup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(realStore, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'banner-quote-backup.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener('input', event => {
  const el = event.target;
  if (el.matches('[data-field]')) {
    const key = el.dataset.field;
    if (key === 'materialId') { draft.materialId = el.value; draft.material = clone(store().materials.find(m => m.id === el.value) ?? null); previewLine = 0; }
    else draft[key] = el.value;
    if (key === 'priceMode') { render(); return; }
    updateSummary();
  } else if (el.matches('[data-price]')) {
    draft.tariff[el.dataset.price] = el.value;
    updateSummary();
  } else if (el.matches('[data-fixed-key]')) {
    draft.tariff.fixed[Number(el.dataset.fixed)][el.dataset.fixedKey] = el.value;
    updateSummary();
  } else if (el.matches('[data-info]')) {
    (draft.quoteInfo ??= {})[el.dataset.info] = el.value;
  } else if (el.matches('[data-tariff-select]')) {
    if (el.value) applyPricebook(el.value);
  } else if (el.matches('[data-line-field]')) {
    const line = draft.lines[Number(el.dataset.line)];
    if (line) line[el.dataset.lineField] = el.type === 'checkbox' ? el.checked : el.value;
    updateSummary();
  } else if (el.matches('[data-preview-line]')) { previewLine = Number(el.value); updateSummary(); }
  else if (el.matches('[data-search]')) { query = el.value; historyRows(); }
});
document.addEventListener('submit', event => {
  if (event.target.id === 'pricebook-form') {
    event.preventDefault();
    try {
      const name = new FormData(event.target).get('name').trim();
      const tariffs = store().tariffs ??= [];
      if (!name || name.length > 60 || tariffs.length >= 100) throw new Error('이름과 저장 한도를 확인해 주세요.');
      if (tariffs.some(t => t.name === name)) throw new Error('같은 이름의 가격표가 있습니다. 다른 이름을 입력하세요.');
      priceTariff([], draft.tariff, Number(draft.vatRate));
      tariffs.push({ id: uid(), name, tariff: clone(draft.tariff), vatRate: draft.vatRate });
      persist(); editor.close(); render(); notify('판매 가격표를 저장했어요.');
    } catch (error) { $('#pricebook-error').textContent = error.message; }
    return;
  }
  if (event.target.id !== 'material-form') return;
  event.preventDefault();
  const form = event.target, id = form.dataset.id, values = Object.fromEntries(new FormData(form));
  try {
    const material = validateMaterial({ ...values, id: id || uid() });
    if (!id && store().materials.length >= 100) throw new Error('원단은 100개까지 등록할 수 있어요.');
    if (id) store().materials = store().materials.map(m => m.id === id ? material : m);
    else store().materials.push(material);
    if (!id && view === 'compose') { draft.materialId = material.id; draft.material = clone(material); }
    persist(); editor.close(); render(); notify('원단 단가를 저장했어요.');
  } catch (error) { $('#material-error').textContent = error.message; }
});
document.addEventListener('change', async event => {
  const el = event.target;
  if (el.id !== 'backup-file' || !el.files[0]) return;
  const file = el.files[0]; el.value = '';
  try {
    if (file.size > 2_000_000) throw new Error('백업 파일은 2MB 이하여야 해요.');
    const incoming = validateStore(JSON.parse(await file.text()));
    if (!confirm('현재 브라우저의 원단과 작업 내역을 백업 내용으로 교체할까요?')) return;
    realStore = incoming; persist(); draft = blankDraft(); view = 'history'; query = ''; render(); notify('백업을 불러왔어요.');
  } catch (error) { notify(error.message || '백업을 읽지 못했어요.'); }
});
document.addEventListener('click', event => {
  const el = event.target.closest('[data-action]'); if (!el || el.disabled) return;
  const action = el.dataset.action, id = el.dataset.id;
  try {
    if (action === 'nav') { view = el.dataset.view; query = ''; render(); }
    else if (action === 'demo') loadDemo();
    else if (action === 'exit-demo') exitDemo();
    else if (action === 'new-material') materialEditor();
    else if (action === 'edit-material') materialEditor(id);
    else if (action === 'close-editor') editor.close();
    else if (action === 'save-pricebook') pricebookEditor();
    else if (action === 'apply-pricebook') applyPricebook(id);
    else if (action === 'delete-pricebook') {
      if (confirm('판매 가격표를 삭제할까요? 저장된 견적은 유지됩니다.')) {
        store().tariffs = (store().tariffs ?? []).filter(t => t.id !== id); persist(); render();
      }
    }
    else if (action === 'close-preview') preview.close();
    else if (action === 'refresh-material') { draft.material = clone(store().materials.find(m => m.id === draft.materialId)); render(); notify('최신 단가를 적용했어요.'); }
    else if (action === 'add-line' && draft.lines.length < 20) { draft.lines.push(blankLine()); render(); }
    else if (action === 'remove-line' && draft.lines.length > 1) { draft.lines.splice(Number(el.dataset.index), 1); previewLine = 0; render(); }
    else if (action === 'add-fixed' && draft.tariff.fixed.length < 20) {
      draft.tariff.fixed.push({ width: '', height: '', finish: 'none', unit: '' }); render();
      const details = $('.tariff-fields details'); if (details) details.open = true;
    }
    else if (action === 'remove-fixed') {
      draft.tariff.fixed.splice(Number(el.dataset.index), 1); render();
      const details = $('.tariff-fields details'); if (details) details.open = true;
    }
    else if (action === 'save-job') saveJob();
    else if (action === 'preview-current') openPreview(draft, draft.seriesId ? Math.max(1, ...store().jobs.filter(j => j.seriesId === draft.seriesId).map(j => j.revision)) : 1);
    else if (action === 'new-job') { if (draft.title && !confirm('작성 중인 견적을 새 견적으로 바꿀까요?')) return; draft = blankDraft(); view = 'compose'; previewLine = 0; render(); }
    else if (action === 'load-job' || action === 'preview-job' || action === 'delete-job') {
      const job = store().jobs.find(j => j.id === id); if (!job) throw new Error('작업을 찾지 못했어요.');
      if (action === 'load-job') { if (draft.title && !confirm('작성 중인 견적을 선택한 작업으로 바꿀까요?')) return; draft = clone(job.draft); view = 'compose'; previewLine = 0; render(); }
      else if (action === 'preview-job') openPreview(job.draft, job.revision, job.savedAt);
      else if (confirm('이 버전의 작업 기록을 삭제할까요?')) { store().jobs = store().jobs.filter(j => j.id !== id); persist(); render(); }
    }
    else if (action === 'delete-material') {
      if (confirm('원단 단가를 삭제할까요? 기존 견적의 단가 기록은 유지됩니다.')) {
        store().materials = store().materials.filter(m => m.id !== id); persist(); render();
      }
    }
    else if (action === 'print') { $('#print-sheet').innerHTML = printContent; preview.close(); window.print(); }
    else if (action === 'export') downloadBackup();
    else if (action === 'import') { if (demo) { notify('실제 작업으로 돌아간 뒤 백업을 불러오세요.'); return; } $('#backup-file').click(); }
  } catch (error) { notify(error.message || '작업을 처리하지 못했어요.'); }
});
render();
if (storageIssue) notify('기존 저장 자료를 읽지 못했어요. 백업 파일을 확인해 주세요.');
