import { parseMatchday } from './admin-matches.util';

describe('parseMatchday', () => {
  it('reads a whole number from 1 to 99', () => {
    expect(parseMatchday('15')).toBe(15);
    expect(parseMatchday(' 1 ')).toBe(1);
    expect(parseMatchday('99')).toBe(99);
  });

  it('clears on blank', () => {
    expect(parseMatchday('')).toBeNull();
    expect(parseMatchday('   ')).toBeNull();
  });

  it('rejects anything else', () => {
    for (const text of ['0', '100', '-3', '2.5', 'quinze', '15ª', '1e1']) {
      expect(parseMatchday(text)).toBeUndefined();
    }
  });
});
