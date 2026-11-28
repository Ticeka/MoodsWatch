import { fetchAniListGraphQL } from '@/shared/lib/anilist';
import { getMediaDisplayTitle, normalizeAniListDate } from './adminFetchNormalization';

const ANILIST_TITLE_PAGE_TIMEOUT_MS = 25_000;
const ANILIST_TITLE_SAVE_TIMEOUT_MS = 25_000;
const ANILIST_TITLE_PAGE_INTERVAL_MS = 2_200;
const ANILIST_CHARACTER_PAGE_SIZE = 25;
const ANILIST_CHARACTER_PAGE_HARD_LIMIT = 40;
export const ANILIST_CHARACTER_ROLE_OPTIONS = ['MAIN', 'SUPPORTING', 'BACKGROUND'];
const ANILIST_RATE_LIMIT_MAX_RETRIES = 4;
const ANILIST_RATE_LIMIT_BASE_DELAY_MS = 2500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CHAR_STAFF_GQL = `query($id:Int!$characterPage:Int!$characterPerPage:Int!){Media(id:$id){characters(page:$characterPage,perPage:$characterPerPage,sort:[ROLE,RELEVANCE]){pageInfo{currentPage hasNextPage}edges{role node{id gender name{full native}image{medium}}voiceActors(language:JAPANESE){id name{full native}image{medium}}}}staff(sort:RELEVANCE,perPage:25){edges{role node{id name{full native}image{medium}}}}}}`;

const TITLES_GQL = `
  query AdminAniListTitles(
    $page: Int!, $perPage: Int!, $type: MediaType!, $sort: [MediaSort!],
    $formatIn: [MediaFormat!], $status: MediaStatus, $statusNot: MediaStatus, $countryOfOrigin: CountryCode,
    $averageScoreGreater: Int, $popularityGreater: Int,
    $startDateBefore: FuzzyDateInt, $startDateAfter: FuzzyDateInt
  ) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { hasNextPage }
      media(
        type: $type, sort: $sort, isAdult: false, format_in: $formatIn,
        status: $status, status_not: $statusNot, countryOfOrigin: $countryOfOrigin,
        averageScore_greater: $averageScoreGreater, popularity_greater: $popularityGreater,
        startDate_lesser: $startDateBefore, startDate_greater: $startDateAfter
      ) {
        id type format status seasonYear episodes duration chapters volumes countryOfOrigin isAdult popularity averageScore
        description(asHtml: false)
        siteUrl
        startDate { year month day }
        endDate { year month day }
        title { romaji english native }
        synonyms
        coverImage { extraLarge large }
        bannerImage genres tags { name rank } trailer { id site thumbnail }
      }
    }
  }
`;

function localDateKey(date) {
  return normalizeAniListDate({
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  });
}

function withTitleDeadline(run, timeoutMs, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason);

  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', forwardAbort, { once: true });
  const timeout = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
  const canceled = new Promise((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
  });

  // Supabase may wait for auth before it passes the signal to fetch.
  return Promise.race([Promise.resolve().then(() => run(controller.signal)), canceled]).finally(() => {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', forwardAbort);
  });
}

export async function fetchAdminAniListTitlePage(variables, signal, now = new Date()) {
  const onlyReleased = variables.sort?.includes('START_DATE_DESC') && variables.status !== 'NOT_YET_RELEASED';
  const today = localDateKey(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const dateFilter = onlyReleased
    ? {
        startDateBefore: Number(localDateKey(tomorrow).replaceAll('-', '')),
        // The upper bound alone includes undated entries ahead of real release dates.
        startDateAfter: 10_000_000,
        ...(!variables.status && { statusNot: 'NOT_YET_RELEASED' }),
      }
    : {};
  const data = await withTitleDeadline(
    (requestSignal) => fetchAniListGraphQL(TITLES_GQL, { ...variables, ...dateFilter }, { signal: requestSignal }),
    ANILIST_TITLE_PAGE_TIMEOUT_MS,
    signal,
  );

  const page = data?.Page;
  if (!Array.isArray(page?.media) || typeof page.pageInfo?.hasNextPage !== 'boolean') {
    throw new Error('AniList returned an invalid title page');
  }
  if (!onlyReleased) return page;

  return {
    ...page,
    media: page.media.filter((media) => {
      const start = normalizeAniListDate(media?.startDate);
      return start && start <= today && media?.status !== 'NOT_YET_RELEASED';
    }),
  };
}

function waitBeforeNextPage(signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timeout = setTimeout(finish, ANILIST_TITLE_PAGE_INTERVAL_MS);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export async function runAdminAniListTitleFetch({ pages, loadPage, saveMedia, signal, notify }) {
  const counts = { page: 0, totalPages: pages, fetched: 0, imported: 0, updated: 0, skipped: 0, errors: 0 };
  const emit = (event, details = {}) => notify(event, { ...counts }, details);

  titlePages: for (let page = 1; page <= pages && !signal.aborted; page += 1) {
    counts.page = page;
    emit('page');
    let result;
    try {
      result = await loadPage(page, signal);
    } catch (error) {
      if (!signal.aborted) {
        counts.errors += 1;
        emit('pageError', { error });
      }
      break;
    }
    if (signal.aborted) break;

    emit('received', { count: result.media.length });
    for (const media of result.media) {
      if (signal.aborted) break titlePages;
      const title = getMediaDisplayTitle(media);
      emit('saving', { title });

      // Let the current save finish when stopped so its separate writes can complete.
      counts.fetched += 1;
      let action;
      try {
        action = await withTitleDeadline((saveSignal) => saveMedia(media, saveSignal), ANILIST_TITLE_SAVE_TIMEOUT_MS);
        if (!['imported', 'updated', 'skipped'].includes(action)) {
          throw new Error('Unexpected catalog save result');
        }
      } catch (error) {
        counts.errors += 1;
        emit('saveError', { title, error });
        if (error?.name === 'TimeoutError') break titlePages;
        continue;
      }
      counts[action] += 1;
      emit('saved', { title, action });
    }

    if (signal.aborted) break;
    if (!result.pageInfo.hasNextPage) {
      emit('lastPage');
      break;
    }
    if (page < pages) {
      emit('waiting');
      await waitBeforeNextPage(signal);
    }
  }

  const hasResults = counts.imported + counts.updated + counts.skipped > 0;
  const outcome = signal.aborted ? 'stopped'
    : counts.errors ? (hasResults ? 'partial' : 'failed')
      : hasResults ? 'completed' : 'empty';
  return { ...counts, outcome };
}

export function isAniListRateLimitError(error) {
  const message = String(error?.message || '').toLowerCase();
  return message.includes('429') || message.includes('rate limit');
}

function getAniListCharacterEdgeKey(edge) {
  const characterId = edge?.node?.id ?? null;
  const role = String(edge?.role || '').toUpperCase();
  return `${characterId ?? 'unknown'}:${role}`;
}

function getStoredCharacterRowKey(row) {
  return `${row?.anilist_id ?? row?.name_full ?? 'unknown'}:${String(row?.role || '').toUpperCase()}`;
}

export function buildStoredCharacterKeySet(rows, options = {}) {
  const allowedRoles = new Set((options.allowedRoles || ANILIST_CHARACTER_ROLE_OPTIONS).map((role) => String(role || '').toUpperCase()));
  return new Set(
    (rows || [])
      .filter((row) => allowedRoles.has(String(row?.role || '').toUpperCase()))
      .filter((row) => !options.imageOnly || row?.image_url)
      .map((row) => getStoredCharacterRowKey(row)),
  );
}

export async function fetchAniListCharStaff(anilistId, signal, options = {}) {
  const aggregatedEdges = [];
  const seenCharacterKeys = new Set();
  let currentPage = 1;
  let staffEdges = [];
  let lastMedia = null;
  let partialCharacterSync = false;

  while (currentPage <= ANILIST_CHARACTER_PAGE_HARD_LIMIT) {
    let data = null;

    for (let attempt = 0; attempt <= ANILIST_RATE_LIMIT_MAX_RETRIES; attempt += 1) {
      try {
        data = await fetchAniListGraphQL(
          CHAR_STAFF_GQL,
          { id: anilistId, characterPage: currentPage, characterPerPage: ANILIST_CHARACTER_PAGE_SIZE },
          { signal, allowDirectMediaById: true },
        );
        break;
      } catch (error) {
        if (signal?.aborted) throw error;
        if (!isAniListRateLimitError(error) || attempt === ANILIST_RATE_LIMIT_MAX_RETRIES) {
          throw error;
        }
        const retryDelay = ANILIST_RATE_LIMIT_BASE_DELAY_MS * (2 ** attempt) + Math.round(Math.random() * 400);
        await sleep(retryDelay);
      }
    }

    const media = data?.Media || null;
    if (!media) {
      return lastMedia;
    }

    lastMedia = media;
    for (const edge of media.characters?.edges || []) {
      const dedupeKey = getAniListCharacterEdgeKey(edge);
      if (seenCharacterKeys.has(dedupeKey)) {
        continue;
      }
      seenCharacterKeys.add(dedupeKey);
      aggregatedEdges.push(edge);
    }

    if (currentPage === 1) {
      staffEdges = media.staff?.edges || [];
    }

    if (options.targetCharacterCount > 0) {
      const filteredKeys = new Set(
        aggregatedEdges.map((edge) => getAniListCharacterEdgeKey(edge)),
      );
      for (const existingKey of options.existingCharacterKeys || []) {
        filteredKeys.add(existingKey);
      }
      if (filteredKeys.size >= options.targetCharacterCount) {
        partialCharacterSync = Boolean(media.characters?.pageInfo?.hasNextPage);
        break;
      }
    }

    if (!media.characters?.pageInfo?.hasNextPage || !(media.characters?.edges || []).length) {
      break;
    }

    currentPage += 1;
    await sleep(500);
  }

  return {
    ...lastMedia,
    characters: {
      ...lastMedia?.characters,
      edges: aggregatedEdges,
    },
    staff: {
      ...lastMedia?.staff,
      edges: staffEdges,
    },
    syncMeta: {
      partialCharacterSync,
    },
  };
}

function filterAniListCharacterEdges(edges, options = {}) {
  const allowedRoles = new Set((options.allowedRoles || ANILIST_CHARACTER_ROLE_OPTIONS).map((role) => String(role || '').toUpperCase()));
  let filtered = (edges || []).filter((edge) => allowedRoles.has(String(edge?.role || '').toUpperCase()));

  if (options.imageOnly) {
    filtered = filtered.filter((edge) => edge?.node?.image?.medium);
  }

  if (options.maxCharactersPerTitle > 0) {
    filtered = filtered.slice(0, options.maxCharactersPerTitle);
  }

  return filtered;
}

export function buildFilteredAniListCharStaffMedia(media, options = {}) {
  if (!media) return media;
  return {
    ...media,
    characters: {
      ...media.characters,
      edges: filterAniListCharacterEdges(media.characters?.edges || [], options),
    },
    syncMeta: media.syncMeta,
  };
}
