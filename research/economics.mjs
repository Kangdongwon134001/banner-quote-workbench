import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const defaults = Object.freeze({ price: 33000, vat: 0.10, cardRate: 0.034,
  setupPrice: 0,
  initialInvestment: 1800000, variableCost: 0,
  supportMinutes: 20, laborPerHour: 15000, churn: 0.05, onboardingHours: 1.5,
  extraAcquisition: 60000, infrastructure: 100000, promotion: 150000, maintenance: 350000,
  pgJoin: 220000, pgAnnual: 110000, capacityHours: 80 });

export function economics(overrides = {}) {
  const a = { ...defaults, ...overrides };
  if (Object.values(a).some(v => !Number.isFinite(v) || v < 0) || a.churn > 1 || a.vat > 1 || a.cardRate > 1)
    throw new Error('가정의 범위를 확인해 주세요.');
  const net = a.price / (1 + a.vat), fee = a.price * a.cardRate;
  const support = a.supportMinutes / 60 * a.laborPerHour;
  const onboarding = a.onboardingHours * a.laborPerHour;
  const fixed = a.infrastructure + a.promotion + a.maintenance + (a.pgJoin + a.pgAnnual) / 12;
  const setupNet = a.setupPrice / (1 + a.vat) - a.setupPrice * a.cardRate;
  const contribution = net - fee - support - a.variableCost - a.churn * (onboarding + a.extraAcquisition - setupNet);
  const breakEven = contribution > 0 ? Math.ceil(fixed / contribution) : null;
  const capacity = a.supportMinutes / 60 + a.churn * a.onboardingHours;
  const availableHours = a.capacityHours - (a.laborPerHour ? a.maintenance / a.laborPerHour : 0);
  const maxCustomers = capacity > 0 ? Math.max(0, Math.floor(availableHours / capacity)) : null;
  return { assumptions: a, net, fee, support, onboarding, setupNet, fixed, contribution, breakEven, maxCustomers,
    profit: customers => customers * contribution - fixed };
}

// Expected cohort sizes can be fractional. VAT is reserved and recoverable
// input VAT is excluded. New users pay immediately; churn starts next month.
export function cashflow(newPerMonth, months = 24, overrides = {}, { qualifiedPool = Infinity, conversion = 0.1, enforceCapacity = false } = {}) {
  const e = economics(overrides), a = e.assumptions;
  if (!Number.isFinite(newPerMonth) || newPerMonth < 0 || !Number.isInteger(months) || months < 1
    || !(qualifiedPool === Infinity || Number.isFinite(qualifiedPool) && qualifiedPool >= 0)
    || !Number.isFinite(conversion) || conversion < 0 || conversion > 1)
    throw new Error('기간과 잠재 고객 조건을 확인해 주세요.');
  let active = 0, cumulative = 0, peakDeficit = 0, remaining = conversion === 0 ? 0 : qualifiedPool * conversion;
  return Array.from({ length: months }, (_, i) => {
    const retained = active * (1 - a.churn), supportHours = a.supportMinutes / 60;
    const maintenanceHours = a.laborPerHour ? a.maintenance / a.laborPerHour : 0;
    const perNewHours = supportHours + a.onboardingHours;
    const room = perNewHours ? Math.max(0, (a.capacityHours - maintenanceHours - retained * supportHours) / perNewHours) : Infinity;
    const requested = Math.min(newPerMonth, remaining);
    const acquired = enforceCapacity ? Math.min(requested, room) : requested;
    remaining -= acquired;
    active = retained + acquired;
    const operating = a.infrastructure + a.promotion + a.maintenance;
    const pg = i % 12 === 0 ? a.pgAnnual : 0;
    const join = i === 0 ? a.pgJoin + a.initialInvestment : 0;
    const cash = active * (e.net - e.fee - e.support - a.variableCost) - acquired * (e.onboarding + a.extraAcquisition - e.setupNet) - operating - pg - join;
    cumulative += cash; peakDeficit = Math.max(peakDeficit, -cumulative);
    const hours = active * a.supportMinutes / 60 + acquired * a.onboardingHours
      + (a.laborPerHour ? a.maintenance / a.laborPerHour : 0);
    return { month: i + 1, acquired, unserved: requested - acquired, active, cash, cumulative, peakDeficit, hours,
      overCapacity: hours > a.capacityHours + 1e-9 };
  });
}

// Monthly end-of-period cash flows, discounted at an effective annual rate.
export function discountedValue(rows, annualRate) {
  if (!Number.isFinite(annualRate) || annualRate <= -1) throw new Error('할인율을 확인해 주세요.');
  return rows.reduce((sum, row) => sum + row.cash / (1 + annualRate) ** (row.month / 12), 0);
}

export function sustainedPayback(rows) {
  let month = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].cumulative < 0) break;
    month = rows[i].month;
  }
  return month;
}

function report() {
  const scenarios = [
    ['월 22,000원', { price: 22000 }], ['획득비 제외', { extraAcquisition: 0 }],
    ['기준', {}], ['지원 증가', { supportMinutes: 40 }],
    ['보수', { supportMinutes: 60 }], ['낙관', { supportMinutes: 10, churn: 0.03 }],
    ['초기 설정비 99,000원 가정', { setupPrice: 99000 }]
  ].map(([name, opts]) => {
    const e = economics(opts);
    return { name, fixed: e.fixed, contribution: e.contribution, breakEven: e.breakEven,
      maxCustomers: e.maxCustomers, profit50: e.profit(50), profit100: e.profit(100) };
  });
  const ramp = [5, 6, 8, 10, 20].map(n => {
    const rows = cashflow(n, 60);
    return { newPerMonth: n, active12: rows[11].active, cash12: rows[11].cash,
      cumulative12: rows[11].cumulative, peakDeficit60: rows[59].peakDeficit,
      firstPositiveMonth: rows.find(r => r.cash >= 0)?.month ?? null,
      paybackMonth: sustainedPayback(rows),
      hours12: rows[11].hours, firstCapacityBreach: rows.find(r => r.overCapacity)?.month ?? null };
  });
  const finitePool = [0.05, 0.1, 0.2].map(conversion => {
    const rows = cashflow(6, 60, {}, { qualifiedPool: 1000, conversion });
    return { qualifiedPool: 1000, conversion, acquired60: rows.reduce((s, r) => s + r.acquired, 0),
      cumulative60: rows[59].cumulative, peakDeficit60: rows[59].peakDeficit,
      firstPositiveCumulativeMonth: rows.find(r => r.cumulative >= 0)?.month ?? null,
      paybackMonth: sustainedPayback(rows) };
  });
  const stress = [
    ['기준', {}], ['이탈률 8%', { churn: 0.08 }], ['추가 획득비 12만 원', { extraAcquisition: 120000 }],
    ['지원 30분', { supportMinutes: 30 }], ['유지보수비 20% 증가', { maintenance: 420000 }]
  ].map(([name, opts]) => {
    const rows = cashflow(6, 60, opts), e = economics(opts);
    return { name, breakEven: e.breakEven, maxCustomers: e.maxCustomers,
      npv12: discountedValue(rows, 0.12), npv20: discountedValue(rows, 0.20),
      paybackMonth: sustainedPayback(rows),
      firstCapacityBreach: rows.find(r => r.overCapacity)?.month ?? null };
  });
  return { assumptions: defaults, scenarios, ramp, finitePool, stress };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const output = JSON.stringify(report(), null, 2) + '\n';
  writeFileSync(new URL('./economics-results.json', import.meta.url), output, 'utf8');
  console.log(output);
}
