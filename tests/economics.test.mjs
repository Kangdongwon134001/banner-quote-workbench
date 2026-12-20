import test from 'node:test';
import assert from 'node:assert/strict';
import { economics, cashflow, discountedValue } from '../research/economics.mjs';

test('결제·획득·지원·고정비를 반영한 손익분기점을 계산한다', () => {
  const e = economics();
  assert.equal(e.net, 20000); assert.equal(e.fee, 748); assert.equal(e.fixed, 627500);
  assert.equal(e.contribution, 10127); assert.equal(e.breakEven, 62);
  assert.equal(e.profit(61), -9753); assert.equal(e.profit(62), 374);
  assert.equal(e.profit(50), -121150); assert.equal(e.maxCustomers, 138);
});
test('지원 시간이 늘어나면 수익분기와 운영 가능 고객 수가 역전된다', () => {
  const e = economics({ supportMinutes: 40 });
  assert.equal(e.contribution, 5127); assert.equal(e.breakEven, 123); assert.equal(e.maxCustomers, 76);
  assert.equal(economics({ supportMinutes: 60 }).breakEven, 4941);
  assert.equal(economics({ price: 11000, supportMinutes: 40 }).breakEven, null);
});
test('초기 획득과 결제비를 포함한 현금흐름과 인력 한도를 확인한다', () => {
  const rows = cashflow(6, 60);
  assert.equal(rows[0].active, 6);
  assert.equal(rows[0].cash, 6 * (20000 - 748 - 5000) - 6 * 82500 - 600000 - 330000);
  assert.equal(rows.find(x => x.cash >= 0).month, 20);
  assert.equal(rows.find(x => x.cumulative >= 0).month, 51);
  assert.equal(rows.some(x => x.overCapacity), false);
  assert.equal(cashflow(10, 60).find(x => x.overCapacity).month, 20);
  const limited = cashflow(6, 60, {}, { qualifiedPool: 1000, conversion: 0.1 });
  assert.equal(limited.reduce((sum, row) => sum + row.acquired, 0), 100);
  assert.equal(limited[17].acquired, 0);
  assert.equal(limited.some(x => x.cumulative >= 0), false);
  assert.equal(cashflow(6, 1, {}, { conversion: 0 })[0].acquired, 0);
  assert.equal(Math.round(discountedValue(rows, 0.12)), 792028);
  assert.equal(Math.round(discountedValue(rows, 0.20)), -985593);
  assert.equal(discountedValue(rows, 0), rows.at(-1).cumulative);
  assert.equal(cashflow(6, 60, { supportMinutes: 30 }).find(x => x.overCapacity).month, 31);
  assert.equal(cashflow(6, 60, { churn: 0.08 }).some(x => x.cumulative >= 0), false);
});
