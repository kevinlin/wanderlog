import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getJournalMapShare, JOURNAL_MAP_SHARE, setJournalMapShare } from '../viewStateStorage';

const KEY = 'wanderlog_journal_map_share';

describe('the journal map share', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to a 60:40 split when nothing is stored', () => {
    expect(JOURNAL_MAP_SHARE).toEqual({ default: 40, max: 60, min: 25 });
    expect(getJournalMapShare()).toBe(40);
  });

  it('round trips a share', () => {
    setJournalMapShare(52.5);
    expect(getJournalMapShare()).toBe(52.5);
  });

  it('falls back when the stored value is not a number', () => {
    for (const stored of ['wide', '', 'Infinity', 'NaN']) {
      localStorage.setItem(KEY, stored);
      expect(getJournalMapShare()).toBe(40);
    }
  });

  it('falls back outside 25 to 60, and keeps both ends', () => {
    for (const stored of ['24', '61', '-10', '0']) {
      localStorage.setItem(KEY, stored);
      expect(getJournalMapShare()).toBe(40);
    }

    localStorage.setItem(KEY, '25');
    expect(getJournalMapShare()).toBe(25);
    localStorage.setItem(KEY, '60');
    expect(getJournalMapShare()).toBe(60);
  });

  it('survives storage that throws', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(getJournalMapShare()).toBe(40);

    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => setJournalMapShare(50)).not.toThrow();
  });
});
