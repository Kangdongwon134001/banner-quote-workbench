import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateQuote, layoutLine, validateMaterial } from '../site/model.mjs';

const material = { id: 'roll-1', name: '현수막천', width: 1270, materialRate: 2000, inkRate: 500, eyeletRate: 1000, sewingRate: 1500 };
const line = { width: 1000, height: 2000, qty: 3, finish: 'eyelet', rotate: false };
const draft = { title: '매장 현수막', lines: [line], edge: 0, gap: 0, lead: 0, labor: 8000, margin: 20, vatRate: 10 };

test('규격, 원단 사용량, 원가와 공급가를 함께 계산한다', () => {
  const r = calculateQuote(draft, material);
  assert.equal(r.length, 6000);
  assert.equal(r.printArea, 6);
  assert.equal(r.rollArea, 7.62);
  assert.equal(r.materialCost, 15240);
  assert.equal(r.inkCost, 3000);
  assert.equal(r.finishCost, 3000);
  assert.equal(r.cost, 29240);
  assert.equal(r.supply, 36550);
  assert.equal(r.tax, 3655);
  assert.equal(r.total, 40205);
});

test('회전 허용 시 들어가는 방향을 선택한다', () => {
  const row = layoutLine({ width: 1400, height: 800, qty: 2, rotate: true }, material, draft);
  assert.equal(row.rotated, true);
  assert.equal(row.length, 2800);
  assert.throws(() => layoutLine({ width: 1400, height: 800, qty: 2, rotate: false }, material, draft), /원단 폭/);
});

test('여백과 간격, 앞뒤 여유를 실제 원단 길이에 반영한다', () => {
  const row = layoutLine({ width: 400, height: 1000, qty: 5, rotate: false }, material, { edge: 50, gap: 20, lead: 30 });
  assert.equal(row.columns, 2);
  assert.equal(row.rows, 3);
  assert.equal(row.length, 3100);
  assert.ok(row.wasteArea > 0);
});

test('여러 규격은 개별 배치해 비용을 합산한다', () => {
  const r = calculateQuote({ ...draft, lines: [line, { ...line, qty: 1, finish: 'sewing' }] }, material);
  assert.equal(r.rows.length, 2);
  assert.equal(r.length, 8000);
  assert.equal(r.finishCost, 4500);
  assert.equal(r.labor, 8000);
});

test('세율과 이익률 0을 지원한다', () => {
  const r = calculateQuote({ ...draft, margin: 0, vatRate: 0 }, material);
  assert.equal(r.supply, r.cost);
  assert.equal(r.total, r.cost);
});

test('원단 폭과 간격 때문에 배치할 수 없으면 오류를 낸다', () => {
  assert.throws(() => calculateQuote({ ...draft, edge: 700 }, material), /여백/);
  assert.throws(() => calculateQuote({ ...draft, edge: 140 }, material), /원단 폭/);
});

test('빈 값, 음수, 소수 수량과 허용 범위를 벗어난 값을 거부한다', () => {
  for (const bad of ['', -1, Infinity, NaN, 0]) {
    assert.throws(() => calculateQuote({ ...draft, lines: [{ ...line, width: bad }] }, material));
  }
  assert.throws(() => calculateQuote({ ...draft, lines: [{ ...line, qty: 1.5 }] }, material));
  assert.throws(() => calculateQuote({ ...draft, margin: 100 }, material));
  assert.throws(() => calculateQuote({ ...draft, labor: '' }, material));
  assert.throws(() => calculateQuote({ ...draft, lines: [] }, material));
});

test('등록 원단과 후가공 유형을 검증한다', () => {
  assert.throws(() => validateMaterial({ ...material, name: ' ' }));
  assert.throws(() => validateMaterial({ ...material, materialRate: -10 }));
  assert.throws(() => calculateQuote({ ...draft, lines: [{ ...line, finish: 'unknown' }] }, material));
});
