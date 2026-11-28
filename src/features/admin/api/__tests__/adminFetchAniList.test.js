import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAniListGraphQL } from '@/shared/lib/anilist';
import { fetchAdminAniListTitlePage, runAdminAniListTitleFetch } from '../adminFetchAniListApi';
import { normalizeMedia } from '../adminFetchNormalization';

vi.mock('@/shared/lib/anilist', () => ({ fetchAniListGraphQL: vi.fn() }));

const today = new Date(2026, 10, 28, 18);
const startDate = (year, month, day) => ({ year, month, day });
const title = (id, fields = {}) => ({
  id,
  type: 'MANGA',
  title: { english: `Title ${id}` },
  status: 'RELEASING',
  ...fields,
});
const page = (media, hasNextPage = false) => ({ media, pageInfo: { hasNextPage } });

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('AniList title publication dates', () => {
  it('requests dated releases and removes undated or future releases from results', async () => {
    fetchAniListGraphQL.mockResolvedValue({
      Page: page([
        title(1, { startDate: startDate(2026, 11, 28) }),
        title(2, { startDate: startDate(2026, 11, null) }),
        title(3, { startDate: startDate(2026, 11, 29) }),
        title(4, { startDate: startDate(2026, 11, 27), status: 'NOT_YET_RELEASED' }),
        title(5, { startDate: startDate(2026, 2, 30) }),
      ], true),
    });

    const result = await fetchAdminAniListTitlePage({ sort: ['START_DATE_DESC'] }, undefined, today);
    expect(result.media.map((media) => media.id)).toEqual([1]);
    expect(result.pageInfo.hasNextPage).toBe(true);
    expect(fetchAniListGraphQL).toHaveBeenCalledWith(
      expect.stringContaining('startDate_greater: $startDateAfter'),
      { sort: ['START_DATE_DESC'], startDateBefore: 20261129, startDateAfter: 10000000, statusNot: 'NOT_YET_RELEASED' },
      { signal: expect.any(AbortSignal) },
    );
  });

  it('keeps future titles available with the explicit upcoming filter', async () => {
    const upcoming = title(1, { status: 'NOT_YET_RELEASED', startDate: startDate(2027, 3, null) });
    fetchAniListGraphQL.mockResolvedValue({ Page: page([upcoming]) });
    const variables = { sort: ['START_DATE_DESC'], status: 'NOT_YET_RELEASED' };

    expect(await fetchAdminAniListTitlePage(variables, undefined, today)).toEqual(page([upcoming]));
    expect(fetchAniListGraphQL).toHaveBeenCalledWith(expect.any(String), variables, { signal: expect.any(AbortSignal) });
  });

  it('rejects a malformed page and times out a request stalled before fetch', async () => {
    fetchAniListGraphQL.mockResolvedValueOnce({ Page: {} });
    await expect(fetchAdminAniListTitlePage({ sort: ['POPULARITY_DESC'] })).rejects.toThrow('invalid title page');

    vi.useFakeTimers();
    fetchAniListGraphQL.mockReturnValueOnce(new Promise(() => {}));
    const request = fetchAdminAniListTitlePage({ sort: ['POPULARITY_DESC'] });
    const assertion = expect(request).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(25_000);
    await assertion;
    expect(fetchAniListGraphQL.mock.calls[1][2].signal.aborted).toBe(true);
  });

  it('stores manga dates and uses their start year when there is no season year', () => {
    const known = normalizeMedia(title(1, { startDate: startDate(2019, 12, 31), endDate: startDate(2020, 2, 29) }));
    expect(known.canonical).toMatchObject({ release_year: 2019, start_date: '2019-12-31', end_date: '2020-02-29' });

    const partial = normalizeMedia(title(2, { startDate: startDate(2020, 2, null), endDate: startDate(2022, 2, 29) }));
    expect(partial.canonical.release_year).toBe(2020);
    expect(partial.canonical).not.toHaveProperty('start_date');
    expect(partial.canonical).not.toHaveProperty('end_date');
  });
});

describe('AniList admin title import result', () => {
  const run = (overrides = {}) => runAdminAniListTitleFetch({
    pages: 1,
    signal: new AbortController().signal,
    loadPage: vi.fn().mockResolvedValue(page([title(1)])),
    saveMedia: vi.fn().mockResolvedValue('imported'),
    notify: vi.fn(),
    ...overrides,
  });

  it('reports a first-page error as failed without attempting a save', async () => {
    const saveMedia = vi.fn();
    const result = await run({ loadPage: vi.fn().mockRejectedValue(new Error('Unavailable')), saveMedia });
    expect(result).toMatchObject({ imported: 0, errors: 1, outcome: 'failed' });
    expect(saveMedia).not.toHaveBeenCalled();
  });

  it('reports successful items and save errors as partial and keeps processing', async () => {
    const result = await run({
      loadPage: vi.fn().mockResolvedValue(page([title(1), title(2), title(3)])),
      saveMedia: vi.fn()
        .mockRejectedValueOnce(new Error('Save failed'))
        .mockResolvedValueOnce('imported')
        .mockResolvedValueOnce('skipped'),
    });
    expect(result).toMatchObject({ fetched: 3, imported: 1, skipped: 1, errors: 1, outcome: 'partial' });
  });

  it('lets the active save finish when stopped and does not start another', async () => {
    const controller = new AbortController();
    const saveMedia = vi.fn().mockImplementation((_media, saveSignal) => {
      controller.abort();
      expect(saveSignal.aborted).toBe(false);
      return Promise.resolve('updated');
    });
    const result = await run({
      signal: controller.signal,
      loadPage: vi.fn().mockResolvedValue(page([title(1), title(2)])),
      saveMedia,
    });
    expect(result).toMatchObject({ fetched: 1, updated: 1, errors: 0, outcome: 'stopped' });
    expect(saveMedia).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending page immediately and leaves no errors', async () => {
    const controller = new AbortController();
    fetchAniListGraphQL.mockReturnValue(new Promise(() => {}));
    const promise = run({
      signal: controller.signal,
      loadPage: (_page, signal) => fetchAdminAniListTitlePage({ sort: ['POPULARITY_DESC'] }, signal),
    });
    await Promise.resolve();
    controller.abort();
    expect(await promise).toMatchObject({ fetched: 0, errors: 0, outcome: 'stopped' });
    expect(fetchAniListGraphQL.mock.calls[0][2].signal.aborted).toBe(true);
  });

  it('ends a stalled save with an error and does not start another', async () => {
    vi.useFakeTimers();
    const saveMedia = vi.fn().mockReturnValue(new Promise(() => {}));
    const promise = run({
      loadPage: vi.fn().mockResolvedValue(page([title(1), title(2)])),
      saveMedia,
    });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await promise).toMatchObject({ fetched: 1, errors: 1, outcome: 'failed' });
    expect(saveMedia).toHaveBeenCalledTimes(1);
    expect(saveMedia.mock.calls[0][1].aborted).toBe(true);
  });

  it('distinguishes empty results from a successful run that skipped existing titles', async () => {
    expect(await run({ loadPage: vi.fn().mockResolvedValue(page([])) }))
      .toMatchObject({ fetched: 0, outcome: 'empty' });
    expect(await run({ saveMedia: vi.fn().mockResolvedValue('skipped') }))
      .toMatchObject({ skipped: 1, outcome: 'completed' });
  });
});
