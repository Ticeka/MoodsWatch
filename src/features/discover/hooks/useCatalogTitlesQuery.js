import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getTitlesByIds } from '@/features/discover/lib/recommend';

export function normalizeCatalogTitleIds(titleIds = []) {
  return [...new Set((titleIds || []).map((value) => Number(value)).filter(Boolean))].sort((left, right) => left - right);
}

export function useCatalogTitlesQuery(titleIds, options = {}) {
  const {
    enabled = true,
    showAdult,
    staleTime = 10 * 60_000,
    gcTime = 30 * 60_000,
    queryKeyPrefix = 'catalog-titles',
  } = options;

  const normalizedIds = useMemo(() => normalizeCatalogTitleIds(titleIds), [titleIds]);
  const idsKey = useMemo(() => normalizedIds.join(','), [normalizedIds]);

  const query = useQuery({
    queryKey: [queryKeyPrefix, idsKey, showAdult ?? 'all'],
    queryFn: () => getTitlesByIds(normalizedIds, showAdult == null ? {} : { showAdult }),
    enabled: enabled && normalizedIds.length > 0,
    staleTime,
    gcTime,
    placeholderData: (previousData) => previousData,
  });

  return {
    ...query,
    titles: query.data || [],
    requestedIds: normalizedIds,
    idsKey,
  };
}

export default useCatalogTitlesQuery;
