import { describe, expect, it } from 'vitest';
import { readUrlPage, writeUrlPage } from '../useUrlPage';

describe('URL page parameters', () => {
  it('reads one-based pages and falls back for missing or invalid numbers', () => {
    expect(readUrlPage(new URLSearchParams('page=3'))).toBe(3);
    for (const value of ['', '0', '-2', '1.9', '2e3', '9007199254740992']) {
      expect(readUrlPage(new URLSearchParams({ page: value }))).toBe(1);
    }
  });

  it('can omit the default page and preserve unrelated filters and another pager', () => {
    const params = new URLSearchParams('q=comedy&page=3&songPage=2');
    writeUrlPage(params, 1);
    expect(params.toString()).toBe('q=comedy&songPage=2');
    writeUrlPage(params, 4, 1, 'songPage');
    expect(readUrlPage(params, 1, 'songPage')).toBe(4);
    expect(readUrlPage(params, 0, 'legacyPage')).toBe(0);
  });
});
