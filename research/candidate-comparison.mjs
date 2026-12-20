import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { economics, cashflow, discountedValue, sustainedPayback } from './economics.mjs';

export const candidates = {
  banner: { price:33000, initialInvestment:1800000 },
  rental: { price:33000, initialInvestment:4500000, supportMinutes:40, onboardingHours:3,
    extraAcquisition:90000, infrastructure:180000, promotion:200000, maintenance:450000, variableCost:500 },
  proof: { price:33000, initialInvestment:5400000, supportMinutes:30, onboardingHours:2,
    extraAcquisition:90000, infrastructure:200000, promotion:200000, maintenance:450000, variableCost:2500 }
};
export function evaluate(options, newPerMonth = 6) {
  const e = economics(options), rows = cashflow(newPerMonth,60,options,{enforceCapacity:true});
  const unconstrained = cashflow(newPerMonth,60,options);
  return { assumptions:e.assumptions, contribution:e.contribution, breakEven:e.breakEven,
    maxCustomers:e.maxCustomers, npv12:Math.round(discountedValue(rows,.12)),
    paybackMonth:sustainedPayback(rows),
    peakDeficit:Math.round(rows.at(-1).peakDeficit),
    firstCapacityBreach:unconstrained.find(r=>r.overCapacity)?.month ?? null,
    firstThrottled:rows.find(r=>r.unserved > 1e-9)?.month ?? null,
    unserved60:Math.round(rows.reduce((sum,r)=>sum+r.unserved,0)),
    active60:Math.round(rows.at(-1).active), cumulative60:Math.round(rows.at(-1).cumulative) };
}
function report() {
  return Object.fromEntries(Object.entries(candidates).map(([name,base]) => [name,{
    base:evaluate(base), lowAcquisition:evaluate(base,3),
    stress:evaluate({...base,churn:.08,supportMinutes:(base.supportMinutes ?? 20)+10,extraAcquisition:120000},4),
    lowerPrice:evaluate({...base,price:name==='proof'?29000:22000}),
    higherPrice:evaluate({...base,price:44000})
  }]));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const result = JSON.stringify(report(),null,2)+'\n';
  writeFileSync(new URL('./candidate-comparison.json',import.meta.url),result); console.log(result);
}
