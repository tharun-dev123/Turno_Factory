import { gramsToKg, kgToGrams } from '../format';

describe('cell weight units (record in grams, UI in kilograms)', () => {
  it('shows grams as kilograms', () => {
    expect(gramsToKg(1980)).toBe(1.98);
    expect(gramsToKg(1868)).toBe(1.868);
    expect(gramsToKg(null)).toBeNull();
    expect(gramsToKg(undefined)).toBeNull();
  });

  it('turns typed kilograms back into whole grams', () => {
    expect(kgToGrams(1.98)).toBe(1980);
    expect(kgToGrams(1.868)).toBe(1868);
    expect(kgToGrams(20)).toBe(20000);
  });

  it('round-trips without drift', () => {
    for (const grams of [1, 999, 1980, 3120, 20000]) expect(kgToGrams(gramsToKg(grams)!)).toBe(grams);
  });
});
