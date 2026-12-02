import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { getMoodOptionsForAgeGate } from '@/shared/data/moods';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { sortTitlesCollection } from '@/shared/lib/titleSorting';
import { filterTitlesForAgeGate } from '@/shared/lib/ageGate';
import { fetchPublishedHomepageBlocks } from '@/features/titles/api/homepageApi';
import {
  clearTitlesCache,
  getAllTitles,
  getTrendingTitles,
  isCatalogCacheWarm,
  recommend,
} from '@/features/discover/lib/recommend';
import {
  buildRecommendationState,
  filterHiddenTitles,
  filterSeenTitles,
  filterTitlesByRecommendationPreferences,
  normalizeProfilePreferences,
  prioritizeUnseenTitles,
  RECOMMENDATION_SUBTYPE_OPTIONS,
  RECOMMENDATION_TYPE_OPTIONS,
} from '@/features/profile/lib/profileStore';

const RESULTS_PAGE_SIZE = 12;
const RECOMMEND_LIMIT = 400;
const INITIAL_RECOMMENDATION = { status: 'idle', results: [] };

export function useHomeDiscovery({
  watchlist,
  favoriteTitleIds,
  hiddenFromRecommendationIds,
  hiddenFromDiscoveryIds,
  prefs,
  showAdult,
}) {
  const { user } = useAuth();
  const { key: entryKey } = useLocation();
  const recommendationScope = `${user?.id || 'guest'}:${showAdult}`;
  const requestScope = `${entryKey}:${recommendationScope}`;
  const hideSeenByDefault = !showAdult && prefs.hideSeenByDefault;
  const [moods, setMoods] = useHistoryEntryState('home.moods', []);
  const [timeOption, setTimeOption] = useHistoryEntryState('home.timeOption', null);
  const [type, setType] = useHistoryEntryState('home.type', 'all');
  const [recommendation, setRecommendation] = useHistoryEntryState(
    `home.recommendation:${recommendationScope}`, INITIAL_RECOMMENDATION
  );
  const [randomPick, setRandomPick] = useState(null);
  const [isRandomModalOpen, setIsRandomModalOpen] = useState(false);
  const [isRandomLoading, setIsRandomLoading] = useState(false);
  const [trending, setTrending] = useState([]);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [hideSeenSelection, setHideSeenSelection] = useHistoryEntryState('home.hideSeen', null);
  const [resultsPage, setResultsPage] = useHistoryEntryState(`home.resultsPage:${recommendationScope}`, 1);
  const [editorialBlocks, setEditorialBlocks] = useState([]);
  const [refreshToken, setRefreshToken] = useState(0);
  const [resultSortBy, setResultSortBy] = useHistoryEntryState('home.resultSortBy', 'match');
  const [trendingSortBy, setTrendingSortBy] = useHistoryEntryState('home.trendingSortBy', 'popularity');
  const resultsSectionRef = useRef(null);
  const recommendRequestRef = useRef(null);
  const pendingScrollRef = useRef(false);
  const catalogWarmedRef = useRef(false);
  const { status: recommendationStatus, results, appliedFilters } = recommendation;
  const isLoading = recommendationStatus === 'loading';
  const hideSeen = hideSeenSelection?.scope === recommendationScope && hideSeenSelection.defaultValue === hideSeenByDefault
    ? hideSeenSelection.value
    : hideSeenByDefault;
  const setHideSeen = useCallback((value) => {
    setHideSeenSelection({ value, defaultValue: hideSeenByDefault, scope: recommendationScope });
  }, [hideSeenByDefault, recommendationScope, setHideSeenSelection]);

  const effectivePrefs = useMemo(
    () => normalizeProfilePreferences(showAdult
      ? {
          ...prefs,
          hideAdultContent: false,
          recommendationTypes: [...RECOMMENDATION_TYPE_OPTIONS],
          recommendationSubtypes: [...RECOMMENDATION_SUBTYPE_OPTIONS],
          recommendationLength: 'any',
          minRecommendationScore: 0,
          recommendationProgressStates: ['untracked', 'planned', 'reading', 'on-hold', 'completed', 'dropped'],
          excludeCompletedFromRecs: false,
          excludeDroppedFromRecs: false,
          forceUnseenOnly: false,
        }
      : prefs),
    [prefs, showAdult]
  );
  const recommendationState = useMemo(
    () => buildRecommendationState(watchlist, effectivePrefs, hiddenFromRecommendationIds),
    [watchlist, effectivePrefs, hiddenFromRecommendationIds]
  );
  const discoveryState = useMemo(
    () => buildRecommendationState(watchlist, effectivePrefs, hiddenFromDiscoveryIds),
    [watchlist, effectivePrefs, hiddenFromDiscoveryIds]
  );
  const visibleMoods = useMemo(
    () => getMoodOptionsForAgeGate(showAdult),
    [showAdult]
  );
  const visibleMoodIds = useMemo(
    () => new Set(visibleMoods.map((mood) => mood.id)),
    [visibleMoods]
  );
  const selectedVisibleMoods = useMemo(
    () => moods.filter((moodId) => visibleMoodIds.has(moodId)),
    [moods, visibleMoodIds]
  );
  const profileMoodFallbacks = useMemo(
    () => prefs.favoriteMoods.filter((moodId) => visibleMoodIds.has(moodId)),
    [prefs.favoriteMoods, visibleMoodIds]
  );
  const shouldShowTypeSelector = !showAdult;
  const effectiveMoodFilters = useMemo(
    () => (selectedVisibleMoods.length > 0 ? selectedVisibleMoods : (showAdult ? [] : profileMoodFallbacks)),
    [profileMoodFallbacks, selectedVisibleMoods, showAdult]
  );
  const hasFinderActiveFilters = selectedVisibleMoods.length > 0
    || !!timeOption
    || hideSeen !== hideSeenByDefault
    || (shouldShowTypeSelector && type !== 'all');

  const ensureCatalogWarm = useCallback(() => {
    if (!catalogWarmedRef.current && !isCatalogCacheWarm()) {
      catalogWarmedRef.current = true;
      getAllTitles().catch(() => {});
    }
  }, []);

  const applyRecommendationFilters = useCallback(
    (list) => filterTitlesByRecommendationPreferences(filterHiddenTitles(list, discoveryState), discoveryState),
    [discoveryState]
  );
  const filterSeen = useCallback(
    (list) => filterSeenTitles(applyRecommendationFilters(list), recommendationState, hideSeen),
    [applyRecommendationFilters, recommendationState, hideSeen]
  );
  const orderTitles = useCallback(
    (list) => prioritizeUnseenTitles(list, recommendationState),
    [recommendationState]
  );

  const runRecommendation = useCallback(async (filters, { scrollToResults = true } = {}) => {
    const request = { scope: requestScope };
    recommendRequestRef.current = request;
    const requestFilters = {
      type: showAdult ? 'all' : filters.type,
      moods: filters.moods.filter((moodId) => visibleMoodIds.has(moodId)),
      timeOption: filters.timeOption,
      showAdult,
    };
    pendingScrollRef.current = scrollToResults;
    setRecommendation({ status: 'loading', results: [], appliedFilters: requestFilters });
    try {
      const recs = await recommend({
        type: requestFilters.type,
        moods: requestFilters.moods,
        timeOption: requestFilters.timeOption ? { id: requestFilters.timeOption } : null,
        likedTitleIds: favoriteTitleIds,
        watchlist,
        preferences: effectivePrefs,
        hiddenTitleIds: hiddenFromRecommendationIds,
        showAdult,
      });
      if (request !== recommendRequestRef.current) return;
      startTransition(() => {
        setRecommendation({ status: 'success', results: recs, appliedFilters: requestFilters });
        setResultsPage(1);
      });
    } catch (err) {
      if (request !== recommendRequestRef.current) return;
      console.error('Failed to fetch recommendations', err);
      setRecommendation({ status: 'error', results: [], appliedFilters: requestFilters });
    }
  }, [
    effectivePrefs,
    favoriteTitleIds,
    hiddenFromRecommendationIds,
    requestScope,
    setRecommendation,
    setResultsPage,
    showAdult,
    visibleMoodIds,
    watchlist,
  ]);

  const handleRecommend = useCallback((options) => (
    runRecommendation({ type, moods: effectiveMoodFilters, timeOption }, options)
  ), [effectiveMoodFilters, runRecommendation, timeOption, type]);

  const handleQuickMood = useCallback((moodId) => {
    if (!visibleMoodIds.has(moodId)) return;
    setMoods([moodId]);
    return runRecommendation({ type, moods: [moodId], timeOption });
  }, [runRecommendation, setMoods, timeOption, type, visibleMoodIds]);

  const handleRefresh = useCallback(() => {
    if (appliedFilters) return runRecommendation(appliedFilters);
  }, [appliedFilters, runRecommendation]);

  const handleRandomPick = useCallback(async () => {
    setIsRandomLoading(true);
    setIsRandomModalOpen(true);
    try {
      const recs = await recommend({
        type: 'all',
        moods: effectiveMoodFilters,
        likedTitleIds: favoriteTitleIds,
        limit: 80,
        watchlist,
        preferences: effectivePrefs,
        hiddenTitleIds: hiddenFromRecommendationIds,
        showAdult,
      });
      const visibleRecs = filterSeen(recs);
      const pool = visibleRecs.length > 0 ? visibleRecs : recs;
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      startTransition(() => {
        setRandomPick(shuffled[0] || null);
      });
    } catch (err) {
      console.error(err);
    } finally {
      setIsRandomLoading(false);
    }
  }, [
    effectiveMoodFilters,
    effectivePrefs,
    favoriteTitleIds,
    filterSeen,
    hiddenFromRecommendationIds,
    showAdult,
    watchlist,
  ]);

  // Cap the visible matches so hidden titles do not use up recommendation slots.
  const visibleResults = useMemo(
    () => filterTitlesForAgeGate(filterSeen(results), showAdult).slice(0, RECOMMEND_LIMIT),
    [results, filterSeen, showAdult]
  );
  const displayResults = useMemo(
    () => sortTitlesCollection(orderTitles(visibleResults), resultSortBy),
    [visibleResults, orderTitles, resultSortBy]
  );
  const displayTrending = useMemo(
    () => sortTitlesCollection(filterSeen(orderTitles(trending)), trendingSortBy),
    [trending, trendingSortBy, filterSeen, orderTitles]
  );
  const resultsTotalPages = useMemo(
    () => Math.max(1, Math.ceil(displayResults.length / RESULTS_PAGE_SIZE)),
    [displayResults.length]
  );
  const pagedResults = useMemo(
    () => displayResults.slice((resultsPage - 1) * RESULTS_PAGE_SIZE, resultsPage * RESULTS_PAGE_SIZE),
    [displayResults, resultsPage]
  );
  const shownResultsCount = pagedResults.length;
  const heroBlock = useMemo(
    () => editorialBlocks.find((block) => block.blockType === 'hero') || null,
    [editorialBlocks]
  );
  const collectionBlocks = useMemo(
    () => editorialBlocks.filter((block) => block.blockType === 'collection' && block.collection?.items?.length),
    [editorialBlocks]
  );
  const hasContinueBlock = useMemo(
    () => editorialBlocks.some((block) => block.blockType === 'continue'),
    [editorialBlocks]
  );
  const hasTrendingBlock = useMemo(
    () => editorialBlocks.some((block) => block.blockType === 'trending'),
    [editorialBlocks]
  );

  useEffect(() => {
    setMoods((current) => {
      const next = current.filter((moodId) => visibleMoodIds.has(moodId));
      return next.length === current.length ? current : next;
    });
  }, [setMoods, visibleMoodIds]);

  useEffect(() => {
    if (showAdult && type !== 'all') {
      setType('all');
    }
  }, [setType, showAdult, type]);

  useEffect(() => {
    let cancelled = false;

    async function fetchInitial() {
      try {
        const [nextTrending, homepageBlocks] = await Promise.all([
          getTrendingTitles(8, { showAdult }),
          fetchPublishedHomepageBlocks(),
        ]);
        if (cancelled) return;
        startTransition(() => {
          setTrending(nextTrending);
          setEditorialBlocks(homepageBlocks);
        });
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load trending titles', err);
        startTransition(() => {
          setEditorialBlocks([]);
        });
      } finally {
        if (!cancelled) setIsInitialLoad(false);
      }
    }

    fetchInitial();
    return () => { cancelled = true; };
  }, [refreshToken, showAdult]);

  useEffect(() => {
    if (!isRandomModalOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isRandomModalOpen]);

  useEffect(() => {
    const handleRebuild = () => {
      clearTitlesCache();
      setRefreshToken((current) => current + 1);
    };

    window.addEventListener('moodtoon:recommendations-rebuild', handleRebuild);
    return () => window.removeEventListener('moodtoon:recommendations-rebuild', handleRebuild);
  }, []);

  useEffect(() => {
    if (recommendRequestRef.current?.scope === requestScope) return;
    recommendRequestRef.current = null;
    if (recommendationStatus === 'loading') {
      runRecommendation(appliedFilters, { scrollToResults: false });
    } else if (showAdult && recommendationStatus === 'idle') {
      handleRecommend({ scrollToResults: false });
    }
  }, [appliedFilters, handleRecommend, recommendationStatus, requestScope, runRecommendation, showAdult]);

  useEffect(() => {
    setResultsPage((currentPage) => Math.min(currentPage, Math.max(1, Math.ceil(displayResults.length / RESULTS_PAGE_SIZE))));
  }, [displayResults.length, setResultsPage]);

  useEffect(() => {
    document.documentElement.classList.add('home-scroll-snap');
    document.body.classList.add('home-scroll-snap');

    return () => {
      document.documentElement.classList.remove('home-scroll-snap');
      document.body.classList.remove('home-scroll-snap');
    };
  }, []);

  const scrollToResultsSection = useCallback(() => {
    const section = resultsSectionRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
    section?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (pendingScrollRef.current) {
      pendingScrollRef.current = false;
      scrollToResultsSection();
    }
  }, [recommendation, scrollToResultsSection]);

  const handleResultsPageChange = useCallback((nextPage) => {
    setResultsPage(nextPage);
    window.requestAnimationFrame(scrollToResultsSection);
  }, [scrollToResultsSection, setResultsPage]);

  const handleTypeChange = useCallback((nextType) => {
    ensureCatalogWarm();
    setType(nextType);
  }, [ensureCatalogWarm, setType]);

  const handleMoodsChange = useCallback((nextMoods) => {
    ensureCatalogWarm();
    setMoods(nextMoods);
  }, [ensureCatalogWarm, setMoods]);

  const handleTimeOptionChange = useCallback((nextTimeOption) => {
    ensureCatalogWarm();
    setTimeOption(nextTimeOption);
  }, [ensureCatalogWarm, setTimeOption]);

  const handleClearAllFilters = useCallback(() => {
    setMoods([]);
    setTimeOption(null);
    setType('all');
    setHideSeen(hideSeenByDefault);
  }, [hideSeenByDefault, setHideSeen, setMoods, setTimeOption, setType]);

  const closeRandomModal = useCallback(() => {
    setIsRandomModalOpen(false);
  }, []);

  return {
    moods,
    timeOption,
    type,
    recommendationStatus,
    appliedFilters: appliedFilters?.showAdult === showAdult ? appliedFilters : null,
    randomPick,
    isRandomModalOpen,
    isRandomLoading,
    trending,
    isLoading,
    isInitialLoad,
    hideSeen,
    resultsPage,
    editorialBlocks,
    resultSortBy,
    trendingSortBy,
    resultsSectionRef,
    visibleMoods,
    shouldShowTypeSelector,
    hasFinderActiveFilters,
    displayResults,
    displayTrending,
    resultsTotalPages,
    pagedResults,
    shownResultsCount,
    heroBlock,
    collectionBlocks,
    hasContinueBlock,
    hasTrendingBlock,
    hasEditorialBlocks: editorialBlocks.length > 0,
    setHideSeen,
    setResultSortBy,
    setTrendingSortBy,
    handleRecommend,
    handleQuickMood,
    handleRefresh,
    handleRandomPick,
    handleResultsPageChange,
    handleTypeChange,
    handleMoodsChange,
    handleTimeOptionChange,
    handleClearAllFilters,
    closeRandomModal,
  };
}
