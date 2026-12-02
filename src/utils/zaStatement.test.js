import { describe,it,expect } from 'vitest';
import { buildZaStatement } from './zaStatement.js';
import { closeoutBlockers } from './payrollCloseout.js';
describe('ZA statement and month closeout',()=>{
 it('reconciles all displayed columns without guessing payouts from arbitrary notes',()=>{
  const employee={za_start_date:'2026-06-01'};
  const adjustments=[{adjustment_date:'2026-06-01',hours:50,note:'Startwert ZA Tagesende 31.05.2026 lt. Mai-Lohnzettel'},
    {adjustment_date:'2026-10-31',hours:-30,kind:'payout'}, {adjustment_date:'2026-10-31',hours:2,note:'Auszahlung prüfen'}];
  const r=buildZaStatement(employee,{usedZa:6,generated:14,corrections:22,balance:36},adjustments);
  expect(r).toEqual({opening:50,movement:20,used:-6,payouts:-30,corrections:2,closing:36});
  expect(r.opening+r.movement+r.used+r.payouts+r.corrections).toBe(r.closing);
 });
 it('does not close unverified months or months with missing entries or pending requests',()=>{
  expect(closeoutBlockers(null)).toHaveLength(1);
  expect(closeoutBlockers({missingCount:2},[{}])).toHaveLength(2);
  expect(closeoutBlockers({missingCount:0,warnings:[{}]})).toEqual([]);
 });
});
