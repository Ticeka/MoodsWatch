import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFetchAniListGraphQL } = vi.hoisted(() => ({
  mockFetchAniListGraphQL: vi.fn(),
}));

vi.mock('@/shared/lib/anilist', () => ({
  fetchAniListGraphQL: mockFetchAniListGraphQL,
}));

vi.mock('@/shared/lib/supabase', () => ({
  supabase: null,
}));

import {
  analyzeTitleCompleteness,
  buildSearchTitleCandidates,
  deriveAuditMoodIds,
  doesRemoteTitleMatch,
  extractTitleFromCoverUrl,
  findReplacementCoverForTitle,
  normalizeComparableTitle,
} from '../adminDataAuditApi';

describe('analyzeTitleCompleteness', () => {
  beforeEach(() => {
    mockFetchAniListGraphQL.mockReset();
  });
  it('marks a fully populated anime title as 100% complete with no missing fields', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 1,
        slug: 'frieren',
        canonical_title: 'Frieren',
        type: 'anime',
        subtype: 'anime',
        cover_image: 'https://img.example/cover.jpg',
        banner_image: 'https://img.example/banner.jpg',
        synopsis: 'A cozy fantasy journey.',
        trailer_url: 'https://youtube.com/watch?v=abc',
      },
      {
        charactersCount: 8,
        charactersMissingImageCount: 0,
        reviewsCount: 3,
        moodsCount: 2,
        genresCount: 3,
        staffCount: 4,
        sourceRefs: [{ provider: 'anilist', external_id: '154587' }],
      },
    );

    expect(result.missingFields).toEqual([]);
    expect(result.completenessPct).toBe(100);
    expect(result.canAutoFetch).toBe(false);
    expect(result.anilistId).toBe(154587);
  });

  it('flags missing cover, characters, reviews, trailer, and marks AniList titles auto-fixable', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 2,
        slug: 'missing-anime',
        canonical_title: 'Missing Anime',
        type: 'anime',
        subtype: 'anime',
        cover_image: '',
        banner_image: null,
        synopsis: '   ',
        trailer_url: null,
        trailer_video_id: null,
      },
      {
        charactersCount: 0,
        charactersMissingImageCount: 0,
        reviewsCount: 0,
        moodsCount: 0,
        genresCount: 0,
        staffCount: 0,
        sourceRefs: [{ provider: 'anilist', external_id: '9999' }],
      },
    );

    expect(result.missingFields).toEqual([
      'cover',
      'characters',
      'reviews',
      'synopsis',
      'banner',
      'moods',
      'genres',
      'trailer',
      'staff',
    ]);
    expect(result.completenessPct).toBe(0);
    expect(result.canAutoFetch).toBe(true);
  });

  it('does not require trailers for manga/manhwa and flags missing character images separately', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 3,
        slug: 'solo-manhwa',
        canonical_title: 'Solo Manhwa',
        type: 'manga',
        subtype: 'manhwa',
        cover_image: 'https://img.example/cover.jpg',
        banner_image: 'https://img.example/banner.jpg',
        synopsis: 'Action manhwa',
      },
      {
        charactersCount: 5,
        charactersMissingImageCount: 2,
        reviewsCount: 0,
        moodsCount: 2,
        genresCount: 2,
        staffCount: 1,
        sourceRefs: [{ provider: 'pornhwadb', external_id: '123', raw_payload: { slug: 'solo-manhwa' } }],
      },
    );

    expect(result.missingFields).toEqual(['characterImages', 'reviews']);
    expect(result.missingFields).not.toContain('trailer');
    expect(result.canAutoFetch).toBe(true);
    expect(result.counts.charactersMissingImage).toBe(2);
  });

  it('marks manual title missing only reviews as not auto-fixable', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 4,
        slug: 'manual-manga',
        canonical_title: 'Manual Manga',
        type: 'manga',
        subtype: 'manga',
        cover_image: 'https://img.example/cover.jpg',
        banner_image: 'https://img.example/banner.jpg',
        synopsis: 'Manual synopsis',
      },
      {
        charactersCount: 2,
        charactersMissingImageCount: 0,
        reviewsCount: 0,
        moodsCount: 1,
        genresCount: 1,
        staffCount: 1,
        sourceRefs: [],
      },
    );

    expect(result.missingFields).toEqual(['reviews']);
    expect(result.canAutoFetch).toBe(false);
  });

  it('flags brokenCover when cover_image exists but fails to load', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 5,
        slug: 'broken-cover-title',
        canonical_title: 'Broken Cover Title',
        type: 'manga',
        subtype: 'manhwa',
        is_adult: true,
        cover_image: 'https://dead.example/404.webp',
        banner_image: 'https://ok.example/banner.webp',
        synopsis: 'Has synopsis',
      },
      {
        brokenCover: true,
        charactersCount: 3,
        charactersMissingImageCount: 0,
        reviewsCount: 1,
        moodsCount: 1,
        genresCount: 1,
        staffCount: 1,
        sourceRefs: [{ provider: 'pornhwadb', external_id: '55' }],
      },
    );

    expect(result.missingFields).toEqual(['brokenCover']);
    expect(result.canAutoFetch).toBe(true);
    expect(result.isAdult).toBe(true);
  });

  it('marks even manual titles with brokenCover as auto-fixable via cross-source search', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 6,
        slug: 'manual-broken-cover',
        canonical_title: 'Believe Me, I Offer You My First',
        type: 'manga',
        subtype: 'manhwa',
        is_adult: true,
        cover_image: 'https://images.pornhwadb.com/covers/Believe_Me__I_Offer_You_My_First.webp',
        banner_image: 'https://ok.example/banner.webp',
        synopsis: 'Has synopsis',
      },
      {
        brokenCover: true,
        charactersCount: 3,
        charactersMissingImageCount: 0,
        reviewsCount: 1,
        moodsCount: 1,
        genresCount: 1,
        staffCount: 1,
        sourceRefs: [],
      },
    );

    expect(result.missingFields).toEqual(['brokenCover']);
    expect(result.canAutoFetch).toBe(true);
  });

  it('extracts jikanMalId and marks Jikan adult manhwa missing synopsis/characters/banner as auto-fixable', () => {
    const result = analyzeTitleCompleteness(
      {
        id: 7,
        slug: 'what-happens-inside-the-dungeon',
        canonical_title: 'What Happens Inside the Dungeon',
        type: 'manga',
        subtype: 'manhwa',
        is_adult: true,
        cover_image: 'https://cdn.myanimelist.net/images/manga/1/263655l.jpg',
        banner_image: null,
        synopsis: '',
      },
      {
        charactersCount: 0,
        charactersMissingImageCount: 0,
        reviewsCount: 0,
        moodsCount: 0,
        genresCount: 1,
        staffCount: 0,
        sourceRefs: [{ provider: 'jikan', external_id: '148422' }],
      },
    );

    expect(result.jikanMalId).toBe(148422);
    expect(result.canAutoFetch).toBe(true);
    expect(result.missingFields).toEqual(['characters', 'reviews', 'synopsis', 'banner', 'moods', 'staff']);
  });
});

describe('cross-source broken cover recovery', () => {
  beforeEach(() => {
    mockFetchAniListGraphQL.mockReset();
  });

  it('extracts alternate English title hints from PornhwaDB cover URLs and derives valid DB moods', () => {
    expect(extractTitleFromCoverUrl('https://images.pornhwadb.com/covers/Believe_Me__I_Offer_You_My_First.webp'))
      .toBe('Believe Me I Offer You My First');
    expect(extractTitleFromCoverUrl('https://images.pornhwadb.com/covers/Regressed_Warrior_s_Female_Dominance_Diary.webp'))
      .toBe("Regressed Warrior's Female Dominance Diary");

    const candidates = buildSearchTitleCandidates({
      title: 'Got A Room?',
      coverImage: 'https://images.pornhwadb.com/covers/Is_There_An_Empty_Room_.webp',
    });
    expect(candidates).toContain('Is There An Empty Room');

    const adultMoods = deriveAuditMoodIds({
      synopsis: 'Office affair and revenge.',
      genres: ['Erotica', 'Harem'],
      isAdult: true,
    });
    expect(adultMoods).toEqual(expect.arrayContaining(['romantic', 'dark', 'serious']));
  });

  it('normalizes punctuation and adult noise tags when comparing PornhwaDB and AniList titles', () => {
    expect(normalizeComparableTitle('Believe Me, I Offer You My First')).toBe('believe me i offer you my first');
    expect(normalizeComparableTitle('Believe Me! I Offer You My First (18+)')).toBe('believe me i offer you my first');

    const candidates = buildSearchTitleCandidates({
      title: 'Believe Me, I Offer You My First (Uncensored)',
      aliases: [{ alias: 'The Messiah and His Followers' }],
    });

    expect(candidates).toContain('Believe Me, I Offer You My First');
    expect(
      doesRemoteTitleMatch(candidates, ['Shinja-nim', 'Believe Me! I Offer You My First']),
    ).toBe(true);
  });

  it('recovers a dead PornhwaDB cover URL from AniList search synonyms', async () => {
    const deadUrl = 'https://images.pornhwadb.com/covers/Believe_Me__I_Offer_You_My_First.webp';
    const workingAniListCover = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx196018-MB2U0eRd5aOY.jpg';

    mockFetchAniListGraphQL.mockResolvedValueOnce({
      Page: {
        media: [
          {
            id: 196018,
            isAdult: true,
            countryOfOrigin: 'KR',
            title: {
              romaji: 'Shinja-nim, Cheogyeongheom Bachineun Geon Nae Jayujanhayo?',
              english: 'The Messiah and His Followers',
              native: '신자님, 첫경험 바치는 건 내 자유잖아요?',
            },
            synonyms: ['Believe Me! I Offer You My First'],
            coverImage: {
              extraLarge: workingAniListCover,
              large: workingAniListCover,
            },
            bannerImage: 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/196018.jpg',
            description: 'Recovered description',
          },
        ],
      },
    });

    const verifyImage = vi.fn(async (url) => url === workingAniListCover);

    const found = await findReplacementCoverForTitle(
      {
        id: 88,
        title: 'Believe Me, I Offer You My First',
        type: 'manga',
        subtype: 'manhwa',
        isAdult: true,
        coverImage: deadUrl,
      },
      { verifyImage, fetchImpl: vi.fn() },
    );

    expect(found).toEqual({
      coverUrl: workingAniListCover,
      bannerUrl: 'https://s4.anilist.co/file/anilistcdn/media/manga/banner/196018.jpg',
      description: 'Recovered description',
      source: 'anilist',
      anilistId: 196018,
    });
  });

  it('falls back to MangaDex altTitles -> AniList links.al when direct AniList search has no match', async () => {
    const deadUrl = 'https://images.pornhwadb.com/covers/Dead_Cover.webp';
    const linkedAniListCover = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx196018-linked.jpg';

    mockFetchAniListGraphQL.mockImplementation(async (_query, variables) => {
      if (variables?.id === 196018) {
        return {
          Media: {
            id: 196018,
            coverImage: { extraLarge: linkedAniListCover, large: linkedAniListCover },
            bannerImage: null,
            description: null,
          },
        };
      }
      return { Page: { media: [] } };
    });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'md-uuid-1',
            attributes: {
              title: { en: 'The Messiah and His Followers' },
              altTitles: [{ en: 'Believe me! I offer you my first' }],
              links: { al: '196018' },
            },
          },
        ],
      }),
    });

    const verifyImage = vi.fn(async (url) => url === linkedAniListCover);

    const found = await findReplacementCoverForTitle(
      {
        id: 89,
        title: 'Believe Me, I Offer You My First',
        type: 'manga',
        subtype: 'manhwa',
        isAdult: true,
        coverImage: deadUrl,
      },
      { verifyImage, fetchImpl: mockFetch },
    );

    expect(found?.coverUrl).toBe(linkedAniListCover);
    expect(found?.source).toBe('mangadex-anilist');
    expect(found?.anilistId).toBe(196018);
  });
});
