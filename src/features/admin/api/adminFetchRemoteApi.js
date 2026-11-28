import {
  deriveMoodIds,
  mapStatus,
  slugify,
} from './adminFetchNormalization';
import { fetchJikanMangaPage, mapJikanMangaStatus } from '@/shared/lib/jikan';
import { supabase } from '@/shared/lib/supabase';

export function fetchAdminJikanPage(page, jikanCfg, signal) {
  return fetchJikanMangaPage({
    page,
    limit: jikanCfg.perPage,
    genresExclude: '28,26',
    orderBy: jikanCfg.sort,
    signal,
  });
}

export function normalizeJikanMangaEntry(item) {
  const title = item.titleEnglish || item.title || `jikan-${item.malId}`;
  const slugBase = item.titleEnglish || item.title || `manhwa-${item.malId}`;
  const coverImage = item.images?.large || item.imageUrl || null;
  const allGenreNames = [...new Set([
    ...(item.genres || []).map((genre) => genre.name),
    ...(item.themes || []).map((theme) => theme.name),
    ...(item.demographics || []).map((demographic) => demographic.name),
  ].filter(Boolean))];
  const releaseYear = item.published?.from ? new Date(item.published.from).getUTCFullYear() : null;

  return {
    malId: String(item.malId),
    displayTitle: title,
    coverImage,
    canonical: {
      slug: `${slugify(slugBase) || 'manhwa'}-mal-${item.malId}`,
      canonical_title: title,
      type: 'manga',
      subtype: 'manhwa',
      origin_country: 'KR',
      origin_language: 'ko',
      status: mapJikanMangaStatus(item.status),
      release_year: Number.isInteger(releaseYear) ? releaseYear : null,
      chapters: item.chapters || null,
      volumes: item.volumes || null,
      episodes: null,
      duration_minutes: null,
      is_adult: true,
      cover_image: coverImage,
      banner_image: null,
      synopsis: item.synopsis || null,
      avg_score: Number.isFinite(item.score) ? Math.round(item.score * 10) : null,
      popularity_score: item.members || item.scoredBy || null,
      last_synced_at: new Date().toISOString(),
    },
    aliases: [
      item.titleEnglish && { alias: item.titleEnglish, language_code: 'en', alias_type: 'english', is_primary: true },
      item.title && item.title !== item.titleEnglish && { alias: item.title, language_code: 'ja-Latn', alias_type: 'romaji', is_primary: !item.titleEnglish },
      item.titleJapanese && { alias: item.titleJapanese, language_code: null, alias_type: 'native', is_primary: false },
    ].filter(Boolean),
    genres: allGenreNames.map((genre_name) => ({ genre_name })),
    tags: allGenreNames.map((tag_name) => ({ tag_name, weight: null, source_provider: 'jikan' })),
    moodIds: deriveMoodIds([item.synopsis, ...allGenreNames]),
    sourceRef: {
      provider: 'jikan',
      external_id: String(item.malId),
      external_url: item.url || null,
      source_priority: 20,
    },
  };
}

function normalizePornhwaTag(value) {
  return String(value || '').trim().toLowerCase();
}

export function isBoysLovePornhwaEntry(item) {
  const tags = [item.orientation, ...(item.genreTags || []), ...(item.tags || [])].map(normalizePornhwaTag);
  return tags.some((tag) => ['yaoi', 'boys love', 'boys-love', 'bl', 'shounen ai', 'shonen ai'].includes(tag));
}

export function normalizePornhwaDbEntry(item) {
  const title = item.title || `pornhwadb-${item.id}`;
  const slugBase = item.slug || item.title || `manhwa-${item.id}`;
  const genreTags = [...new Set((item.genreTags || []).filter(Boolean))];
  const allTags = [...new Set([...genreTags, item.orientation || null].filter(Boolean))];
  const averageRating = item.averageRating == null ? null : Number(item.averageRating);
  const normalizedScore = Number.isFinite(averageRating) ? averageRating * 20 : null;

  return {
    pornhwaId: String(item.id),
    displayTitle: title,
    coverImage: item.coverImage || null,
    canonical: {
      slug: `${slugify(slugBase) || 'manhwa'}-pwdb-${item.id}`,
      canonical_title: title,
      type: 'manga',
      subtype: 'manhwa',
      origin_country: 'KR',
      origin_language: 'ko',
      status: mapStatus(item.status),
      release_year: item.releaseYear || null,
      chapters: item.totalChapters || item.chapterCount || null,
      volumes: null,
      episodes: null,
      duration_minutes: null,
      is_adult: true,
      cover_image: item.coverImage || null,
      banner_image: null,
      synopsis: item.description || null,
      avg_score: normalizedScore,
      popularity_score: item.totalRatings || null,
      last_synced_at: new Date().toISOString(),
    },
    aliases: title
      ? [{ alias: title, language_code: 'en', alias_type: 'english', is_primary: true }]
      : [],
    genres: genreTags.map((genre_name) => ({ genre_name })),
    tags: allTags.map((tag_name) => ({ tag_name, weight: null, source_provider: 'pornhwadb' })),
    moodIds: deriveMoodIds([item.description, ...allTags]),
    staff: (item.creators || [])
      .filter((creator) => creator?.canonicalName)
      .map((creator, index) => ({
        name_full: creator.canonicalName,
        role: creator.role || 'creator',
        sort_order: index,
      })),
    sourceRef: {
      provider: 'pornhwadb',
      external_id: String(item.id),
      external_url: null,
      source_priority: 15,
      raw_payload: item,
    },
  };
}

async function fetchPornhwaDbViaProxy(body, signal) {
  if (!supabase) throw new Error('Supabase unavailable');
  const { data, error } = await supabase.functions.invoke('pornhwadb-proxy', { body, signal });
  signal?.throwIfAborted();
  if (error) {
    const response = error.context;
    const payload = typeof response?.json === 'function' ? await response.json().catch(() => null) : null;
    throw new Error(payload?.error || payload?.message || error.message || 'PornhwaDB fetch failed');
  }
  if (!Array.isArray(data?.data)) throw new Error('Invalid PornhwaDB response');
  return data;
}

export function fetchAdminPornhwaDbPage(page, config, signal) {
  return fetchPornhwaDbViaProxy({
    page,
    limit: config.perPage,
    sort: config.sort,
    order: 'desc',
    status: config.status || undefined,
    orientation: config.orientation || undefined,
    minRatings: config.minRatings || undefined,
    tags: config.tags || undefined,
  }, signal);
}

export function fetchPornhwaDbCharactersViaProxy(slug, signal) {
  return fetchPornhwaDbViaProxy({ path: 'title-characters', slug }, signal);
}

export function hasPornhwaDbNextPage(pageData, page, perPage) {
  const pagination = pageData.pagination || {};
  for (const flag of [pagination.hasMore, pagination.hasNextPage, pagination.has_next_page]) {
    if (typeof flag === 'boolean') return flag;
  }
  const totalPages = Number(pagination.totalPages ?? pagination.total_pages);
  if (totalPages > 0) return page < totalPages;
  const total = Number(pagination.total ?? pagination.totalItems ?? pagination.total_items);
  return total > 0 ? page * perPage < total : pageData.data.length >= perPage;
}

export async function resolveAdminTrailerFromFallbackSources({
  aliases = [],
  preferredSearchName = '',
  titleRecord = {},
  searchNames = [],
} = {}) {
  if (!supabase) return null;

  try {
    const { data, error } = await supabase.functions.invoke('trailer-source-proxy', {
      body: {
        title: titleRecord?.canonical_title || '',
        type: titleRecord?.type || '',
        subtype: titleRecord?.subtype || '',
        releaseYear: titleRecord?.release_year || null,
        searchNames: preferredSearchName ? [preferredSearchName, ...searchNames.filter((value) => value !== preferredSearchName)] : searchNames,
        aliases,
      },
    });

    if (error) {
      throw error;
    }

    return data?.trailer || null;
  } catch (error) {
    console.warn('[AdminFetch] trailer fallback lookup failed:', error);
    return null;
  }
}
