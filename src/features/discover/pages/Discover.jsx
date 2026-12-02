import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';

import { useAuth } from '@/features/auth/contexts/AuthContext';
import { useHiddenTitles } from '@/features/profile/hooks/useHiddenTitles';
import { useProfilePreferences } from '@/features/profile/hooks/useProfilePreferences';
import { useWatchlist } from '@/features/watchlist/contexts/WatchlistContext';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAgeGate } from '@/shared/contexts/AgeGateContext';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { BRAND_NAME } from '@/shared/config/brand';
import { SortSelect } from '@/shared/components/ui/SortSelect';
import { TITLE_SORT_OPTIONS } from '@/shared/lib/titleSorting';
import {
  buildRecommendationState,
  filterHiddenTitles,
  filterSeenTitles,
  filterTitlesByRecommendationPreferences,
  prioritizeUnseenTitles,
} from '@/features/profile/lib/profileStore';

import { recordAutocompleteSelection } from '../lib/autocompleteFeedback';
import { buildTitleSearchCandidates } from '../lib/recommend';
import { getSearchIntent, sortBySearchRelevance } from '../lib/searchMatch';
import { useSearchAutocomplete } from '../hooks/useSearchAutocomplete';
import { useDiscoverFilters } from '../hooks/useDiscoverFilters';
import { useDiscoverResults } from '../hooks/useDiscoverResults';
import { useRecentSearches } from '../hooks/useRecentSearches';
import { useRecoverySuggestions } from '../hooks/useRecoverySuggestions';
import { useDiscoverAnalytics } from '../hooks/useDiscoverAnalytics';

import { TITLE_TYPE_TABS } from '../constants/discoverConfig';

import { DiscoverHero } from '../components/sections/DiscoverHero';
import { DiscoverSearchField } from '../components/sections/DiscoverSearchField';
import { DiscoverScopeTabs } from '../components/sections/DiscoverScopeTabs';
import { DiscoverFilterBar } from '../components/sections/DiscoverFilterBar';
import { DiscoverResults } from '../components/sections/DiscoverResults';
import { DiscoverRecoveryActions } from '../components/sections/DiscoverRecoveryActions';

import '../styles/Discover.css';

export function Discover() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const { showAdult } = useAgeGate();
  const locale = language === 'th' ? 'th-TH' : 'en-US';

  const {
    query,
    updateQuery,
    scope,
    titleType,
    tag,
    page,
    sortBy,
    setScope,
    setTitleType,
    toggleTag,
    setPage,
    setSortBy,
    applyPreset: applyFilterPreset,
    resetAll,
  } = useDiscoverFilters();

  const { recentSearches, remember: rememberRecentSearch } = useRecentSearches();
  const {
    titlesState,
    posts,
    profiles,
    tierlists,
    loading,
    error,
    retry,
  } = useDiscoverResults({
    query,
    scope,
    titleType,
    tag,
    sortBy,
    page,
    showAdult,
    userId: user?.id || null,
    t,
  });

  const [mobileFiltersOpen, setMobileFiltersOpen] = useHistoryEntryState('discover.mobileFiltersOpen', false);
  const [hasFocusedSearch, setHasFocusedSearch] = useHistoryEntryState('discover.hasFocusedSearch', false);
  const filtersPanelId = useId();
  const [searchAutocompleteOpen, setSearchAutocompleteOpen] = useState(false);
  const [highlightedSuggestionIndex, setHighlightedSuggestionIndex] = useState(-1);

  const searchInputRef = useRef(null);
  const searchFormRef = useRef(null);
  const browseSectionRef = useRef(null);
  const pendingPageScrollRef = useRef(false);

  useEffect(() => {
    if (!hasFocusedSearch) {
      searchInputRef.current?.focus({ preventScroll: true });
      setHasFocusedSearch(true);
    }
  }, [hasFocusedSearch, setHasFocusedSearch]);

  const { watchlist } = useWatchlist();
  const { hiddenFromDiscoveryIds } = useHiddenTitles();
  const { prefs } = useProfilePreferences();
  const hideSeen = Boolean(prefs.hideSeenByDefault);

  const recommendationState = useMemo(
    () => buildRecommendationState(watchlist, prefs, hiddenFromDiscoveryIds),
    [watchlist, prefs, hiddenFromDiscoveryIds]
  );

  const autocomplete = useSearchAutocomplete(query, {
    enabled: searchAutocompleteOpen,
    userId: user?.id || null,
    recentSearches,
    surface: 'discover',
    showAdult,
  });

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (searchFormRef.current && !searchFormRef.current.contains(event.target)) {
        setSearchAutocompleteOpen(false);
        setHighlightedSuggestionIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 2) return undefined;

    const timeoutId = window.setTimeout(() => {
      rememberRecentSearch(normalizedQuery);
    }, 1400);
    return () => window.clearTimeout(timeoutId);
  }, [query, rememberRecentSearch]);

  const filteredTitles = useMemo(() => (
    filterSeenTitles(
      filterTitlesByRecommendationPreferences(
        filterHiddenTitles(
          sortBy === 'popularity' ? prioritizeUnseenTitles(titlesState.items, recommendationState) : titlesState.items,
          recommendationState,
        ),
        recommendationState
      ),
      recommendationState,
      hideSeen
    )
  ), [titlesState.items, recommendationState, hideSeen, sortBy]);

  const searchIntent = useMemo(() => getSearchIntent(query), [query]);

  const rankedTitles = useMemo(() => {
    if (query.trim().length < 2 || sortBy !== 'popularity') return filteredTitles;
    return sortBySearchRelevance(
      filteredTitles,
      query,
      (title) => buildTitleSearchCandidates(title, searchIntent),
      (left, right) => Number(right.popularity || 0) - Number(left.popularity || 0),
    );
  }, [filteredTitles, query, searchIntent, sortBy]);

  const normalizedQuery = query.trim();
  const hasAnyQuery = normalizedQuery.length > 0;
  const hasCommittedQuery = normalizedQuery.length >= 2;
  const hasActiveTag = Boolean(tag);
  const hasAnyLoading = loading.titles || loading.posts || loading.people || loading.tierlists;
  const visibleTitleCount = rankedTitles.length;
  const titleScopeCount = titlesState.total;
  const hiddenOnCurrentPage = Math.max(0, titlesState.items.length - visibleTitleCount);
  const effectiveTitleTotal = Math.max(visibleTitleCount, (titleScopeCount || visibleTitleCount) - hiddenOnCurrentPage);
  const allScopeCount = effectiveTitleTotal + posts.length + profiles.length + tierlists.length;

  const noResultsEverywhere = !hasAnyLoading
    && visibleTitleCount === 0
    && posts.length === 0
    && profiles.length === 0
    && tierlists.length === 0
    && !error.titles
    && !error.posts
    && !error.people
    && !error.tierlists;

  const { suggestions: recoverySuggestions, isLoading: isRecoveryLoading } = useRecoverySuggestions({
    enabled: noResultsEverywhere,
    query: normalizedQuery,
    showAdult,
  });
  const visibleRecoverySuggestions = noResultsEverywhere && normalizedQuery.length >= 3 ? recoverySuggestions : [];
  const isVisibleRecoveryLoading = noResultsEverywhere && normalizedQuery.length >= 3 ? isRecoveryLoading : false;

  const crossLaneFallback = useMemo(() => {
    if (
      scope !== 'all'
      || hasAnyLoading
      || !hasCommittedQuery
      || visibleTitleCount > 0
      || error.titles
      || noResultsEverywhere
    ) return null;
    const lanes = [];
    if (posts.length > 0) lanes.push(t('discover.scopePosts'));
    if (profiles.length > 0) lanes.push(t('discover.scopePeople'));
    if (tierlists.length > 0) lanes.push(t('discover.scopeTierlists'));
    return lanes.length > 0 ? lanes.join(', ') : null;
  }, [error.titles, hasAnyLoading, hasCommittedQuery, noResultsEverywhere, posts.length, profiles.length, scope, t, tierlists.length, visibleTitleCount]);

  const currentHeading = useMemo(() => {
    if (scope === 'posts') return hasAnyQuery ? t('discover.postsResultsFor', { query }) : t('discover.scopePosts');
    if (scope === 'people') return hasAnyQuery ? t('discover.peopleResultsFor', { query }) : t('discover.scopePeople');
    if (scope === 'tierlists') return hasAnyQuery ? t('discover.tierlistsResultsFor', { query }) : t('discover.scopeTierlists');
    if (scope === 'titles') {
      if (hasAnyQuery) return t('discover.searchResultsFor', { query });
      if (hasActiveTag) return t('discover.tagResultsFor', { tag });
      const typeLabel = TITLE_TYPE_TABS.find((item) => item.id === titleType) || TITLE_TYPE_TABS[0];
      return t('discover.allOfType', { type: t(typeLabel.labelKey) });
    }
    return hasAnyQuery ? t('discover.resultsFor', { query }) : t('discover.allResultsTitle');
  }, [hasActiveTag, hasAnyQuery, query, scope, t, tag, titleType]);

  const currentSubtitle = useMemo(() => {
    if (scope === 'titles') {
      if (searchIntent.isShort) return t('discover.shortQueryHint');
      if (searchIntent.isBroad) return t('discover.broadQueryHint');
      return t('discover.titlesScopeSubtitle', { shown: visibleTitleCount, count: titlesState.total });
    }
    if (scope === 'posts') return hasAnyQuery ? t('discover.postsResultsHint') : t('discover.postsDefaultHint');
    if (scope === 'people') return hasAnyQuery ? t('discover.peopleResultsHint') : t('discover.peopleDefaultHint');
    if (scope === 'tierlists') return hasAnyQuery ? t('discover.tierlistsResultsHint') : t('discover.tierlistsDefaultHint');
    if (searchIntent.isShort) return t('discover.shortQueryHint');
    if (searchIntent.isBroad) return t('discover.broadQueryHint');
    return t('discover.allResultsSubtitle');
  }, [hasAnyQuery, scope, searchIntent.isBroad, searchIntent.isShort, t, titlesState.total, visibleTitleCount]);

  useEffect(() => {
    document.title = `${currentHeading} | ${BRAND_NAME}`;
    const descriptionTag = document.querySelector('meta[name="description"]');
    if (descriptionTag) {
      descriptionTag.setAttribute(
        'content',
        `${currentSubtitle} ${BRAND_NAME} helps you search titles, people, posts, and tier lists.`.trim(),
      );
    }
  }, [currentHeading, currentSubtitle]);

  const resultCounts = useMemo(() => ({
    titles: visibleTitleCount,
    posts: posts.length,
    people: profiles.length,
    tierlists: tierlists.length,
  }), [posts.length, profiles.length, tierlists.length, visibleTitleCount]);

  const analytics = useDiscoverAnalytics({
    userId: user?.id || null,
    query,
    scope,
    titleType,
    tag,
    counts: resultCounts,
    searchMode: searchIntent.mode,
    isLoading: hasAnyLoading,
    hasAnyQuery,
    hasActiveTag,
  });

  const scrollToBrowseSection = useCallback(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    browseSectionRef.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    if (pendingPageScrollRef.current) {
      pendingPageScrollRef.current = false;
      scrollToBrowseSection();
    }
  }, [page, scrollToBrowseSection]);

  const handleAutocompleteSelect = useCallback((item = null) => {
    const nextRecentTerm = item?.searchTerm || query.trim();
    if (nextRecentTerm) rememberRecentSearch(nextRecentTerm);
    if (item?.id) {
      recordAutocompleteSelection({ query, itemId: item.id });
      analytics.trackAutocompleteSelect(item);
    }
    setSearchAutocompleteOpen(false);
    setHighlightedSuggestionIndex(-1);
  }, [analytics, query, rememberRecentSearch]);

  const applyRecoverySuggestion = useCallback((nextQuery) => {
    const normalizedSuggestion = String(nextQuery || '').trim();
    if (!normalizedSuggestion) return;

    rememberRecentSearch(normalizedSuggestion);
    applyFilterPreset({ scope: 'all', query: normalizedSuggestion, tag: '', titleType: 'all' });
    setSearchAutocompleteOpen(false);
    setHighlightedSuggestionIndex(-1);
    window.requestAnimationFrame(scrollToBrowseSection);
    analytics.trackRecoveryApply(normalizedSuggestion);
  }, [analytics, applyFilterPreset, rememberRecentSearch, scrollToBrowseSection]);

  const handleSearchSubmit = useCallback((event) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed) rememberRecentSearch(trimmed);
    setSearchAutocompleteOpen(false);
    setHighlightedSuggestionIndex(-1);
    window.requestAnimationFrame(scrollToBrowseSection);
  }, [query, rememberRecentSearch, scrollToBrowseSection]);

  const handleBrowsePageChange = useCallback((nextPage) => {
    const clampedPage = Math.min(Math.max(1, nextPage), Math.max(1, titlesState.totalPages || 1));
    pendingPageScrollRef.current = setPage(clampedPage);
  }, [setPage, titlesState.totalPages]);

  const clearActiveFilters = useCallback(() => {
    resetAll();
    setSearchAutocompleteOpen(false);
    setHighlightedSuggestionIndex(-1);
    window.requestAnimationFrame(() => { searchInputRef.current?.focus(); });
  }, [resetAll]);

  const safeHighlightedIndex = highlightedSuggestionIndex < autocomplete.flatItems.length
    ? highlightedSuggestionIndex
    : -1;

  const handleSearchInputKeyDown = useCallback((event) => {
    const flatItems = autocomplete.flatItems;
    if (searchAutocompleteOpen && flatItems.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedSuggestionIndex((current) => (current + 1) % flatItems.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedSuggestionIndex((current) => (current <= 0 ? flatItems.length - 1 : current - 1));
        return;
      }
      if (event.key === 'Enter' && safeHighlightedIndex >= 0) {
        event.preventDefault();
        const selectedItem = flatItems[safeHighlightedIndex];
        if (selectedItem?.href) {
          navigate(selectedItem.href);
          handleAutocompleteSelect(selectedItem);
        }
        return;
      }
    }

    if (event.key === 'Escape') {
      setSearchAutocompleteOpen(false);
      setHighlightedSuggestionIndex(-1);
    }
  }, [autocomplete.flatItems, handleAutocompleteSelect, navigate, safeHighlightedIndex, searchAutocompleteOpen]);

  const emptyStateAction = (
    <DiscoverRecoveryActions
      suggestions={visibleRecoverySuggestions}
      isLoading={isVisibleRecoveryLoading}
      showClear={hasAnyQuery || hasActiveTag}
      onApplySuggestion={applyRecoverySuggestion}
      onClear={clearActiveFilters}
    />
  );

  const scopeCounts = {
    all: allScopeCount,
    titles: titleScopeCount,
    posts: posts.length,
    people: profiles.length,
    tierlists: tierlists.length,
  };

  const totalResults = scope === 'titles'
    ? titleScopeCount
    : scope === 'posts'
      ? posts.length
      : scope === 'people'
        ? profiles.length
        : scope === 'tierlists'
          ? tierlists.length
          : allScopeCount;
  const scopeLoading = scope === 'all' ? hasAnyLoading : loading[scope];
  const scopeHasError = scope === 'all' ? Object.values(error).some(Boolean) : Boolean(error[scope]);
  const resultsStatus = scopeLoading
    ? t('discover.loadingResults')
    : scopeHasError ? '' : t('discover.resultCount', { count: totalResults });
  const showTitleControls = scope === 'all' || scope === 'titles';
  const activeFilterCount = Number(titleType !== 'all') + Number(hasActiveTag);

  return (
    <div className="dv2-root animate-fade-in">
      <div className="dv2-container">
        <DiscoverHero>
          <div className="dv2-search-shell">
            <DiscoverSearchField
              ref={searchInputRef}
              formRef={searchFormRef}
              query={query}
              onQueryChange={(next) => {
                updateQuery(next);
                setSearchAutocompleteOpen(true);
                setHighlightedSuggestionIndex(-1);
              }}
              onClear={() => {
                updateQuery('');
                setHighlightedSuggestionIndex(-1);
              }}
              onFocus={() => setSearchAutocompleteOpen(true)}
              onKeyDown={handleSearchInputKeyDown}
              onSubmit={handleSearchSubmit}
              autocomplete={autocomplete}
              isOpen={searchAutocompleteOpen}
              highlightedIndex={safeHighlightedIndex}
              onAutocompleteSelect={handleAutocompleteSelect}
              onSearchAll={() => {
                if (query.trim()) rememberRecentSearch(query.trim());
                setSearchAutocompleteOpen(false);
                setHighlightedSuggestionIndex(-1);
                window.requestAnimationFrame(scrollToBrowseSection);
              }}
            />

            <DiscoverScopeTabs
              active={scope}
              counts={scopeCounts}
              showCounts={false}
              onChange={setScope}
            />
          </div>
        </DiscoverHero>

        <section ref={browseSectionRef} className="dv2-layout">
          {showTitleControls ? (
            <aside className="dv2-sidebar" data-filters-open={mobileFiltersOpen}>
              <button
                className="dv2-mobile-filters-toggle"
                type="button"
                aria-expanded={mobileFiltersOpen}
                aria-controls={filtersPanelId}
                onClick={() => setMobileFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal size={17} aria-hidden="true" />
                {t('discover.filtersButton')}
                {activeFilterCount > 0 && <span className="dv2-mobile-filter-count">{activeFilterCount}</span>}
                <ChevronDown size={17} aria-hidden="true" />
              </button>
              <div className="dv2-sidebar-panel" id={filtersPanelId}>
                <DiscoverFilterBar
                  activeTitleType={titleType}
                  onTitleTypeChange={setTitleType}
                  activeTag={tag}
                  onToggleTag={toggleTag}
                />
              </div>
            </aside>
          ) : null}

          <div className="dv2-results">
            <div className="dv2-results-toolbar">
              <div className={resultsStatus ? 'dv2-results-count' : undefined} role="status">{resultsStatus}</div>
              {showTitleControls && (
                <SortSelect
                  value={sortBy}
                  onChange={setSortBy}
                  label={t('watchlist.sort')}
                  className="dv2-sort"
                  selectAriaLabel={t('discover.sortResultsAria')}
                >
                  {TITLE_SORT_OPTIONS.filter(({ id }) => id !== 'match').map(({ id, labelKey }) => (
                    <option value={id} key={id}>{t(labelKey)}</option>
                  ))}
                </SortSelect>
              )}
            </div>

            <DiscoverResults
              scope={scope}
              query={query}
              locale={locale}
              titles={rankedTitles}
              titleTotal={titleScopeCount}
              posts={posts}
              profiles={profiles}
              tierlists={tierlists}
              loading={loading}
              error={error}
              noResultsEverywhere={noResultsEverywhere}
              crossLaneFallback={crossLaneFallback}
              emptyAction={emptyStateAction}
              onRetry={retry}
              onResultClick={analytics.trackResultClick}
              onScopeChange={setScope}
              pagination={scope === 'titles' ? {
                page,
                totalPages: titlesState.totalPages,
                onChange: handleBrowsePageChange,
              } : null}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

export default Discover;
