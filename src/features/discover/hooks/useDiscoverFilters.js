import { useCallback, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';

const INITIAL_FILTERS = {
  scope: 'all',
  titleType: 'all',
  tag: '',
  page: 1,
  sortBy: 'popularity',
};

export function useDiscoverFilters() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [filters, setFilters] = useHistoryEntryState('discover.filters', INITIAL_FILTERS);
  const [lastSyncedSearch, setLastSyncedSearch] = useState(location.search);

  if (location.search !== lastSyncedSearch) {
    setLastSyncedSearch(location.search);
    const nextUrlQuery = new URLSearchParams(location.search).get('q') || '';
    setQuery(nextUrlQuery);
  }

  const syncQueryToUrl = useCallback((nextQuery) => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextQuery) nextParams.set('q', nextQuery);
    else nextParams.delete('q');
    const nextSearchString = nextParams.toString();
    setLastSyncedSearch(nextSearchString ? `?${nextSearchString}` : '');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const updateQuery = useCallback((nextQuery, { resetPage = true, syncUrl = true } = {}) => {
    setQuery(nextQuery);
    if (resetPage) setFilters((prev) => ({ ...prev, page: 1 }));
    if (syncUrl) syncQueryToUrl(nextQuery);
  }, [setFilters, syncQueryToUrl]);

  const setScope = useCallback((scope) => {
    setFilters((prev) => ({ ...prev, scope, page: 1 }));
  }, [setFilters]);

  const setTitleType = useCallback((titleType) => {
    setFilters((prev) => ({ ...prev, titleType, page: 1 }));
  }, [setFilters]);

  const setTag = useCallback((tag) => {
    setFilters((prev) => ({ ...prev, tag, page: 1 }));
  }, [setFilters]);

  const toggleTag = useCallback((tag) => {
    setFilters((prev) => ({ ...prev, tag: prev.tag === tag ? '' : tag, page: 1 }));
  }, [setFilters]);

  const setPage = useCallback((page) => {
    setFilters((prev) => ({ ...prev, page }));
  }, [setFilters]);

  const setSortBy = useCallback((sortBy) => {
    setFilters((prev) => ({ ...prev, sortBy, page: 1 }));
  }, [setFilters]);

  const applyPreset = useCallback((preset) => {
    setFilters({
      scope: preset.scope || 'all',
      titleType: preset.titleType || 'all',
      tag: preset.tag || '',
      page: 1,
      sortBy: INITIAL_FILTERS.sortBy,
    });
    updateQuery(preset.query || '');
  }, [setFilters, updateQuery]);

  const resetAll = useCallback(() => {
    setFilters(INITIAL_FILTERS);
    updateQuery('');
  }, [setFilters, updateQuery]);

  return {
    query,
    setQuery,
    updateQuery,
    ...filters,
    setScope,
    setTitleType,
    setTag,
    toggleTag,
    setPage,
    setSortBy,
    applyPreset,
    resetAll,
  };
}
