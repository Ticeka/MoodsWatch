import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { listTitles, getCacheInfo, clearTitlesCache } from '../lib/recommend';
import { clearEntitySearchCache, searchPosts, searchProfiles, searchTierlists } from '../api/entitySearchApi';
import { getSearchIntent } from '../lib/searchMatch';
import {
  TITLE_PREVIEW_SIZE,
  TITLE_PAGE_SIZE,
  ENTITY_PREVIEW_LIMIT,
  ENTITY_FULL_LIMIT,
  ENTITY_FOCUSED_PREVIEW_LIMIT,
  ENTITY_FOCUSED_FULL_LIMIT,
} from '../constants/discoverConfig';

function resolveEntityLimit(scope, query) {
  const intent = getSearchIntent(query);
  const isEntityScope = ['people', 'posts', 'tierlists'].includes(scope);

  if (!isEntityScope) {
    return intent.isBroad || intent.isShort ? ENTITY_PREVIEW_LIMIT : ENTITY_FOCUSED_PREVIEW_LIMIT;
  }

  return intent.isBroad || intent.isShort ? ENTITY_FULL_LIMIT : ENTITY_FOCUSED_FULL_LIMIT;
}

const INITIAL_TITLE_STATE = { items: [], total: 0, totalPages: 1, page: 1 };
const SECTION_ERROR_KEYS = {
  titles: 'discover.discoverCatalogError',
  posts: 'discover.postsLoadError',
  people: 'discover.peopleLoadError',
  tierlists: 'discover.tierlistsLoadError',
};
const TITLES_REQUEST_TIMEOUT_MS = 10_000;

async function loadTitles(options, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  signal.addEventListener('abort', abort, { once: true });
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = window.setTimeout(() => {
      reject(new Error('Discover title request timed out'));
      abort();
    }, TITLES_REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([listTitles({ ...options, signal: controller.signal }), deadline]);
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}

function createEmptyTitleState(page) {
  return {
    ...INITIAL_TITLE_STATE,
    page: Math.max(1, Number(page) || 1),
  };
}

function buildErrorMessage(result, fallbackMessage, offlineMessage) {
  if (result.data !== undefined || result.isFetching) return '';
  if (result.isPaused) return offlineMessage;
  return result.isError ? fallbackMessage : '';
}

export function useDiscoverResults({
  query,
  scope,
  titleType,
  tag,
  sortBy,
  page,
  showAdult,
  userId,
  t,
}) {
  const [debouncedParams, setDebouncedParams] = useState({
    query,
    tag,
    page,
    scope,
    titleType,
    sortBy,
  });

  useEffect(() => {
    const delay = query.trim().length >= 2 ? 220 : tag ? 120 : 0;
    const timeoutId = window.setTimeout(() => {
      setDebouncedParams({ query, tag, page, scope, titleType, sortBy });
    }, delay);

    return () => window.clearTimeout(timeoutId);
  }, [page, query, scope, sortBy, tag, titleType]);

  const titlePageSize = debouncedParams.scope === 'titles' ? TITLE_PAGE_SIZE : TITLE_PREVIEW_SIZE;
  const entityLimit = resolveEntityLimit(debouncedParams.scope, debouncedParams.query);
  const isNewestSort = debouncedParams.sortBy === 'year';

  const queryResults = useQueries({
    queries: [
      {
        queryKey: ['discover', 'titles', debouncedParams, showAdult],
        queryFn: ({ signal }) => loadTitles({
          type: debouncedParams.titleType,
          query: debouncedParams.query,
          tag: debouncedParams.tag,
          sortBy: debouncedParams.sortBy,
          page: debouncedParams.scope === 'titles' ? debouncedParams.page : 1,
          pageSize: titlePageSize,
          showAdult,
        }, signal),
        staleTime: isNewestSort ? 0 : 2 * 60_000,
        refetchOnMount: isNewestSort,
        refetchOnWindowFocus: isNewestSort,
        gcTime: 15 * 60_000,
        retry: 1,
      },
      {
        queryKey: ['discover', 'posts', debouncedParams.query, entityLimit, showAdult],
        queryFn: () => searchPosts({ query: debouncedParams.query, limit: entityLimit, showAdult }),
        staleTime: 60_000,
        gcTime: 10 * 60_000,
      },
      {
        queryKey: ['discover', 'profiles', debouncedParams.query, entityLimit],
        queryFn: () => searchProfiles({ query: debouncedParams.query, limit: entityLimit }),
        staleTime: 60_000,
        gcTime: 10 * 60_000,
      },
      {
        queryKey: ['discover', 'tierlists', debouncedParams.query, userId || 'anon', entityLimit],
        queryFn: () => searchTierlists({ query: debouncedParams.query, userId, limit: entityLimit }),
        staleTime: 60_000,
        gcTime: 10 * 60_000,
      },
    ],
  });

  const [titlesQuery, postsQuery, profilesQuery, tierlistsQuery] = queryResults;

  const catalogInfo = getCacheInfo();

  useEffect(() => {
    const handleRebuild = () => {
      clearTitlesCache();
      clearEntitySearchCache();
      void Promise.all(queryResults.map((result) => result.refetch()));
    };

    window.addEventListener('moodtoon:recommendations-rebuild', handleRebuild);
    return () => window.removeEventListener('moodtoon:recommendations-rebuild', handleRebuild);
  }, [queryResults]);

  const titlesState = titlesQuery.data || createEmptyTitleState(debouncedParams.page);
  const posts = postsQuery.data || [];
  const profiles = profilesQuery.data || [];
  const tierlists = tierlistsQuery.data || [];

  const sections = { titles: titlesQuery, posts: postsQuery, people: profilesQuery, tierlists: tierlistsQuery };
  const offlineMessage = t('discover.offlineResults');
  const loading = {};
  const error = {};
  for (const [section, result] of Object.entries(sections)) {
    loading[section] = result.isFetching && result.data === undefined;
    error[section] = buildErrorMessage(result, t(SECTION_ERROR_KEYS[section]), offlineMessage);
  }

  return {
    titlesState,
    posts,
    profiles,
    tierlists,
    loading,
    error,
    catalogInfo,
    retry: (section) => sections[section].refetch(),
  };
}

export default useDiscoverResults;
