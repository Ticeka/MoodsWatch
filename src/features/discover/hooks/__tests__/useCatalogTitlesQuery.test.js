import { describe, expect, it } from 'vitest';
import { normalizeCatalogTitleIds } from '../useCatalogTitlesQuery';

describe('normalizeCatalogTitleIds', () => {
  it('dedupes, drops invalid values, and sorts ids for stable query keys', () => {
    expect(normalizeCatalogTitleIds([9, '3', 9, null, 0, 'bad', 2, 3])).toEqual([2, 3, 9]);
  });

  it('returns an empty list when nothing valid is provided', () => {
    expect(normalizeCatalogTitleIds([null, undefined, '', false, 0])).toEqual([]);
  });
});
