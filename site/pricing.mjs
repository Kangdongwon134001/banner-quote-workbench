const EPS = 1e-9;
const num = (v, label, min, max) => {
  if (v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < min || Number(v) > max)
    throw new Error(`${label} 값을 확인해 주세요.`);
  return Number(v);
};
export const blankTariff = () => ({ method: 'base', basis: 'supply', scope: 'sheet', minArea: '1', step: '0.5',
  base: '', rate: '', eyelet: '0', eyeletBasis: 'sheet', sewing: '0', sewingBasis: 'sheet',
  shipping: '0', shippingFreeAt: '0', deliveryCost: '0', fixed: [] });

// Each line represents an identical-size batch. Minimum and rounding apply to
// the combined area, then per-sheet finishes are added. Prices share one basis.
export function priceTariff(rows, raw, vatRate) {
  if (!raw || !['base', 'threshold'].includes(raw.method) || !['supply', 'inclusive'].includes(raw.basis) || !['sheet', 'batch'].includes(raw.scope))
    throw new Error('판매 가격 기준을 확인해 주세요.');
  const minArea = num(raw.minArea, '최소·기준 면적', 0, 400);
  const step = num(raw.step, '면적 올림 단위', 0, 400);
  const base = num(raw.base, '기본료', 0, 1e8), rate = num(raw.rate, '면적 단가', 0, 1e8);
  const shipping = num(raw.shipping, '배송 청구액', 0, 1e8);
  const freeAt = num(raw.shippingFreeAt, '무료 배송 기준', 0, 1e10);
  const deliveryCost = num(raw.deliveryCost, '실제 배송 원가', 0, 1e8);
  const finish = {};
  for (const key of ['eyelet', 'sewing']) {
    if (!['sheet', 'area'].includes(raw[key + 'Basis'])) throw new Error('후가공 단위를 확인해 주세요.');
    finish[key] = { amount: num(raw[key], '후가공 추가료', 0, 1e8), basis: raw[key + 'Basis'] };
  }
  if (!Array.isArray(raw.fixed) || raw.fixed.length > 20) throw new Error('규격 고정가를 확인해 주세요.');
  const keys = new Set();
  const fixed = raw.fixed.map(f => {
    const width = num(f.width, '고정가 가로', 1, 20000), height = num(f.height, '고정가 세로', 1, 20000);
    if (!['none', 'eyelet', 'sewing'].includes(f.finish)) throw new Error('고정가 후가공을 확인해 주세요.');
    const key = `${Math.min(width, height)}:${Math.max(width, height)}:${f.finish}`;
    if (keys.has(key)) throw new Error('같은 규격과 후가공의 고정가가 중복됩니다.');
    keys.add(key);
    return { key, unit: num(f.unit, '장당 고정가', 0, 1e8) };
  });
  const lines = rows.map(row => {
    const area = raw.scope === 'sheet' ? row.printArea / row.qty : row.printArea;
    const billedArea = Math.max(minArea, step > 0 ? Math.ceil((area - EPS) / step) * step : area);
    const key = `${Math.min(row.width, row.height)}:${Math.max(row.width, row.height)}:${row.finish}`;
    const override = fixed.find(f => f.key === key);
    const f = finish[row.finish];
    const multiplier = raw.scope === 'sheet' ? row.qty : 1;
    const finishCharge = !f ? 0 : f.amount * (f.basis === 'area' ? billedArea * multiplier : row.qty);
    const production = raw.method === 'base'
      ? (base + Math.max(0, billedArea - minArea) * rate) * multiplier
      : (billedArea <= minArea + EPS ? base : billedArea * rate) * multiplier;
    // Fixed prices and per-sheet finish charges are per sheet. Area-based
    // finish charges use the billed area for the entire batch.
    const amount = override ? override.unit * row.qty : production + finishCharge;
    return { billedArea, fixed: !!override, amount: Math.ceil(amount - EPS) };
  });
  const products = lines.reduce((sum, line) => sum + line.amount, 0);
  const chargedShipping = freeAt > 0 && products >= freeAt ? 0 : shipping;
  const amount = products + chargedShipping;
  if (!Number.isSafeInteger(amount) || amount > 1e12) throw new Error('판매 금액이 계산 한도를 넘었습니다.');
  const supply = raw.basis === 'inclusive' ? Math.round(amount / (1 + vatRate / 100)) : amount;
  const tax = raw.basis === 'inclusive' ? amount - supply : Math.round(supply * vatRate / 100);
  return { lines, products, chargedShipping, deliveryCost, supply, tax, total: supply + tax };
}
