import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateQuote } from '../site/model.mjs';
import { blankTariff } from '../site/pricing.mjs';

test('공개 원단 가격과 별도 가정을 결합한 배치 원가를 검산한다', () => {
  // 오칼라 표시가 133,320원(VAT 포함), 120yd, 폭 1.27m 가정.
  const area = 1.27 * 120 * 0.9144;
  const material = { name: '일반 원단', width: 1270, materialRate: 121200 / area,
    inkRate: 500, eyeletRate: 1000, sewingRate: 1500 };
  const draft = { lines: [{ width: 1000, height: 2000, qty: 3, finish: 'eyelet' }],
    edge: 0, gap: 0, lead: 0, labor: 8000, vatRate: 10, priceMode: 'tariff',
    tariff: { ...blankTariff(), scope: 'batch', base: 6000, rate: 6000, eyelet: 1100 } };
  const q = calculateQuote(draft, material);
  assert.equal(q.materialCost, 6628); assert.equal(q.cost, 20628);
  assert.equal(q.supply, 39300); assert.equal(q.profit, 18672); assert.equal(q.total, 43230);
});
