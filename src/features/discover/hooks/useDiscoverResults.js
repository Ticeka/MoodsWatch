import { useEffect, useMemo, useState } from 'react';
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

function createEmptyTitleState(page) {
  return {
    ...INITIAL_TITLE_STATE,
    page: Math.max(1, Number(page) || 1),
  };
}

function buildErrorMessage(result, fallbackMessage) {
  return result.error?.message || fallbackMessage || '';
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

  const queryResults = useQueries({
    queries: [
      {
        queryKey: ['discover', 'titles', debouncedParams, showAdult],
        queryFn: () => listTitles({
          type: debouncedParams.titleType,
          query: debouncedParams.query,
          tag: debouncedParams.tag,
          sortBy: debouncedParams.sortBy,
          page: debouncedParams.scope === 'titles' ? debouncedParams.page : 1,
          pageSize: titlePageSize,
          showAdult,
        }),
        placeholderData: (previousData) => previousData,
        staleTime: 2 * 60_000,
        gcTime: 15 * 60_000,
      },
      {
        queryKey: ['discover', 'posts', debouncedParams.query, entityLimit, showAdult],
        queryFn: () => searchPosts({ query: debouncedParams.query, limit: entityLimit, showAdult }),
        placeholderData: (previousData) => previousData,
        staleTime: 60_000,
        gcTime: 10 * 60_000,
      },
      {
        queryKey: ['discover', 'profiles', debouncedParams.query, entityLimit],
        queryFn: () => searchProfiles({ query: debouncedParams.query, limit: entityLimit }),
        placeholderData: (previousData) => previousData,
        staleTime: 60_000,
        gcTime: 10 * 60_000,
      },
      {
        queryKey: ['discover', 'tierlists', debouncedParams.query, userId || 'anon', entityLimit],
        queryFn: () => searchTierlists({ query: debouncedParams.query, userId, limit: entityLimit }),
        placeholderData: (previousData) => previousData,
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

  const loading = useMemo(() => ({
    titles: titlesQuery.isPending && !titlesQuery.data,
    posts: postsQuery.isPending && !postsQuery.data,
    people: profilesQuery.isPending && !profilesQuery.data,
    tierlists: tierlistsQuery.isPending && !tierlistsQuery.data,
  }), [postsQuery.data, postsQuery.isPending, profilesQuery.data, profilesQuery.isPending, tierlistsQuery.data, tierlistsQuery.isPending, titlesQuery.data, titlesQuery.isPending]);

  const error = useMemo(() => ({
    titles: buildErrorMessage(titlesQuery, t('discover.discoverCatalogError')),
    posts: buildErrorMessage(postsQuery, t('discover.postsLoadError')),
    people: buildErrorMessage(profilesQuery, t('discover.peopleLoadError')),
    tierlists: buildErrorMessage(tierlistsQuery, t('discover.tierlistsLoadError')),
  }), [postsQuery, profilesQuery, t, tierlistsQuery, titlesQuery]);

  return {
    titlesState,
    posts,
    profiles,
    tierlists,
    loading,
    error,
    catalogInfo,
    retry: () => Promise.all(queryResults.map((result) => result.refetch())),
  };
}

export default useDiscoverResults;
