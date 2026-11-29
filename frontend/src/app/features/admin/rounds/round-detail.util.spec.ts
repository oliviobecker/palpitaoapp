import { describe, expect, it } from 'vitest';
import { ROUND_TABS, ROUND_TAB_LABELS, parseRoundTab, roundTabParam } from './round-detail.util';

describe('parseRoundTab', () => {
  it('accepts every known tab', () => {
    for (const tab of ROUND_TABS) {
      expect(parseRoundTab(tab)).toBe(tab);
    }
  });

  it('falls back to the summary when the param is missing or unknown', () => {
    expect(parseRoundTab(null)).toBe('summary');
    expect(parseRoundTab(undefined)).toBe('summary');
    expect(parseRoundTab('')).toBe('summary');
    expect(parseRoundTab('x')).toBe('summary');
    expect(parseRoundTab('Matches')).toBe('summary');
  });
});

describe('roundTabParam', () => {
  it('keeps the summary URL bare and names every other tab', () => {
    expect(roundTabParam('summary')).toBeNull();
    expect(roundTabParam('matches')).toBe('matches');
    expect(roundTabParam('predictions')).toBe('predictions');
    expect(roundTabParam('messages')).toBe('messages');
  });
});

describe('ROUND_TAB_LABELS', () => {
  it('labels every tab', () => {
    expect(Object.keys(ROUND_TAB_LABELS).sort()).toEqual([...ROUND_TABS].sort());
  });
});
