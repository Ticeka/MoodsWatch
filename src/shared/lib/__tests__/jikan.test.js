import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('Jikan Edge manga import', () => {
  let fetchMock;
  let fetchJikanMangaPage;

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    ({ fetchJikanMangaPage } = await import('../jikan'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('loads full details, applies the exclusion locally, and preserves upstream pagination', async () => {
    const detail = { malId: 12, title: 'Series', genres: [{ malId: 49 }], themes: [], demographics: [] };
    fetchMock
      .mockResolvedValueOnce(Response.json({
        data: [{ malId: 11 }, { malId: 12 }, { malId: 13 }],
        meta: { pagination: { hasNextPage: true } },
      }))
      .mockResolvedValueOnce(Response.json({ data: { ...detail, malId: 11, genres: [{ malId: 28 }] } }))
      .mockResolvedValueOnce(Response.json({ data: detail }));

    const result = fetchJikanMangaPage({ limit: 2, genresExclude: '28,26', orderBy: 'popularity' });
    await vi.runAllTimersAsync();

    await expect(result).resolves.toEqual({ data: [detail], hasNextPage: true });
    const calls = fetchMock.mock.calls.map(([url]) => new URL(url));
    expect(calls.map(({ pathname }) => pathname)).toEqual(['/v1/manga', '/v1/manga/11', '/v1/manga/12']);
    expect(Object.fromEntries(calls[0].searchParams)).toEqual({
      page: '1', type: 'manhwa', genres: '49', order_by: 'members', sort: 'desc',
    });
  });

  it('keeps candidate order across fixed 50-item source pages', async () => {
    const page = (start, count) => Array.from({ length: count }, (_, index) => ({ malId: start + index }));
    fetchMock
      .mockResolvedValueOnce(Response.json({ data: page(1, 50), meta: { pagination: { hasNextPage: true } } }))
      .mockResolvedValueOnce(Response.json({ data: page(51, 5), meta: { pagination: { hasNextPage: false } } }))
      .mockImplementation(async (url) => Response.json({
        data: { malId: Number(url.split('/').at(-1)), title: 'Series', genres: [], themes: [], demographics: [] },
      }));

    const result = fetchJikanMangaPage({ page: 2, limit: 30 });
    await vi.runAllTimersAsync();

    const { data, hasNextPage } = await result;
    expect(data.map(({ malId }) => malId)).toEqual(page(31, 25).map(({ malId }) => malId));
    expect(hasNextPage).toBe(false);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('page')).toBe('1');
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('page')).toBe('2');
  });

  it('fails a page when details are incomplete', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ data: [{ malId: 12 }], meta: { pagination: { hasNextPage: false } } }))
      .mockResolvedValueOnce(Response.json({ data: { malId: 12, title: 'Series' } }));

    const result = expect(fetchJikanMangaPage()).rejects.toThrow('incomplete manga details for MAL ID 12');
    await vi.runAllTimersAsync();
    await result;
  });

  it('waits for Retry-After before retrying', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'retry-after': '10' } }))
      .mockResolvedValueOnce(Response.json({ data: [], meta: { pagination: { hasNextPage: false } } }));

    const result = fetchJikanMangaPage();
    await vi.advanceTimersByTimeAsync(9999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ data: [], hasNextPage: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('cancels while waiting between requests', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      data: [{ malId: 12 }],
      meta: { pagination: { hasNextPage: true } },
    }));
    const controller = new AbortController();
    const result = expect(fetchJikanMangaPage({ signal: controller.signal })).rejects.toHaveProperty('name', 'AbortError');
    await vi.advanceTimersByTimeAsync(0);

    controller.abort();

    await result;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
