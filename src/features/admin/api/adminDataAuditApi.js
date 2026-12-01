import { fetchAniListGraphQL } from '@/shared/lib/anilist';
import { annotateCharacterIdentities } from '@/shared/lib/characterIdentity';
import { supabase } from '@/shared/lib/supabase';
import { saveTitleReview } from '@/features/titles/api/titleReviewsApi';
import { fetchAniListCharStaff } from './adminFetchAniListApi';
import { deriveMoodIds } from './adminFetchNormalization';
import {
  updateAdminTitleTrailerPatch,
  upsertCharStaff,
  upsertPornhwaDbCharacters,
} from './adminFetchPersistenceApi';
import {
  fetchPornhwaDbCharactersViaProxy,
  resolveAdminTrailerFromFallbackSources,
} from './adminFetchRemoteApi';

const AUDIT_PAGE_SIZE = 500;
const POSTGREST_MAX_ROWS = 1000;
const DIRECT_ANILIST_GQL_URL = 'https://graphql.anilist.co';
const MANGADEX_API_URL = 'https://api.mangadex.org/manga';
const JIKAN_MANGA_API_URL = 'https://jikan.lucashdo.com/v1/manga';

const ANILIST_SINGLE_MEDIA_GQL = `
  query AdminAuditSingleMedia($id: Int!) {
    Media(id: $id) {
      id
      isAdult
      countryOfOrigin
      description(asHtml: false)
      coverImage { extraLarge large }
      bannerImage
      genres
      tags { name rank }
      trailer { id site thumbnail }
      averageScore
      seasonYear
    }
  }
`;

const ANILIST_SINGLE_MEDIA_BY_MAL_GQL = `
  query AdminAuditSingleMediaByMal($idMal: Int!, $type: MediaType!) {
    Media(idMal: $idMal, type: $type) {
      id
      isAdult
      countryOfOrigin
      description(asHtml: false)
      coverImage { extraLarge large }
      bannerImage
      genres
      tags { name rank }
      trailer { id site thumbnail }
    }
  }
`;

const ANILIST_SEARCH_MEDIA_GQL = `
  query AdminAuditSearchMedia($search: String!, $type: MediaType!) {
    Page(perPage: 8) {
      media(search: $search, type: $type) {
        id
        isAdult
        countryOfOrigin
        title { romaji english native }
        synonyms
        coverImage { extraLarge large }
        bannerImage
        description(asHtml: false)
        genres
        tags { name rank }
        trailer { id site thumbnail }
      }
    }
  }
`;

export const AUDIT_FIELD_DEFS = [
  { key: 'cover', labelTh: 'หน้าปก', labelEn: 'Cover', autoFixable: true },
  { key: 'brokenCover', labelTh: 'หน้าปกเสีย (โหลดไม่ได้)', labelEn: 'Broken Cover', autoFixable: true },
  { key: 'characters', labelTh: 'ตัวละคร', labelEn: 'Characters', autoFixable: true },
  { key: 'characterImages', labelTh: 'รูปตัวละคร', labelEn: 'Character Images', autoFixable: true },
  { key: 'reviews', labelTh: 'รีวิว', labelEn: 'Reviews', autoFixable: false },
  { key: 'synopsis', labelTh: 'เรื่องย่อ', labelEn: 'Synopsis', autoFixable: true },
  { key: 'banner', labelTh: 'แบนเนอร์', labelEn: 'Banner', autoFixable: true },
  { key: 'moods', labelTh: 'มู้ด/อารมณ์', labelEn: 'Moods', autoFixable: true },
  { key: 'genres', labelTh: 'แนวเรื่อง', labelEn: 'Genres', autoFixable: true },
  { key: 'trailer', labelTh: 'ตัวอย่าง', labelEn: 'Trailer', autoFixable: true },
  { key: 'staff', labelTh: 'ทีมงาน', labelEn: 'Staff', autoFixable: true },
];

export const AUDIT_FIELD_MAP = Object.fromEntries(AUDIT_FIELD_DEFS.map((field) => [field.key, field]));

function ensureSupabase() {
  if (!supabase) {
    throw new Error('Supabase unavailable');
  }
}

function cleanText(value) {
  return String(value || '').trim();
}

function cleanExternalDescription(value) {
  return cleanText(value)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractTitleFromCoverUrl(url) {
  const match = String(url || '').match(/\/covers\/([^/?#]+)\.(?:webp|jpe?g|png|avif)$/i);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1])
      .replace(/__/g, ' ')
      .replace(/_s_/g, "'s ")
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

export function stripTitleNoise(value) {
  return cleanText(value)
    .replace(/\s*[([](?:18\+|19\+|r-?18|uncensored|censored|mature|adult|manhwa|webtoon|official|raw|eng|english)[)\]]\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeComparableTitle(value) {
  return stripTitleNoise(value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’`"“”]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function buildSearchTitleCandidates(auditItem = {}, pornhwaRawPayload = null) {
  const rawValues = [];
  const pushValue = (val) => {
    const cleaned = cleanText(val);
    if (cleaned && cleaned.length >= 2) rawValues.push(cleaned);
    const stripped = stripTitleNoise(cleaned);
    if (stripped && stripped.length >= 2 && stripped !== cleaned) rawValues.push(stripped);
  };

  pushValue(auditItem?.title);
  pushValue(extractTitleFromCoverUrl(auditItem?.coverImage));

  if (pornhwaRawPayload && typeof pornhwaRawPayload === 'object') {
    pushValue(pornhwaRawPayload.title);
    pushValue(extractTitleFromCoverUrl(pornhwaRawPayload.coverImage));
    pushValue(pornhwaRawPayload.koreanTitle);
    pushValue(pornhwaRawPayload.originalTitle);
    const rawAlts = [
      ...(Array.isArray(pornhwaRawPayload.altTitles) ? pornhwaRawPayload.altTitles : []),
      ...(Array.isArray(pornhwaRawPayload.alternativeTitles) ? pornhwaRawPayload.alternativeTitles : []),
    ];
    rawAlts.forEach(pushValue);
  }

  if (Array.isArray(auditItem?.aliases)) {
    for (const entry of auditItem.aliases) {
      if (typeof entry === 'string') {
        pushValue(entry);
      } else if (entry && typeof entry === 'object') {
        pushValue(entry.alias || entry.title || entry.name);
      }
    }
  }

  const seen = new Set();
  const unique = [];
  for (const text of rawValues) {
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(text);
    if (unique.length >= 7) break;
  }
  return unique;
}

export function doesRemoteTitleMatch(searchCandidates = [], remoteTitles = []) {
  const targetSet = new Set();
  for (const candidate of searchCandidates) {
    const norm = normalizeComparableTitle(candidate);
    if (!norm) continue;
    targetSet.add(norm);
    if (norm.startsWith('the ') && norm.length >= 12) {
      targetSet.add(norm.slice(4));
    }
  }
  if (targetSet.size === 0) return false;

  for (const remote of remoteTitles) {
    const norm = normalizeComparableTitle(remote);
    if (!norm) continue;
    if (targetSet.has(norm)) return true;
    if (norm.startsWith('the ') && norm.length >= 12 && targetSet.has(norm.slice(4))) {
      return true;
    }
  }
  return false;
}

export function deriveAuditMoodIds({ synopsis = '', genres = [], tags = [], isAdult = false } = {}) {
  const base = new Set(deriveMoodIds([synopsis, ...genres, ...tags]));
  const hay = [synopsis, ...genres, ...tags].filter(Boolean).join(' ').toLowerCase();

  if (/\b(romance|romantic|erotica|smut|harem|affair|love|girlfriend|wife|married|couple|seduc|crush|kiss)\b/.test(hay)) {
    base.add('romantic');
  }
  if (/\b(ntr|netorare|revenge|blackmail|obsession|yandere|abuse|dark|horror|tragedy|violence|bullying|crime)\b/.test(hay)) {
    base.add('dark');
  }
  if (/\b(office|workplace|ceo|boss|coworker|secretary|corporate|mature|drama|marriage|divorce)\b/.test(hay)) {
    base.add('serious');
  }
  if (/\b(fantasy|isekai|dungeon|magic|monster|academy|demon|elf|dragon|supernatural|reincarnat|regressed)\b/.test(hay)) {
    base.add('fantasy-escape');
  }
  if (/\b(comedy|funny|humor|gag|hilarious|parody)\b/.test(hay)) {
    base.add('funny');
  }
  if (/\b(thriller|suspense|survival|stalker|secret|trap|game)\b/.test(hay)) {
    base.add('thrilling');
  }
  if (base.size === 0 && isAdult) {
    base.add('romantic');
  }

  return [...base];
}

async function queryAniListWithDirectFallback(query, variables = {}, { signal, allowDirectMediaById = false } = {}) {
  try {
    return await fetchAniListGraphQL(query, variables, { signal, allowDirectMediaById });
  } catch (error) {
    if (signal?.aborted) throw error;
    const msg = String(error?.message || '');
    if (!msg.includes('AniList proxy unavailable')) {
      throw error;
    }
    const response = await fetch(DIRECT_ANILIST_GQL_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal,
    });
    if (!response.ok) {
      throw new Error(`AniList direct request failed with ${response.status}`);
    }
    const payload = await response.json();
    if (payload?.errors?.length) {
      throw new Error(payload.errors.map((e) => e.message).join('; '));
    }
    return payload?.data || null;
  }
}

function extractMangaDexTitles(entry) {
  const attrs = entry?.attributes || {};
  const titles = [];
  if (attrs.title && typeof attrs.title === 'object') {
    titles.push(...Object.values(attrs.title));
  }
  if (Array.isArray(attrs.altTitles)) {
    for (const altObj of attrs.altTitles) {
      if (altObj && typeof altObj === 'object') {
        titles.push(...Object.values(altObj));
      }
    }
  }
  return titles.filter(Boolean);
}

function extractMangaDexMetadata(entry) {
  const attrs = entry?.attributes || {};
  const descObj = attrs.description && typeof attrs.description === 'object' ? attrs.description : {};
  const rawDesc = descObj.th || descObj.en || Object.values(descObj).find(Boolean) || '';
  const description = cleanExternalDescription(rawDesc);

  const genres = (Array.isArray(attrs.tags) ? attrs.tags : [])
    .map((tag) => cleanText(tag?.attributes?.name?.en || Object.values(tag?.attributes?.name || {})[0]))
    .filter(Boolean)
    .slice(0, 8);

  const staff = (Array.isArray(entry?.relationships) ? entry.relationships : [])
    .filter((rel) => (rel?.type === 'author' || rel?.type === 'artist') && cleanText(rel?.attributes?.name))
    .map((rel, idx) => ({
      name_full: cleanText(rel.attributes.name),
      role: rel.type,
      sort_order: idx,
    }));

  return { description, genres, staff, links: attrs.links || {} };
}

async function searchMatchingAniListMedia(auditItem, searchCandidates, { signal } = {}) {
  const mediaType = auditItem?.type === 'anime' ? 'ANIME' : 'MANGA';
  const queriesToTry = searchCandidates.slice(0, 4);

  for (const searchText of queriesToTry) {
    try {
      const data = await queryAniListWithDirectFallback(
        ANILIST_SEARCH_MEDIA_GQL,
        { search: searchText, type: mediaType },
        { signal },
      );
      const mediaList = Array.isArray(data?.Page?.media) ? data.Page.media : [];
      const matches = mediaList
        .filter((media) => doesRemoteTitleMatch(searchCandidates, [
          media?.title?.english,
          media?.title?.romaji,
          media?.title?.native,
          ...(Array.isArray(media?.synonyms) ? media.synonyms : []),
        ]))
        .sort((a, b) => {
          const aAdultMatch = Boolean(a?.isAdult) === Boolean(auditItem?.isAdult) ? 1 : 0;
          const bAdultMatch = Boolean(b?.isAdult) === Boolean(auditItem?.isAdult) ? 1 : 0;
          if (aAdultMatch !== bAdultMatch) return bAdultMatch - aAdultMatch;
          const aKr = auditItem?.subtype === 'manhwa' && a?.countryOfOrigin === 'KR' ? 1 : 0;
          const bKr = auditItem?.subtype === 'manhwa' && b?.countryOfOrigin === 'KR' ? 1 : 0;
          return bKr - aKr;
        });

      if (matches.length > 0) {
        return matches;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return [];
}

async function searchMatchingMangaDexEntries(searchCandidates, { signal, fetchImpl = fetch } = {}) {
  for (const queryText of searchCandidates.slice(0, 3)) {
    try {
      const mdUrl = new URL(MANGADEX_API_URL);
      mdUrl.searchParams.set('title', queryText);
      mdUrl.searchParams.set('limit', '8');
      ['safe', 'suggestive', 'erotica', 'pornographic'].forEach((rating) => {
        mdUrl.searchParams.append('contentRating[]', rating);
      });
      mdUrl.searchParams.append('includes[]', 'author');
      mdUrl.searchParams.append('includes[]', 'artist');

      const response = await fetchImpl(mdUrl.toString(), {
        headers: { accept: 'application/json' },
        signal,
      });
      if (!response.ok) continue;

      const payload = await response.json();
      const entries = Array.isArray(payload?.data) ? payload.data : [];
      const matched = entries.filter((entry) => (
        doesRemoteTitleMatch(searchCandidates, extractMangaDexTitles(entry))
      ));
      if (matched.length > 0) return matched;
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return [];
}

export async function findReplacementCoverForTitle(
  auditItem,
  { pornhwaRawPayload = null, signal, verifyImage = checkImageUrlLoads, fetchImpl = fetch } = {},
) {
  const searchCandidates = buildSearchTitleCandidates(auditItem, pornhwaRawPayload);
  if (searchCandidates.length === 0) return null;

  const currentUrl = cleanText(auditItem?.coverImage);
  const pickWorkingUrl = async (urls = []) => {
    for (const rawUrl of urls) {
      const candidate = cleanText(rawUrl);
      if (!candidate || candidate === currentUrl) continue;
      const ok = await verifyImage(candidate, { signal });
      if (ok) return candidate;
    }
    return null;
  };

  const primaryQuery = searchCandidates[0];

  // 1. Live PornhwaDB lookup
  if (auditItem?.pornhwaRef && supabase) {
    try {
      const { data, error } = await supabase.functions.invoke('pornhwadb-proxy', {
        body: { path: 'list', search: primaryQuery, limit: 6 },
        signal,
      });
      if (!error && Array.isArray(data?.data)) {
        const expectedId = String(auditItem.pornhwaRef.external_id || '');
        const expectedSlug = cleanText(pornhwaRawPayload?.slug);
        const matched = data.data.find((entry) => (
          (expectedId && String(entry?.id) === expectedId)
          || (expectedSlug && cleanText(entry?.slug) === expectedSlug)
          || doesRemoteTitleMatch(searchCandidates, [entry?.title])
        ));
        if (matched?.coverImage) {
          const working = await pickWorkingUrl([matched.coverImage]);
          if (working) {
            return {
              coverUrl: working,
              bannerUrl: null,
              description: cleanText(matched.description) || null,
              source: 'pornhwadb',
              anilistId: null,
            };
          }
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  // 2. AniList GraphQL search
  const matches = await searchMatchingAniListMedia(auditItem, searchCandidates, { signal });
  for (const matched of matches) {
    const working = await pickWorkingUrl([matched?.coverImage?.extraLarge, matched?.coverImage?.large]);
    if (working) {
      return {
        coverUrl: working,
        bannerUrl: cleanText(matched?.bannerImage) || null,
        description: cleanExternalDescription(matched?.description) || null,
        source: 'anilist',
        anilistId: matched?.id || null,
      };
    }
  }

  // 3. MangaDex cross-link -> AniList (`links.al`) or MAL (`links.mal`) / Jikan
  const mediaType = auditItem?.type === 'anime' ? 'ANIME' : 'MANGA';
  if (mediaType === 'MANGA') {
    const matchedEntries = await searchMatchingMangaDexEntries(searchCandidates, { signal, fetchImpl });
    for (const entry of matchedEntries) {
      const { description: mdDesc, links } = extractMangaDexMetadata(entry);
      const alId = Number(links.al);
      if (Number.isInteger(alId) && alId > 0) {
        try {
          const alData = await queryAniListWithDirectFallback(
            ANILIST_SINGLE_MEDIA_GQL,
            { id: alId },
            { signal, allowDirectMediaById: true },
          );
          const media = alData?.Media;
          const working = await pickWorkingUrl([media?.coverImage?.extraLarge, media?.coverImage?.large]);
          if (working) {
            return {
              coverUrl: working,
              bannerUrl: cleanText(media?.bannerImage) || null,
              description: cleanExternalDescription(media?.description) || mdDesc || null,
              source: 'mangadex-anilist',
              anilistId: alId,
            };
          }
        } catch (error) {
          if (signal?.aborted) throw error;
        }
      }

      const malId = Number(links.mal) || Number(auditItem?.jikanMalId || 0);
      if (Number.isInteger(malId) && malId > 0) {
        try {
          const malData = await queryAniListWithDirectFallback(
            ANILIST_SINGLE_MEDIA_BY_MAL_GQL,
            { idMal: malId, type: 'MANGA' },
            { signal },
          );
          const media = malData?.Media;
          const working = await pickWorkingUrl([media?.coverImage?.extraLarge, media?.coverImage?.large]);
          if (working) {
            return {
              coverUrl: working,
              bannerUrl: cleanText(media?.bannerImage) || null,
              description: cleanExternalDescription(media?.description) || mdDesc || null,
              source: 'mangadex-mal',
              anilistId: media?.id || null,
            };
          }
        } catch (error) {
          if (signal?.aborted) throw error;
        }

        try {
          const jikanRes = await fetchImpl(`${JIKAN_MANGA_API_URL}/${malId}`, {
            headers: { accept: 'application/json' },
            signal,
          });
          if (jikanRes.ok) {
            const jikanJson = await jikanRes.json();
            const images = jikanJson?.data?.images || {};
            const working = await pickWorkingUrl([
              images?.webp?.large_image_url,
              images?.jpg?.large_image_url,
              images?.webp?.image_url,
              images?.jpg?.image_url,
            ]);
            if (working) {
              return {
                coverUrl: working,
                bannerUrl: null,
                description: cleanExternalDescription(jikanJson?.data?.synopsis) || mdDesc || null,
                source: 'jikan',
                anilistId: null,
              };
            }
          }
        } catch (error) {
          if (signal?.aborted) throw error;
        }
      }
    }
  }

  return null;
}

export function analyzeTitleCompleteness(record, relationCounts = {}) {
  const isAnime = record?.type === 'anime';
  const charactersCount = Number(relationCounts.charactersCount || 0);
  const charactersMissingImageCount = Number(relationCounts.charactersMissingImageCount || 0);
  const reviewsCount = Number(relationCounts.reviewsCount || 0);
  const moodsCount = Number(relationCounts.moodsCount || 0);
  const genresCount = Number(relationCounts.genresCount || 0);
  const staffCount = Number(relationCounts.staffCount || 0);
  const sourceRefs = Array.isArray(relationCounts.sourceRefs) ? relationCounts.sourceRefs : [];

  const applicableFields = [
    'cover',
    'characters',
    'reviews',
    'synopsis',
    'banner',
    'moods',
    'genres',
    'staff',
    ...(isAnime ? ['trailer'] : []),
  ];

  const missingFields = [];
  const hasBrokenCover = Boolean(relationCounts.brokenCover);

  if (!cleanText(record?.cover_image)) {
    missingFields.push('cover');
  } else if (hasBrokenCover) {
    missingFields.push('brokenCover');
  }
  if (charactersCount === 0) {
    missingFields.push('characters');
  } else if (charactersMissingImageCount > 0) {
    missingFields.push('characterImages');
  }
  if (reviewsCount === 0) missingFields.push('reviews');
  if (!cleanText(record?.synopsis)) missingFields.push('synopsis');
  if (!cleanText(record?.banner_image)) missingFields.push('banner');
  if (moodsCount === 0) missingFields.push('moods');
  if (genresCount === 0) missingFields.push('genres');
  if (isAnime && !cleanText(record?.trailer_url) && !cleanText(record?.trailer_video_id)) {
    missingFields.push('trailer');
  }
  if (staffCount === 0) missingFields.push('staff');

  const missingCoreCount = missingFields.filter((key) => applicableFields.includes(key)).length;
  const completedCount = Math.max(0, applicableFields.length - missingCoreCount);
  const completenessPct = applicableFields.length > 0
    ? Math.round((completedCount / applicableFields.length) * 100)
    : 100;

  const providers = [...new Set(sourceRefs.map((ref) => ref?.provider).filter(Boolean))];
  const anilistRef = sourceRefs.find((ref) => ref?.provider === 'anilist') || null;
  const jikanRef = sourceRefs.find((ref) => ref?.provider === 'jikan') || null;
  const pornhwaRef = sourceRefs.find((ref) => ref?.provider === 'pornhwadb') || null;

  const hasAutoFixableMissing = missingFields.some((key) => Boolean(AUDIT_FIELD_MAP[key]?.autoFixable));

  return {
    id: record.id,
    slug: record.slug,
    title: record.canonical_title || record.slug || `#${record.id}`,
    type: record.type,
    subtype: record.subtype,
    isAdult: Boolean(record.is_adult),
    releaseYear: record.release_year || null,
    avgScore: record.avg_score || null,
    popularityScore: record.popularity_score || 0,
    coverImage: record.cover_image || '',
    bannerImage: record.banner_image || '',
    synopsis: record.synopsis || '',
    trailerUrl: record.trailer_url || '',
    trailerVideoId: record.trailer_video_id || '',
    aliases: Array.isArray(record.aliases) ? record.aliases : [],
    counts: {
      characters: charactersCount,
      charactersMissingImage: charactersMissingImageCount,
      reviews: reviewsCount,
      moods: moodsCount,
      genres: genresCount,
      staff: staffCount,
    },
    missingFields,
    completenessPct,
    providers,
    anilistId: anilistRef?.external_id ? Number(anilistRef.external_id) : null,
    jikanMalId: jikanRef?.external_id ? Number(jikanRef.external_id) : null,
    pornhwaRef,
    canAutoFetch: hasAutoFixableMissing,
  };
}

async function fetchRowsForTitleIds(table, idColumn, selectColumns, titleIds = []) {
  if (!titleIds.length) return [];
  const rows = [];
  const CHUNK_SIZE = 100;
  for (let i = 0; i < titleIds.length; i += CHUNK_SIZE) {
    const chunk = titleIds.slice(i, i + CHUNK_SIZE);
    let offset = 0;
    while (true) {
      const { data, error } = await supabase
        .from(table)
        .select(selectColumns)
        .in(idColumn, chunk)
        .order('id', { ascending: true })
        .range(offset, offset + POSTGREST_MAX_ROWS - 1);
      if (error) {
        if (error.code === 'PGRST205') return [];
        throw error;
      }
      const batch = Array.isArray(data) ? data : [];
      if (batch.length > 0) {
        rows.push(...batch);
      }
      if (batch.length < POSTGREST_MAX_ROWS) break;
      offset += POSTGREST_MAX_ROWS;
    }
  }
  return rows;
}

export async function fetchAdminDataAuditSnapshot({ type = 'all', adultFilter = 'all', maxTitles = 200 } = {}) {
  ensureSupabase();

  const titles = [];
  for (let from = 0; from < maxTitles; from += AUDIT_PAGE_SIZE) {
    const to = Math.min(from + AUDIT_PAGE_SIZE - 1, maxTitles - 1);
    let query = supabase
      .from('canonical_titles')
      .select(`
        id,
        slug,
        canonical_title,
        type,
        subtype,
        is_adult,
        release_year,
        avg_score,
        popularity_score,
        cover_image,
        banner_image,
        synopsis,
        trailer_url,
        trailer_video_id,
        aliases:aliases_cache
      `)
      .order('popularity_score', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
      .range(from, to);

    if (type === 'anime') {
      query = query.eq('type', 'anime');
    } else if (type === 'manga') {
      query = query.eq('type', 'manga').neq('subtype', 'manhwa');
    } else if (type === 'manhwa') {
      query = query.eq('subtype', 'manhwa');
    }

    if (adultFilter === 'adult') {
      query = query.eq('is_adult', true);
    } else if (adultFilter === 'sfw') {
      query = query.eq('is_adult', false);
    }

    const { data, error } = await query;
    if (error) throw error;
    const batch = data || [];
    titles.push(...batch);
    if (batch.length < AUDIT_PAGE_SIZE) break;
  }

  const titleIds = titles.map((record) => record.id);

  const [
    characterRows,
    reviewRows,
    moodRows,
    genreRows,
    staffRows,
    sourceRefRows,
  ] = await Promise.all([
    fetchRowsForTitleIds('title_characters', 'canonical_title_id', 'id, canonical_title_id, image_url', titleIds),
    fetchRowsForTitleIds('title_reviews', 'title_id', 'id, title_id', titleIds),
    fetchRowsForTitleIds('title_moods', 'canonical_title_id', 'id, canonical_title_id', titleIds),
    fetchRowsForTitleIds('title_genres', 'canonical_title_id', 'id, canonical_title_id, genre_name', titleIds),
    fetchRowsForTitleIds('title_staff', 'canonical_title_id', 'id, canonical_title_id', titleIds),
    fetchRowsForTitleIds('title_source_refs', 'canonical_title_id', 'id, canonical_title_id, provider, external_id', titleIds),
  ]);

  const charCountMap = new Map();
  const charMissingImgMap = new Map();
  for (const row of characterRows) {
    const id = row.canonical_title_id;
    charCountMap.set(id, (charCountMap.get(id) || 0) + 1);
    if (!cleanText(row.image_url)) {
      charMissingImgMap.set(id, (charMissingImgMap.get(id) || 0) + 1);
    }
  }

  const reviewCountMap = new Map();
  for (const row of reviewRows) {
    reviewCountMap.set(row.title_id, (reviewCountMap.get(row.title_id) || 0) + 1);
  }

  const moodCountMap = new Map();
  for (const row of moodRows) {
    moodCountMap.set(row.canonical_title_id, (moodCountMap.get(row.canonical_title_id) || 0) + 1);
  }

  const genreCountMap = new Map();
  const genreNamesMap = new Map();
  for (const row of genreRows) {
    const id = row.canonical_title_id;
    genreCountMap.set(id, (genreCountMap.get(id) || 0) + 1);
    if (row.genre_name) {
      if (!genreNamesMap.has(id)) genreNamesMap.set(id, []);
      genreNamesMap.get(id).push(row.genre_name);
    }
  }

  const staffCountMap = new Map();
  for (const row of staffRows) {
    staffCountMap.set(row.canonical_title_id, (staffCountMap.get(row.canonical_title_id) || 0) + 1);
  }

  const sourceRefsMap = new Map();
  for (const row of sourceRefRows) {
    const id = row.canonical_title_id;
    if (!sourceRefsMap.has(id)) sourceRefsMap.set(id, []);
    sourceRefsMap.get(id).push(row);
  }

  const items = titles.map((record) => {
    const analyzed = analyzeTitleCompleteness(record, {
      charactersCount: charCountMap.get(record.id) || 0,
      charactersMissingImageCount: charMissingImgMap.get(record.id) || 0,
      reviewsCount: reviewCountMap.get(record.id) || 0,
      moodsCount: moodCountMap.get(record.id) || 0,
      genresCount: genreCountMap.get(record.id) || 0,
      staffCount: staffCountMap.get(record.id) || 0,
      sourceRefs: sourceRefsMap.get(record.id) || [],
    });
    return {
      ...analyzed,
      genreNames: genreNamesMap.get(record.id) || [],
    };
  });

  const missingFieldCounts = Object.fromEntries(AUDIT_FIELD_DEFS.map((field) => [field.key, 0]));
  let incompleteCount = 0;
  let totalPct = 0;

  for (const item of items) {
    totalPct += item.completenessPct;
    if (item.missingFields.length > 0) incompleteCount += 1;
    for (const fieldKey of item.missingFields) {
      if (fieldKey in missingFieldCounts) {
        missingFieldCounts[fieldKey] += 1;
      }
    }
  }

  return {
    items,
    summary: {
      total: items.length,
      incomplete: incompleteCount,
      complete: items.length - incompleteCount,
      averageCompleteness: items.length > 0 ? Math.round(totalPct / items.length) : 100,
      missingFieldCounts,
    },
  };
}

async function insertMissingGenres(titleId, genreList = []) {
  const unique = [...new Set(genreList.map(cleanText).filter(Boolean))];
  if (unique.length === 0) return { ok: false, genres: [] };
  const rows = unique.map((genre_name) => ({ canonical_title_id: titleId, genre_name }));
  const { error } = await supabase.from('title_genres').insert(rows);
  if (!error || error.code === '23505') {
    return { ok: true, genres: unique };
  }
  return { ok: false, genres: [], error: error.message };
}

async function insertMissingStaff(titleId, staffList = []) {
  const valid = staffList.filter((item) => cleanText(item?.name_full));
  if (valid.length === 0) return { ok: false };
  const rows = valid.map((item, idx) => ({
    canonical_title_id: titleId,
    anilist_id: item.anilist_id ?? null,
    name_full: cleanText(item.name_full),
    name_native: cleanText(item.name_native) || null,
    image_url: cleanText(item.image_url) || null,
    role: cleanText(item.role) || 'staff',
    sort_order: item.sort_order ?? idx,
  }));
  const { error } = await supabase.from('title_staff').insert(rows);
  if (!error || error.code === '23505') {
    return { ok: true };
  }
  return { ok: false, error: error.message };
}

async function insertJikanCharacters(titleId, jikanCharEntries = []) {
  if (!Array.isArray(jikanCharEntries) || jikanCharEntries.length === 0) return 0;
  const rawChars = jikanCharEntries.slice(0, 25).map((entry, idx) => {
    const node = entry?.character || {};
    const img = node?.images?.webp?.image_url || node?.images?.jpg?.image_url || null;
    const isPlaceholder = img && img.includes('questionmark_23');
    return {
      canonical_title_id: titleId,
      anilist_id: null,
      name_full: cleanText(node?.name)?.replace(/^([^,]+),\s*(.+)$/, '$2 $1') || null,
      name_native: null,
      image_url: isPlaceholder ? null : img,
      role: entry?.role ? String(entry.role).toUpperCase() : null,
      presentation_gender: 'unknown',
      sort_order: idx,
    };
  }).filter((row) => row.name_full);

  if (rawChars.length === 0) return 0;
  const annotated = annotateCharacterIdentities(rawChars);
  let inserted = 0;

  for (const row of annotated) {
    const { error } = await supabase.from('title_characters').insert({
      canonical_title_id: row.canonical_title_id,
      anilist_id: null,
      name_full: row.name_full,
      name_native: row.name_native,
      image_url: row.image_url,
      role: row.role,
      presentation_gender: row.presentation_gender ?? 'unknown',
      lead_type: row.lead_type ?? 'unknown',
      is_primary_protagonist: Boolean(row.is_primary_protagonist),
      is_primary_heroine: Boolean(row.is_primary_heroine),
      sort_order: row.sort_order ?? 0,
    });
    if (!error) inserted += 1;
  }
  return inserted;
}

export async function autoFixAdminTitleMissingData(auditItem, { signal } = {}) {
  ensureSupabase();
  if (!auditItem?.id) {
    throw new Error('Missing title id');
  }

  const missing = new Set(auditItem.missingFields || []);
  const updatedFields = [];
  const skippedFields = [];
  const errors = [];
  const titlePatch = {};
  const patchedFieldMap = new Map();

  let resolvedGenres = [...(auditItem.genreNames || [])];
  let resolvedTagNames = [];
  let resolvedSynopsis = auditItem.synopsis || '';
  let resolvedAnilistId = auditItem.anilistId || null;
  let resolvedMalId = auditItem.jikanMalId || null;

  const needsCoverRefresh = missing.has('cover') || missing.has('brokenCover');
  const mediaType = auditItem.type === 'anime' ? 'ANIME' : 'MANGA';

  // Load PornhwaDB raw_payload up front if linked so search candidates & fallbacks have full data
  let pornhwaRawPayload = auditItem.pornhwaRef?.raw_payload || null;
  if (auditItem.pornhwaRef && !pornhwaRawPayload) {
    const { data: refRow } = await supabase
      .from('title_source_refs')
      .select('raw_payload')
      .eq('canonical_title_id', auditItem.id)
      .eq('provider', 'pornhwadb')
      .maybeSingle();
    pornhwaRawPayload = refRow?.raw_payload || null;
  }

  const searchCandidates = buildSearchTitleCandidates(auditItem, pornhwaRawPayload);

  const applyAniListMediaFields = async (media) => {
    if (!media) return;
    if (media.id && !resolvedAnilistId) {
      resolvedAnilistId = Number(media.id);
    }
    if (Array.isArray(media.tags)) {
      resolvedTagNames = media.tags.map((t) => cleanText(t?.name)).filter(Boolean);
    }

    const candidateCovers = [media.coverImage?.extraLarge, media.coverImage?.large].filter(Boolean);
    if (needsCoverRefresh && !titlePatch.cover_image && candidateCovers.length > 0) {
      let workingCover = candidateCovers[0];
      if (missing.has('brokenCover')) {
        workingCover = null;
        for (const candidateUrl of candidateCovers) {
          if (candidateUrl === auditItem.coverImage) continue;
          const ok = await checkImageUrlLoads(candidateUrl, { signal });
          if (ok) {
            workingCover = candidateUrl;
            break;
          }
        }
      }
      if (workingCover) {
        titlePatch.cover_image = workingCover;
        patchedFieldMap.set('cover_image', missing.has('brokenCover') ? 'brokenCover' : 'cover');
      }
    }

    if (missing.has('banner') && !titlePatch.banner_image && cleanText(media.bannerImage)) {
      titlePatch.banner_image = cleanText(media.bannerImage);
      patchedFieldMap.set('banner_image', 'banner');
    }

    if (missing.has('synopsis') && !titlePatch.synopsis && cleanExternalDescription(media.description)) {
      titlePatch.synopsis = cleanExternalDescription(media.description);
      resolvedSynopsis = titlePatch.synopsis;
      patchedFieldMap.set('synopsis', 'synopsis');
    }

    if (missing.has('trailer') && !titlePatch.trailer_url && media.trailer?.id) {
      const site = String(media.trailer.site || '').toLowerCase();
      const videoId = String(media.trailer.id || '').trim();
      const trailerUrl = site === 'youtube'
        ? `https://www.youtube.com/watch?v=${videoId}`
        : site === 'dailymotion'
          ? `https://www.dailymotion.com/video/${videoId}`
          : null;
      if (trailerUrl || videoId) {
        Object.assign(titlePatch, {
          trailer_url: trailerUrl,
          trailer_site: site || null,
          trailer_video_id: videoId || null,
          trailer_thumbnail_url: media.trailer.thumbnail || null,
          trailer_source: 'anilist',
        });
        patchedFieldMap.set('trailer_url', 'trailer');
      }
    }

    if (missing.has('genres') && !updatedFields.includes('genres') && Array.isArray(media.genres) && media.genres.length > 0) {
      const res = await insertMissingGenres(auditItem.id, media.genres);
      if (res.ok) {
        resolvedGenres = res.genres;
        updatedFields.push('genres');
      } else if (res.error) {
        errors.push(`genres: ${res.error}`);
      }
    }
  };

  // 1. AniList resolution: direct ID -> MAL ID (`idMal`) -> Title/Synonym Search
  const needsExternalLookup = needsCoverRefresh
    || missing.has('banner')
    || missing.has('synopsis')
    || missing.has('genres')
    || missing.has('trailer')
    || missing.has('moods')
    || missing.has('characters')
    || missing.has('characterImages')
    || missing.has('staff');

  if (needsExternalLookup) {
    try {
      let media = null;
      if (resolvedAnilistId) {
        const data = await queryAniListWithDirectFallback(
          ANILIST_SINGLE_MEDIA_GQL,
          { id: resolvedAnilistId },
          { signal, allowDirectMediaById: true },
        );
        media = data?.Media || null;
      } else if (resolvedMalId) {
        const data = await queryAniListWithDirectFallback(
          ANILIST_SINGLE_MEDIA_BY_MAL_GQL,
          { idMal: resolvedMalId, type: mediaType },
          { signal },
        );
        media = data?.Media || null;
      }

      if (!media && searchCandidates.length > 0) {
        const matches = await searchMatchingAniListMedia(auditItem, searchCandidates, { signal });
        if (matches.length > 0) {
          // If brokenCover, prefer the first match whose cover actually loads
          if (missing.has('brokenCover')) {
            for (const candidateMedia of matches) {
              const urls = [candidateMedia?.coverImage?.extraLarge, candidateMedia?.coverImage?.large].filter(Boolean);
              let okCover = false;
              for (const u of urls) {
                if (u !== auditItem.coverImage && await checkImageUrlLoads(u, { signal })) {
                  okCover = true;
                  break;
                }
              }
              if (okCover) {
                media = candidateMedia;
                break;
              }
            }
          }
          if (!media) media = matches[0];
        }
      }

      if (media) {
        await applyAniListMediaFields(media);
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      errors.push(`AniList lookup: ${error.message || 'failed'}`);
    }
  }

  // 2. PornhwaDB raw_payload + live search fallback
  if (pornhwaRawPayload) {
    const raw = pornhwaRawPayload;
    if (needsCoverRefresh && !titlePatch.cover_image && cleanText(raw.coverImage)) {
      const candidateUrl = cleanText(raw.coverImage);
      const canUse = !missing.has('brokenCover')
        || (candidateUrl !== auditItem.coverImage && await checkImageUrlLoads(candidateUrl, { signal }));
      if (canUse) {
        titlePatch.cover_image = candidateUrl;
        patchedFieldMap.set('cover_image', missing.has('brokenCover') ? 'brokenCover' : 'cover');
      }
    }
    if (missing.has('synopsis') && !titlePatch.synopsis && cleanExternalDescription(raw.description)) {
      titlePatch.synopsis = cleanExternalDescription(raw.description);
      resolvedSynopsis = titlePatch.synopsis;
      patchedFieldMap.set('synopsis', 'synopsis');
    }
    if (missing.has('genres') && !updatedFields.includes('genres') && Array.isArray(raw.genreTags) && raw.genreTags.length > 0) {
      const res = await insertMissingGenres(auditItem.id, raw.genreTags);
      if (res.ok) {
        resolvedGenres = res.genres;
        updatedFields.push('genres');
      } else if (res.error) {
        errors.push(`genres: ${res.error}`);
      }
    }
    if (missing.has('staff') && !updatedFields.includes('staff') && Array.isArray(raw.creators) && raw.creators.length > 0) {
      const staffList = raw.creators
        .filter((creator) => creator?.canonicalName)
        .map((creator, index) => ({
          name_full: creator.canonicalName,
          role: creator.role || 'creator',
          sort_order: index,
        }));
      const res = await insertMissingStaff(auditItem.id, staffList);
      if (res.ok) updatedFields.push('staff');
      else if (res.error) errors.push(`staff: ${res.error}`);
    }
  }

  // 3. MangaDex & Jikan cross-link fallback when cover, banner, synopsis, genres, or IDs are still missing
  const stillNeedsMangaCrossLink = mediaType === 'MANGA' && (
    (needsCoverRefresh && !titlePatch.cover_image)
    || (missing.has('banner') && !titlePatch.banner_image)
    || (missing.has('synopsis') && !titlePatch.synopsis)
    || (missing.has('genres') && !updatedFields.includes('genres'))
    || (missing.has('staff') && !updatedFields.includes('staff') && !resolvedAnilistId)
    || ((missing.has('characters') || missing.has('characterImages')) && !resolvedAnilistId)
  );

  if (stillNeedsMangaCrossLink && searchCandidates.length > 0) {
    const mdMatches = await searchMatchingMangaDexEntries(searchCandidates, { signal });
    for (const entry of mdMatches) {
      const { description: mdDesc, genres: mdGenres, staff: mdStaff, links } = extractMangaDexMetadata(entry);
      const linkedAlId = Number(links.al);
      const linkedMalId = Number(links.mal);
      if (Number.isInteger(linkedMalId) && linkedMalId > 0 && !resolvedMalId) {
        resolvedMalId = linkedMalId;
      }

      if (Number.isInteger(linkedAlId) && linkedAlId > 0 && linkedAlId !== resolvedAnilistId) {
        try {
          const alData = await queryAniListWithDirectFallback(
            ANILIST_SINGLE_MEDIA_GQL,
            { id: linkedAlId },
            { signal, allowDirectMediaById: true },
          );
          if (alData?.Media) {
            await applyAniListMediaFields(alData.Media);
          }
        } catch (error) {
          if (signal?.aborted) throw error;
        }
      } else if (Number.isInteger(linkedMalId) && linkedMalId > 0 && !resolvedAnilistId) {
        try {
          const malData = await queryAniListWithDirectFallback(
            ANILIST_SINGLE_MEDIA_BY_MAL_GQL,
            { idMal: linkedMalId, type: 'MANGA' },
            { signal },
          );
          if (malData?.Media) {
            await applyAniListMediaFields(malData.Media);
          }
        } catch (error) {
          if (signal?.aborted) throw error;
        }
      }

      if (missing.has('synopsis') && !titlePatch.synopsis && mdDesc) {
        titlePatch.synopsis = mdDesc;
        resolvedSynopsis = mdDesc;
        patchedFieldMap.set('synopsis', 'synopsis');
      }
      if (missing.has('genres') && !updatedFields.includes('genres') && mdGenres.length > 0) {
        const res = await insertMissingGenres(auditItem.id, mdGenres);
        if (res.ok) {
          resolvedGenres = res.genres;
          updatedFields.push('genres');
        }
      }
      if (missing.has('staff') && !updatedFields.includes('staff') && mdStaff.length > 0) {
        const res = await insertMissingStaff(auditItem.id, mdStaff);
        if (res.ok) updatedFields.push('staff');
      }
      break;
    }
  }

  // 3.5 Direct Jikan manga metadata fallback if we have a MAL ID and still need cover / synopsis / genres / staff
  if (
    mediaType === 'MANGA'
    && resolvedMalId
    && (
      (needsCoverRefresh && !titlePatch.cover_image)
      || (missing.has('synopsis') && !titlePatch.synopsis)
      || (missing.has('genres') && !updatedFields.includes('genres'))
      || (missing.has('staff') && !updatedFields.includes('staff'))
    )
  ) {
    try {
      const jikanRes = await fetch(`${JIKAN_MANGA_API_URL}/${resolvedMalId}`, {
        headers: { accept: 'application/json' },
        signal,
      });
      if (jikanRes.ok) {
        const jikanJson = await jikanRes.json();
        const jikanData = jikanJson?.data;
        if (jikanData) {
          if (needsCoverRefresh && !titlePatch.cover_image) {
            const images = jikanData.images || {};
            const candidates = [
              images?.webp?.large_image_url,
              images?.jpg?.large_image_url,
              images?.webp?.image_url,
              images?.jpg?.image_url,
            ].filter(Boolean);
            for (const u of candidates) {
              if (u === auditItem.coverImage) continue;
              if (!missing.has('brokenCover') || await checkImageUrlLoads(u, { signal })) {
                titlePatch.cover_image = u;
                patchedFieldMap.set('cover_image', missing.has('brokenCover') ? 'brokenCover' : 'cover');
                break;
              }
            }
          }
          if (missing.has('synopsis') && !titlePatch.synopsis && cleanExternalDescription(jikanData.synopsis)) {
            titlePatch.synopsis = cleanExternalDescription(jikanData.synopsis);
            resolvedSynopsis = titlePatch.synopsis;
            patchedFieldMap.set('synopsis', 'synopsis');
          }
          if (missing.has('genres') && !updatedFields.includes('genres')) {
            const jkGenres = [
              ...(jikanData.genres || []).map((g) => g?.name),
              ...(jikanData.themes || []).map((g) => g?.name),
            ].filter(Boolean);
            const res = await insertMissingGenres(auditItem.id, jkGenres);
            if (res.ok) {
              resolvedGenres = res.genres;
              updatedFields.push('genres');
            }
          }
          if (missing.has('staff') && !updatedFields.includes('staff') && Array.isArray(jikanData.authors) && jikanData.authors.length > 0) {
            const jkStaff = jikanData.authors
              .filter((a) => cleanText(a?.name))
              .map((a, idx) => ({
                name_full: cleanText(a.name).replace(/^([^,]+),\s*(.+)$/, '$2 $1'),
                role: 'author',
                sort_order: idx,
              }));
            const res = await insertMissingStaff(auditItem.id, jkStaff);
            if (res.ok) updatedFields.push('staff');
          }
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  // Last-resort PornhwaDB live cover check if still needed
  if (needsCoverRefresh && !titlePatch.cover_image && auditItem.pornhwaRef) {
    try {
      const liveCover = await findReplacementCoverForTitle(auditItem, { pornhwaRawPayload, signal });
      if (liveCover?.coverUrl) {
        titlePatch.cover_image = liveCover.coverUrl;
        patchedFieldMap.set('cover_image', missing.has('brokenCover') ? 'brokenCover' : 'cover');
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  // 4. Apply canonical_titles patch
  if (Object.keys(titlePatch).length > 0) {
    const { error } = await supabase
      .from('canonical_titles')
      .update({
        ...titlePatch,
        last_synced_at: new Date().toISOString(),
      })
      .eq('id', auditItem.id);
    if (error) {
      errors.push(`title update: ${error.message}`);
    } else {
      for (const fieldKey of patchedFieldMap.values()) {
        updatedFields.push(fieldKey);
      }
    }
  }

  if (needsCoverRefresh && !updatedFields.includes('cover') && !updatedFields.includes('brokenCover')) {
    skippedFields.push(missing.has('brokenCover') ? 'brokenCover' : 'cover');
  }

  // 5. Derive moods if still missing
  if (missing.has('moods')) {
    const derivedMoodIds = deriveAuditMoodIds({
      synopsis: resolvedSynopsis,
      genres: resolvedGenres,
      tags: resolvedTagNames,
      isAdult: auditItem.isAdult,
    });
    if (derivedMoodIds.length > 0) {
      const moodRows = derivedMoodIds.map((mood_id) => ({
        canonical_title_id: auditItem.id,
        mood_id,
      }));
      const { error } = await supabase.from('title_moods').insert(moodRows);
      if (!error || error.code === '23505') {
        updatedFields.push('moods');
      } else {
        errors.push(`moods: ${error.message}`);
      }
    } else {
      skippedFields.push('moods');
    }
  }

  // 6. Multi-source Characters & Staff sync (PornhwaDB -> AniList -> Jikan)
  let charsSatisfied = !missing.has('characters') && !missing.has('characterImages');
  let staffSatisfied = !missing.has('staff') || updatedFields.includes('staff');

  if (!charsSatisfied && pornhwaRawPayload?.slug) {
    try {
      const payload = await fetchPornhwaDbCharactersViaProxy(pornhwaRawPayload.slug, signal);
      const pwChars = Array.isArray(payload?.data) ? payload.data : [];
      const hasUsableChars = missing.has('characters')
        ? pwChars.length > 0
        : pwChars.some((c) => cleanText(c?.image));
      if (hasUsableChars) {
        const count = await upsertPornhwaDbCharacters(auditItem.id, pwChars);
        if (count > 0) {
          updatedFields.push(missing.has('characters') ? 'characters' : 'characterImages');
          charsSatisfied = true;
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  if ((!charsSatisfied || !staffSatisfied) && resolvedAnilistId) {
    try {
      const media = await fetchAniListCharStaff(resolvedAnilistId, signal, { targetCharacterCount: 25 });
      if (media) {
        const alCharEdges = Array.isArray(media?.characters?.edges) ? media.characters.edges : [];
        const alStaffEdges = Array.isArray(media?.staff?.edges) ? media.staff.edges : [];

        if (!charsSatisfied && alCharEdges.length > 0) {
          // If staff was ALREADY populated and AniList has 0 staff, only upsert characters so we don't wipe existing staff
          if (staffSatisfied && alStaffEdges.length === 0) {
            const { data: existingStaff } = await supabase
              .from('title_staff')
              .select('anilist_id, name_full, name_native, image_url, role, sort_order')
              .eq('canonical_title_id', auditItem.id);
            const result = await upsertCharStaff(auditItem.id, media, { pruneStaleCharacters: false });
            if (Array.isArray(existingStaff) && existingStaff.length > 0) {
              await insertMissingStaff(auditItem.id, existingStaff);
            }
            if (result.chars > 0) {
              updatedFields.push(missing.has('characters') ? 'characters' : 'characterImages');
              charsSatisfied = true;
            }
          } else {
            const result = await upsertCharStaff(auditItem.id, media, { pruneStaleCharacters: false });
            if (result.chars > 0) {
              updatedFields.push(missing.has('characters') ? 'characters' : 'characterImages');
              charsSatisfied = true;
            }
            if (result.staff > 0 && !staffSatisfied) {
              updatedFields.push('staff');
              staffSatisfied = true;
            }
          }
        } else if (!staffSatisfied && alStaffEdges.length > 0) {
          const staffList = alStaffEdges.map((edge, idx) => ({
            anilist_id: edge.node?.id ?? null,
            name_full: edge.node?.name?.full ?? null,
            name_native: edge.node?.name?.native ?? null,
            image_url: edge.node?.image?.medium ?? null,
            role: edge.role ?? null,
            sort_order: idx,
          }));
          const res = await insertMissingStaff(auditItem.id, staffList);
          if (res.ok) {
            updatedFields.push('staff');
            staffSatisfied = true;
          }
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      errors.push(`AniList characters: ${error.message || 'failed'}`);
    }
  }

  if (!charsSatisfied && missing.has('characters') && mediaType === 'MANGA' && resolvedMalId) {
    try {
      const jkRes = await fetch(`${JIKAN_MANGA_API_URL}/${resolvedMalId}/characters`, {
        headers: { accept: 'application/json' },
        signal,
      });
      if (jkRes.ok) {
        const jkJson = await jkRes.json();
        const inserted = await insertJikanCharacters(auditItem.id, jkJson?.data || []);
        if (inserted > 0) {
          updatedFields.push('characters');
          charsSatisfied = true;
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  if (!charsSatisfied && (missing.has('characters') || missing.has('characterImages'))) {
    skippedFields.push(missing.has('characters') ? 'characters' : 'characterImages');
  }
  if (!staffSatisfied && missing.has('staff')) {
    skippedFields.push('staff');
  }

  // 7. Trailer fallback for anime if AniList didn't provide one
  if (missing.has('trailer') && auditItem.type === 'anime' && !updatedFields.includes('trailer')) {
    try {
      const fallbackTrailer = await resolveAdminTrailerFromFallbackSources({
        titleRecord: {
          canonical_title: auditItem.title,
          type: auditItem.type,
          subtype: auditItem.subtype,
          release_year: auditItem.releaseYear,
        },
        aliases: auditItem.aliases,
      });
      if (fallbackTrailer?.trailer_url || fallbackTrailer?.trailer_video_id) {
        await updateAdminTitleTrailerPatch(auditItem.id, {
          trailer_url: fallbackTrailer.trailer_url || null,
          trailer_site: fallbackTrailer.trailer_site || 'youtube',
          trailer_video_id: fallbackTrailer.trailer_video_id || null,
          trailer_thumbnail_url: fallbackTrailer.trailer_thumbnail_url || null,
          trailer_source: fallbackTrailer.trailer_source || 'fallback',
        });
        updatedFields.push('trailer');
      } else {
        skippedFields.push('trailer');
      }
    } catch (error) {
      errors.push(`trailer: ${error.message || 'failed'}`);
    }
  }

  return {
    updatedFields: [...new Set(updatedFields)],
    skippedFields: [...new Set(skippedFields)],
    errors,
  };
}

export async function quickUpdateAdminTitleMissingFields(titleId, patch = {}) {
  ensureSupabase();
  const payload = {};
  if ('cover_image' in patch) payload.cover_image = cleanText(patch.cover_image) || null;
  if ('banner_image' in patch) payload.banner_image = cleanText(patch.banner_image) || null;
  if ('synopsis' in patch) payload.synopsis = cleanText(patch.synopsis) || null;
  if ('trailer_url' in patch) payload.trailer_url = cleanText(patch.trailer_url) || null;

  const { error } = await supabase
    .from('canonical_titles')
    .update({
      ...payload,
      last_synced_at: new Date().toISOString(),
    })
    .eq('id', titleId);

  if (error) throw error;
  return payload;
}

export async function quickAddAdminTitleReview({ titleId, userId, body, spoiler = false }) {
  return saveTitleReview({
    titleId,
    userId,
    body: cleanText(body),
    spoiler: Boolean(spoiler),
  });
}

export function checkImageUrlLoads(url, { timeoutMs = 8000, signal } = {}) {
  const trimmed = cleanText(url);
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed.includes('battle-placeholder')) {
    return Promise.resolve(false);
  }
  if (!/^(https?:\/\/|\/\/|\/|data:image\/)/i.test(trimmed)) {
    return Promise.resolve(false);
  }
  if (typeof Image === 'undefined') return Promise.resolve(true);

  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }

    const img = new Image();
    let settled = false;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };

    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    img.onload = () => finish(img.naturalWidth >= 24 && img.naturalHeight >= 24);
    img.onerror = () => finish(false);
    img.decoding = 'async';
    img.src = trimmed;
  });
}

export async function scanBrokenCoverImages(items = [], { concurrency = 10, timeoutMs = 7000, signal, onProgress } = {}) {
  const candidates = items.filter((item) => cleanText(item?.coverImage));
  const brokenIds = new Set();
  let checked = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < candidates.length && !signal?.aborted) {
      const idx = cursor;
      cursor += 1;
      const item = candidates[idx];
      const ok = await checkImageUrlLoads(item.coverImage, { timeoutMs, signal });
      if (signal?.aborted) break;
      if (!ok) {
        brokenIds.add(item.id);
      }
      checked += 1;
      onProgress?.({ checked, total: candidates.length, brokenCount: brokenIds.size });
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), candidates.length || 1);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return brokenIds;
}
