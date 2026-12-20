import test from 'node:test';
import assert from 'node:assert/strict';
import { blankTariff, priceTariff } from '../site/pricing.mjs';
import { calculateQuote } from '../site/model.mjs';

const row = (width, height, qty = 1, finish = 'none') => ({ width, height, qty, finish, printArea: width * height * qty / 1e6 });
const haha = { ...blankTariff(), scope: 'batch', base: 6000, rate: 6000, eyelet: 1100, sewing: 2000, sewingBasis: 'area',
  fixed: [3000, 5000].flatMap((width, i) => ['none', 'eyelet'].map(finish => ({ width, height: i ? 900 : 700, finish, unit: i ? 16800 : 13500 }))) };

test('하하팩토리 공개 가격표의 비규격·규격 16건과 공급가가 일치한다', () => {
  // https://hahafactory.kr/services/banner-cloth and /products/16
  const cases = [
    [1000, 1000, 'none', 6000], [1000, 1000, 'eyelet', 7100], [1000, 1000, 'sewing', 8000],
    [2000, 1000, 'none', 12000], [2000, 1000, 'eyelet', 13100], [2000, 1000, 'sewing', 16000],
    [4000, 900, 'none', 24000], [4000, 900, 'eyelet', 25100], [4000, 900, 'sewing', 32000],
    [6000, 900, 'none', 33000], [6000, 900, 'eyelet', 34100], [6000, 900, 'sewing', 44000],
    [3000, 700, 'none', 13500], [3000, 700, 'eyelet', 13500], [5000, 900, 'none', 16800], [5000, 900, 'eyelet', 16800]
  ];
  for (const [w, h, f, expected] of cases) {
    const q = priceTariff([row(w, h, 1, f)], haha, 10);
    assert.equal(q.supply, expected, `${w}×${h} ${f}`);
    assert.equal(q.total, expected + Math.round(expected * 0.1));
  }
});

test('현수막드림 공개 예시와 배송·부가세 포함 가격을 재현한다', () => {
  const policy = { ...blankTariff(), basis: 'inclusive', base: 10000, rate: 10000, step: 0, eyelet: 1000, sewing: 10000, shipping: 3500, shippingFreeAt: 100000 };
  assert.equal(priceTariff([row(5000, 900)], policy, 10).products, 45000);
  assert.equal(priceTariff([row(1000, 1000)], policy, 10).total, 13500);
  assert.equal(priceTariff([row(5000, 900, 3)], policy, 10).total, 135000);
  const q = priceTariff([row(1000, 1000, 2, 'eyelet')], policy, 10);
  assert.equal(q.total, 25500); assert.equal(q.supply + q.tax, q.total);
});

test('디프린팅 공개 기준의 경계와 별도 배송비를 재현한다', () => {
  const p = { ...blankTariff(), method: 'threshold', minArea: 2, step: 0, base: 15000, rate: 8000, shipping: 4000 };
  assert.equal(priceTariff([row(1000, 1000)], p, 10).supply, 19000);
  assert.equal(priceTariff([row(2000, 1000)], p, 10).supply, 19000);
  assert.equal(priceTariff([row(3000, 1000)], p, 10).supply, 28000);
});

test('같은 규격 합산, 장별 올림, 고정가와 가격 오류를 확인한다', () => {
  const small = row(600, 1000, 2, 'eyelet');
  assert.equal(priceTariff([small], haha, 10).supply, 11200);
  assert.equal(priceTariff([small], { ...haha, scope: 'sheet' }, 10).supply, 14200);
  assert.equal(priceTariff([row(700, 3100, 2, 'eyelet')], haha, 10).supply, 29200);
  assert.throws(() => priceTariff([small], { ...haha, rate: '' }, 10));
  assert.throws(() => priceTariff([small], { ...haha, fixed: [...haha.fixed, haha.fixed[0]] }, 10));
});

test('판매 가격이 원가보다 낮으면 손실을 그대로 표시할 수 있다', () => {
  const material = { name: '시험', width: 1270, materialRate: 2000, inkRate: 500, eyeletRate: 1000, sewingRate: 1500 };
  const draft = { lines: [{ width: 1000, height: 1000, qty: 1, finish: 'none' }], edge: 0, gap: 0, lead: 0,
    labor: 8000, vatRate: 10, priceMode: 'tariff', tariff: { ...blankTariff(), base: 6000, rate: 6000, deliveryCost: 1000 } };
  const q = calculateQuote(draft, material);
  assert.equal(q.cost, 12040); assert.equal(q.supply, 6000); assert.equal(q.profit, -6040);
});
