import { describe, it, expect } from 'vitest';
import { isEmployedOn, hasEmploymentInRange, validateEmploymentPeriods } from './employment';
import { calcEmployeeSollHoursForRange, getEmployeeSollHoursForDay } from './time';
import { calculateZaBalanceForEmployee } from './overtime';
import { validateTimeEntry } from './timeValidation';

const employee = { active: false, disabled: true, work_time_model: 'verwaltung', employment_periods: [
  {from:'2026-02-09',to:'2026-02-13'}, {from:'2026-02-23',to:null},
] };
describe('employment periods', () => {
  it('includes entry and exit days and excludes the gap before re-entry', () => {
    expect(isEmployedOn(employee,'2026-02-08')).toBe(false);
    expect(isEmployedOn(employee,'2026-02-09')).toBe(true);
    expect(isEmployedOn(employee,'2026-02-13')).toBe(true);
    expect(isEmployedOn(employee,'2026-02-16')).toBe(false);
    expect(isEmployedOn(employee,'2026-02-23')).toBe(true);
    expect(hasEmploymentInRange(employee,'2026-02-09','2026-02-13')).toBe(true);
    expect(hasEmploymentInRange(employee,'2026-02-14','2026-02-22')).toBe(false);
  });
  it('keeps unspecified employment dates backward compatible', () => {
    expect(isEmployedOn({},'2026-02-09')).toBe(true);
    expect(getEmployeeSollHoursForDay({work_time_model:'verwaltung'},'2026-02-09')).toBe(8);
  });
  it('rejects reversed dates, invalid days and overlaps including an open previous period', () => {
    expect(validateEmploymentPeriods(employee.employment_periods)).toBe('');
    for (const periods of [[{from:'2026-02-30'}],[{from:'2026-03-01',to:'2026-02-28'}],
      [{from:'2026-02-01',to:null},{from:'2026-03-01'}],
      [{from:'2026-02-01',to:'2026-02-09'},{from:'2026-02-09'}]]) expect(validateEmploymentPeriods(periods)).not.toBe('');
  });
  it('calculates only the employed weeks even for an account now deactivated', () => {
    expect(calcEmployeeSollHoursForRange(employee,'2026-02-01','2026-02-28')).toBe(72);
    const balance=calculateZaBalanceForEmployee({employee,from:'2026-02-01',to:'2026-02-28'});
    expect(balance.soll).toBe(72);expect(balance.generated).toBe(-72);
    expect(balance.missingDays).toHaveLength(10);
    expect(balance.missingDays).not.toContain('2026-02-16');
  });
  it('preserves actual records and final adjustments without generating ZA outside employment', () => {
    const entries=[{work_date:'2026-02-16',start_min:480,end_min:960,break_min:0}];
    const result=calculateZaBalanceForEmployee({employee,entries,from:'2026-02-14',to:'2026-02-22',adjustments:[{adjustment_date:'2026-02-20',hours:-5,kind:'payout'}]});
    expect(result).toMatchObject({worked:8,soll:0,generated:0,balance:-5,missingDays:[]});
    expect(validateTimeEntry({employee,entry:entries[0]}).warnings.join(' ')).toContain('außerhalb');
  });
});
