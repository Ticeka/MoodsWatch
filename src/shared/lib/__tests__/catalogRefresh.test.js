import { describe, expect, it, vi } from 'vitest';
import {
  buildRefreshPlan,
  buildReleasePatch,
  buildSourceReleasePayload,
  collectRefreshCandidates,
  fetchById,
} from '../../../../scripts/catalog/refresh.mjs';

describe('catalog refresh', () => {
  it('includes all anime formats and checks multiple manga regions and adult records', () => {
    const plan = buildRefreshPlan(new Date('2026-01-01T12:00:00Z'));
    expect(plan[0]).toMatchObject({
      type: 'ANIME', startDateAfter: 20251116, startDateBefore: 20260102,
    });
    expect(plan[1]).toMatchObject({
      status: 'NOT_YET_RELEASED', startDateAfter: 20260101, startDateBefore: 20260701,
    });
    expect(plan.filter((entry) => entry.type === 'ANIME').every((entry) => !entry.formatIn)).toBe(true);
    expect(plan.filter((entry) => entry.type === 'MANGA').map((entry) => entry.countryOfOrigin))
      .toEqual([undefined, 'JP', 'KR', 'CN', undefined]);
    expect(plan.filter((entry) => entry.isAdult).map((entry) => entry.type)).toEqual(['ANIME', 'MANGA']);
  });

  it('deduplicates across lanes and honors both actual pagination and page caps', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ media: [{ id: 1 }], pageInfo: { hasNextPage: false } })
      .mockResolvedValueOnce({ media: [{ id: 1 }, { id: 2 }], pageInfo: { hasNextPage: true } });
    const log = vi.fn();
    const result = await collectRefreshCandidates([
      { label: 'Recent', pages: 3, type: 'ANIME' },
      { label: 'Announced', pages: 1, type: 'ANIME' },
    ], fetchPage, log);

    expect([...result.keys()]).toEqual([1, 2]);
    expect(fetchPage.mock.calls.map(([options]) => options.page)).toEqual([1, 1]);
    expect(log).toHaveBeenCalledWith('Announced: 2 (reached the per-run page limit)');
  });

  it('fetches exact IDs separately by catalog type and age scope', async () => {
    const fetchPage = vi.fn(async ({ idIn }) => ({ media: idIn.map((id) => ({ id })) }));
    const result = await fetchById([
      { id: 1, type: 'ANIME', isAdult: false },
      { id: 2, type: 'ANIME', isAdult: true },
      { id: 3, type: 'MANGA', isAdult: false },
      { id: 4, type: 'MANGA', isAdult: false },
    ], { fetchPage });

    expect(result.map(({ id }) => id)).toEqual([1, 2, 3, 4]);
    expect(fetchPage.mock.calls.map(([{ type, isAdult, idIn }]) => [type, isAdult, idIn])).toEqual([
      ['ANIME', false, [1]],
      ['ANIME', true, [2]],
      ['MANGA', false, [3, 4]],
    ]);
  });

  it('updates source-managed fields while keeping editorial overrides and known totals', () => {
    const patch = buildReleasePatch(
      { status: 'ongoing', episodes: 26, chapters: 100, volumes: null, season: 'FALL' },
      { status: 'ongoing', episodes: 12, chapters: 100, season: 'FALL' },
      { status: 'completed', episodes: 13, chapters: null, volumes: 12, season: 'FALL' },
    );
    expect(patch).toEqual({ status: 'completed', volumes: 12 });
  });

  it('does not turn the next airing episode into a total or overwrite unrelated source fields', () => {
    const previous = { episodes: 12, characters: { edges: [{ node: { id: 3 } }] } };
    const payload = buildSourceReleasePayload(previous, {
      episodes: null, status: 'RELEASING',
      nextAiringEpisode: { airingAt: 1_800_000_000, episode: 4, timeUntilAiring: 30 },
    });
    expect(payload).toEqual({
      ...previous, status: 'RELEASING', nextAiringEpisode: { airingAt: 1_800_000_000, episode: 4 },
    });
    expect(buildSourceReleasePayload(payload, { nextAiringEpisode: null }).nextAiringEpisode).toBeNull();
    expect(previous).not.toHaveProperty('nextAiringEpisode');
  });

  it('propagates provider failures instead of treating them as an empty catalog', async () => {
    const error = new Error('AniList request failed (HTTP 429)');
    await expect(collectRefreshCandidates(buildRefreshPlan(), vi.fn().mockRejectedValue(error), vi.fn()))
      .rejects.toThrow(error);
  });
});
