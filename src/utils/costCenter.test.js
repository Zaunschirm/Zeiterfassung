import { describe, expect, it } from 'vitest';
import { getNextCostCenter } from './costCenter';

describe('cost center suggestions', () => {
  it('continues the current annual series, including archived projects', () => {
    const projects = Array.from({length:42}, (_, i) => ({cost_center:`2026${String(i+1).padStart(3,'0')}`,active:false}));
    projects.push({cost_center:'2026100'}, {cost_center:'20262021'}, {cost_center:'90'}, {cost_center:'2025048'});
    expect(getNextCostCenter(projects, 2026)).toBe('2026043');
  });
  it('does not refill gaps or repeat duplicate existing numbers', () => {
    expect(getNextCostCenter(['2026001','2026003','2026003'].map(cost_center=>({cost_center})),2026)).toBe('2026004');
  });
  it('starts a new year at 001', () => {
    expect(getNextCostCenter([{cost_center:'2026042'}],2027)).toBe('2027001');
  });
});
