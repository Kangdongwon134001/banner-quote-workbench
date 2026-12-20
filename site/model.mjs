import { priceTariff } from './pricing.mjs';
const EPS = 1e-9;
const number = (value, name, min, max, integer = false) => {
  if (value === '' || value === null || value === undefined) throw new Error(`${name}을(를) 입력해 주세요.`);
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n)))
    throw new Error(`${name} 범위를 확인해 주세요.`);
  return n;
};
const ceil = n => Math.ceil(n - EPS);

export function validateMaterial(input) {
  const name = String(input?.name ?? '').trim();
  if (!name || name.length > 60) throw new Error('원단명은 1~60자로 입력해 주세요.');
  return {
    id: String(input.id ?? ''), name,
    width: number(input.width, '원단 폭', 1, 20000),
    materialRate: number(input.materialRate, '원단 단가', 0, 100000000),
    inkRate: number(input.inkRate, '잉크 단가', 0, 100000000),
    eyeletRate: number(input.eyeletRate, '타공 단가', 0, 100000000),
    sewingRate: number(input.sewingRate, '재봉 단가', 0, 100000000)
  };
}

export function layoutLine(line, material, options) {
  const width = number(line.width, '가로', 1, 20000);
  const height = number(line.height, '세로', 1, 20000);
  const qty = number(line.qty, '수량', 1, 1000, true);
  const edge = number(options.edge, '양쪽 여백', 0, 5000);
  const gap = number(options.gap, '장 사이 간격', 0, 5000);
  const lead = number(options.lead, '시작·끝 여유', 0, 5000);
  const usable = material.width - 2 * edge;
  if (usable <= 0) throw new Error('양쪽 여백이 원단 폭보다 큽니다.');
  const variants = [[width, height, false]];
  if (line.rotate && width !== height) variants.push([height, width, true]);
  const choices = variants.flatMap(([w, h, rotated]) => {
    const columns = Math.min(qty, Math.floor((usable + gap + EPS) / (w + gap)));
    if (columns < 1) return [];
    const rows = Math.ceil(qty / columns);
    const length = rows * h + (rows - 1) * gap + 2 * lead;
    return [{ width: w, height: h, columns, rows, length, rotated }];
  }).sort((a, b) => a.length - b.length || Number(a.rotated) - Number(b.rotated));
  if (!choices.length) throw new Error('선택한 원단 폭에 규격이 들어가지 않습니다.');
  const layout = choices[0];
  const printArea = width * height * qty / 1e6;
  const rollArea = material.width * layout.length / 1e6;
  return { ...layout, qty, edge, gap, lead, printArea, rollArea,
    wasteArea: Math.max(0, rollArea - printArea), wasteRate: rollArea ? Math.max(0, 1 - printArea / rollArea) * 100 : 0 };
}

export function calculateQuote(draft, inputMaterial) {
  const material = validateMaterial(inputMaterial);
  if (!Array.isArray(draft?.lines) || !draft.lines.length || draft.lines.length > 20) throw new Error('규격은 1~20개까지 입력할 수 있습니다.');
  const labor = number(draft.labor, '작업비', 0, 100000000);
  const mode = draft.priceMode ?? 'cost';
  if (!['cost', 'tariff'].includes(mode)) throw new Error('가격 계산 방식을 확인해 주세요.');
  const margin = mode === 'cost' ? number(draft.margin, '목표 이익률', 0, 95) : 0;
  const vatRate = number(draft.vatRate, '부가세율', 0, 100);
  const rows = draft.lines.map((line, index) => {
    if (!['none', 'eyelet', 'sewing'].includes(line.finish)) throw new Error(`${index + 1}번 후가공을 확인해 주세요.`);
    const layout = layoutLine(line, material, draft);
    const materialCost = ceil(layout.rollArea * material.materialRate);
    const inkCost = ceil(layout.printArea * material.inkRate);
    const finishCost = ceil(layout.qty * (line.finish === 'eyelet' ? material.eyeletRate : line.finish === 'sewing' ? material.sewingRate : 0));
    return { ...layout, finish: line.finish, materialCost, inkCost, finishCost };
  });
  const sum = key => rows.reduce((total, row) => total + row[key], 0);
  const materialCost = sum('materialCost'), inkCost = sum('inkCost'), finishCost = sum('finishCost');
  const tariff = mode === 'tariff' ? priceTariff(rows, draft.tariff, vatRate) : null;
  const deliveryCost = tariff?.deliveryCost ?? 0;
  const cost = materialCost + inkCost + finishCost + labor + deliveryCost;
  const supply = tariff?.supply ?? ceil(cost / (1 - margin / 100));
  if (!Number.isSafeInteger(supply) || supply > 1e12) throw new Error('견적 금액이 계산 한도를 넘었습니다.');
  const tax = tariff?.tax ?? Math.round(supply * vatRate / 100);
  return { rows, materialCost, inkCost, finishCost, labor, deliveryCost, cost, margin, supply, tax, total: supply + tax, tariff,
    profit: supply - cost, printArea: sum('printArea'), rollArea: sum('rollArea'), wasteArea: sum('wasteArea'),
    length: sum('length') };
}

export const formatWon = n => new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 }).format(n) + '원';
export const formatArea = n => new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(n);
