import test from 'node:test';
import assert from 'node:assert/strict';
import { economics, cashflow, discountedValue, sustainedPayback } from '../research/economics.mjs';

test('결제·획득·지원·고정비를 반영한 손익분기점을 계산한다', () => {
  const e = economics();
  assert.equal(Math.round(e.net), 30000); assert.equal(Math.round(e.fee), 1122); assert.equal(e.fixed, 627500);
  assert.equal(Math.round(e.contribution), 19753); assert.equal(e.breakEven, 32);
  assert.equal(Math.round(e.profit(31)), -15157); assert.equal(Math.round(e.profit(32)), 4596);
  assert.equal(Math.round(e.profit(50)), 360150); assert.equal(e.maxCustomers, 138);
});
test('지원 시간이 늘어나면 수익분기와 운영 가능 고객 수가 역전된다', () => {
  const e = economics({ supportMinutes: 40 });
  assert.equal(Math.round(e.contribution), 14753); assert.equal(e.breakEven, 43); assert.equal(e.maxCustomers, 76);
  assert.equal(economics({ supportMinutes: 60 }).breakEven, 65);
  assert.equal(economics({ price: 11000, supportMinutes: 40 }).breakEven, null);
});
test('초기 획득과 결제비를 포함한 현금흐름과 인력 한도를 확인한다', () => {
  const rows = cashflow(6, 60);
  assert.equal(rows[0].active, 6);
  assert.equal(Math.round(rows[0].cash), 6 * (30000 - 1122 - 5000) - 6 * 82500 - 600000 - 330000 - 1800000);
  assert.equal(rows.find(x => x.cash >= 0).month, 10);
  assert.equal(sustainedPayback(rows), 23);
  assert.equal(rows.some(x => x.overCapacity), false);
  assert.equal(cashflow(10, 60).find(x => x.overCapacity).month, 20);
  const limited = cashflow(6, 60, {}, { qualifiedPool: 1000, conversion: 0.1 });
  assert.equal(limited.reduce((sum, row) => sum + row.acquired, 0), 100);
  assert.equal(limited[17].acquired, 0);
  assert.equal(limited.some(x => x.cumulative >= 0), true);
  assert.equal(sustainedPayback(limited), null);
  assert.equal(cashflow(6, 1, {}, { conversion: 0 })[0].acquired, 0);
  assert.equal(Math.round(discountedValue(rows, 0.12)), 33703970);
  assert.equal(Math.round(discountedValue(rows, 0.20)), 25879249);
  assert.equal(discountedValue(rows, 0), rows.at(-1).cumulative);
  assert.equal(cashflow(6, 60, { supportMinutes: 30 }).find(x => x.overCapacity).month, 31);
  assert.equal(sustainedPayback(cashflow(6, 60, { churn: 0.08 })), 31);
});
