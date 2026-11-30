import { describe, expect, it } from 'vitest';
import { milestoneCrossed } from './milestones';

describe('milestoneCrossed', () => {
  it('celebrates 25, 50 and every hundred', () => {
    expect(milestoneCrossed(24, 25)).toBe(25);
    expect(milestoneCrossed(49, 50)).toBe(50);
    expect(milestoneCrossed(99, 100)).toBe(100);
    expect(milestoneCrossed(199, 200)).toBe(200);
  });

  it('says nothing between milestones, or when the count goes down', () => {
    expect(milestoneCrossed(25, 26)).toBeNull();
    expect(milestoneCrossed(100, 101)).toBeNull();
    expect(milestoneCrossed(26, 25)).toBeNull();
    expect(milestoneCrossed(25, 25)).toBeNull();
  });

  it('names the highest milestone a jump passes', () => {
    expect(milestoneCrossed(20, 60)).toBe(50);
    expect(milestoneCrossed(90, 210)).toBe(200);
  });
});
