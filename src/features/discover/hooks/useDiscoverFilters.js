import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { readUrlPage, useUrlParams, writeUrlPage } from '@/shared/hooks/useUrlPage';
import { TITLE_SORT_OPTIONS } from '@/shared/lib/titleSorting';
import { SEARCH_SCOPE_TABS, TITLE_TYPE_TABS } from '../constants/discoverConfig';

function readOption(params, name, options, fallback) {
  const value = params.get(name);
  return options.some((option) => option.id === value) ? value : fallback;
}

function writeFilter(params, name, value, defaultValue = '') {
  if (value && value !== defaultValue) params.set(name, value);
  else params.delete(name);
}

export function useDiscoverFilters() {
  const [params, updateParams] = useUrlParams();
  const { key } = useLocation();
  const urlQuery = params.get('q') || '';
  const [draftQuery, setDraftQuery] = useState(null);
  if (draftQuery && draftQuery.key !== key) setDraftQuery(null);
  const query = draftQuery?.value ?? urlQuery;
  const scope = readOption(params, 'scope', SEARCH_SCOPE_TABS, 'all');
  const titleType = readOption(params, 'type', TITLE_TYPE_TABS, 'all');
  const tag = params.get('tag') || '';
  const sortBy = readOption(params, 'sort', TITLE_SORT_OPTIONS, 'popularity');
  const page = scope === 'titles' ? readUrlPage(params) : 1;

  const updateQuery = useCallback((value) => {
    setDraftQuery(value === urlQuery ? null : { value, key });
    updateParams((next) => {
      writeFilter(next, 'q', value);
      writeUrlPage(next, 1);
    }, { replace: true });
  }, [key, updateParams, urlQuery]);

  const updateFilter = useCallback((name, value, defaultValue) => {
    updateParams((next) => {
      if ((next.get(name) ?? defaultValue) === value) return;
      writeFilter(next, name, value, defaultValue);
      writeUrlPage(next, 1);
    });
  }, [updateParams]);

  const setPage = useCallback((value, options) => (
    updateParams((next) => writeUrlPage(next, value), options)
  ), [updateParams]);

  const applyPreset = useCallback((preset) => {
    setDraftQuery(null);
    updateParams((next) => {
      writeFilter(next, 'q', preset.query);
      writeFilter(next, 'scope', preset.scope, 'all');
      writeFilter(next, 'type', preset.titleType, 'all');
      writeFilter(next, 'tag', preset.tag);
      next.delete('sort');
      writeUrlPage(next, 1);
    });
  }, [updateParams]);

  const resetAll = useCallback(() => applyPreset({}), [applyPreset]);

  return {
    query,
    updateQuery,
    scope,
    titleType,
    tag,
    sortBy,
    page,
    setScope: (value) => updateFilter('scope', value, 'all'),
    setTitleType: (value) => updateFilter('type', value, 'all'),
    toggleTag: (value) => updateFilter('tag', tag === value ? '' : value, ''),
    setSortBy: (value) => updateFilter('sort', value, 'popularity'),
    setPage,
    applyPreset,
    resetAll,
  };
}
