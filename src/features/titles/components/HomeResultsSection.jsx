import React from 'react';
import { Check, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { TitleCard } from '@/shared/components/ui/Card';
import { SkeletonGrid } from '@/shared/components/ui/SkeletonGrid';
import { EmptyState } from '@/shared/components/ui/EmptyState';
import { ErrorState } from '@/shared/components/ui/ErrorState';
import { SortSelect } from '@/shared/components/ui/SortSelect';
import { TITLE_SORT_OPTIONS } from '@/shared/lib/titleSorting';
import { TIME_OPTIONS, getLocalizedLabel, getLocalizedMoodName } from '@/shared/data/moods';

export function HomeResultsSection({
  status,
  appliedFilters,
  visibleMoods,
  language,
  sectionRef,
  t,
  hideSeen,
  displayResults,
  shownResultsCount,
  resultSortBy,
  onResultSortChange,
  onRefresh,
  pagedResults,
  resultsTotalPages,
  resultsPage,
  onResultsPageChange,
  onEditFilters,
  onShowSeen,
}) {
  if (status === 'idle') return null;

  const releaseStatus = TIME_OPTIONS.find((option) => option.id === appliedFilters?.timeOption);
  const filters = [
    appliedFilters?.type && appliedFilters.type !== 'all' && t(`home.filterTypeOptions.${appliedFilters.type}`),
    ...visibleMoods.filter((mood) => appliedFilters?.moods.includes(mood.id)).map((mood) => getLocalizedMoodName(mood, language)),
    releaseStatus && getLocalizedLabel(releaseStatus, language),
  ].filter(Boolean);
  const isLoading = status === 'loading';
  const hasResults = status === 'success' && displayResults.length > 0;
  let message = '';
  if (isLoading) message = t('home.findingMatches');
  if (status === 'success') {
    message = hasResults
      ? t('home.showingTitlesCount', { shown: shownResultsCount, count: displayResults.length })
      : t('home.noMatchingTitles');
  }

  return (
    <section id="results-section" ref={sectionRef} className="section results-section" aria-labelledby="home-results-title" tabIndex={-1}>
      <div className="container">
        <div className="results-header">
          <div className="results-header-copy">
            <div className="results-heading-row">
              <h2 id="home-results-title" className="section-heading">{t('home.recommendationsForYou')}</h2>
              {message && <p className="results-visible-count" role="status">{message}</p>}
            </div>
            {filters.length > 0 && (
              <div className="results-applied-filters">
                <span className="results-applied-label">{t('home.appliedFilters')}</span>
                {filters.map((label) => (
                  <span key={label} className="results-applied-filter"><Check size={12} aria-hidden="true" />{label}</span>
                ))}
              </div>
            )}
          </div>
          {hasResults && (
            <div className="results-toolbar-actions" role="group" aria-label={t('home.resultsToolbarAria')}>
              <SortSelect
                value={resultSortBy}
                onChange={onResultSortChange}
                label={t('watchlist.sort')}
                className="results-sorter"
              >
                {TITLE_SORT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{t(option.labelKey)}</option>
                ))}
              </SortSelect>
              <Button variant="ghost" size="sm" onClick={onEditFilters} icon={<SlidersHorizontal size={14} />}>
                {t('home.editFilters')}
              </Button>
              <Button variant="ghost" size="sm" onClick={onRefresh} icon={<RefreshCw size={14} />}>
                {t('common.refresh')}
              </Button>
            </div>
          )}
        </div>

        {isLoading ? (
          <SkeletonGrid />
        ) : status === 'error' ? (
          <ErrorState message={t('home.recommendError')} onRetry={onRefresh} />
        ) : hasResults ? (
          <>
            <div className="results-grid stagger-children">
              {pagedResults.map((title) => (
                <TitleCard key={title.id} title={title} />
              ))}
            </div>
            {resultsTotalPages > 1 && (
              <div className="results-pagination">
                <button
                  type="button"
                  className="results-page-btn"
                  onClick={() => onResultsPageChange(Math.max(1, resultsPage - 1))}
                  disabled={resultsPage <= 1}
                >
                  {t('common.previous')}
                </button>
                <span className="results-page-indicator">
                  {t('common.page')} {resultsPage} / {resultsTotalPages}
                </span>
                <button
                  type="button"
                  className="results-page-btn"
                  onClick={() => onResultsPageChange(Math.min(resultsTotalPages, resultsPage + 1))}
                  disabled={resultsPage >= resultsTotalPages}
                >
                  {t('common.next')}
                </button>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            message={t(hideSeen ? 'home.emptyWithHiddenTitles' : 'home.emptyRecommendations')}
            action={(
              <div className="results-recovery-actions">
                <Button variant="outline" onClick={onEditFilters}>{t('home.editFilters')}</Button>
                {hideSeen && <Button variant="ghost" onClick={onShowSeen}>{t('home.showSeenTitles')}</Button>}
              </div>
            )}
          />
        )}
      </div>
    </section>
  );
}
