import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMoodOptionsForAgeGate } from '@/shared/data/moods';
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

const RESULTS_PAGE_SIZE = 16;
const RECOMMEND_LIMIT = RESULTS_PAGE_SIZE * 25; // 400 — enough pages, limits filter chain cost

export function useHomeDiscovery({
  watchlist,
  favoriteTitleIds,
  hiddenFromRecommendationIds,
  hiddenFromDiscoveryIds,
  prefs,
  showAdult,
}) {
  const hideSeenByDefault = !showAdult && prefs.hideSeenByDefault;
  const [moods, setMoods] = useState([]);
  const [timeOption, setTimeOption] = useState(null);
  const [type, setType] = useState('all');
  const [recommendation, setRecommendation] = useState({ status: 'idle', results: [] });
  const [randomPick, setRandomPick] = useState(null);
  const [isRandomModalOpen, setIsRandomModalOpen] = useState(false);
  const [isRandomLoading, setIsRandomLoading] = useState(false);
  const [trending, setTrending] = useState([]);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [hideSeen, setHideSeen] = useState(hideSeenByDefault);
  const [resultsPage, setResultsPage] = useState(1);
  const [editorialBlocks, setEditorialBlocks] = useState([]);
  const [refreshToken, setRefreshToken] = useState(0);
  const [resultSortBy, setResultSortBy] = useState('match');
  const [trendingSortBy, setTrendingSortBy] = useState('popularity');
  const resultsSectionRef = useRef(null);
  const recommendRequestRef = useRef(0);
  const adultAutoLoadRef = useRef(false);
  const pendingScrollRef = useRef(false);
  const catalogWarmedRef = useRef(false);
  const { status: recommendationStatus, results, appliedFilters } = recommendation;
  const isLoading = recommendationStatus === 'loading';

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
    const requestId = ++recommendRequestRef.current;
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
        limit: RECOMMEND_LIMIT,
        watchlist,
        preferences: effectivePrefs,
        hiddenTitleIds: hiddenFromRecommendationIds,
        showAdult,
      });
      if (requestId !== recommendRequestRef.current) return;
      startTransition(() => {
        setRecommendation({ status: 'success', results: recs, appliedFilters: requestFilters });
        setResultsPage(1);
      });
    } catch (err) {
      if (requestId !== recommendRequestRef.current) return;
      console.error('Failed to fetch recommendations', err);
      setRecommendation({ status: 'error', results: [], appliedFilters: requestFilters });
    }
  }, [
    effectivePrefs,
    favoriteTitleIds,
    hiddenFromRecommendationIds,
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
  }, [runRecommendation, timeOption, type, visibleMoodIds]);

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

  const displayResults = useMemo(
    () => sortTitlesCollection(filterTitlesForAgeGate(filterSeen(orderTitles(results)), showAdult), resultSortBy),
    [results, resultSortBy, filterSeen, orderTitles, showAdult]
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
    setHideSeen(hideSeenByDefault);
  }, [hideSeenByDefault, showAdult]);

  useEffect(() => {
    setMoods((current) => {
      const next = current.filter((moodId) => visibleMoodIds.has(moodId));
      return next.length === current.length ? current : next;
    });
  }, [visibleMoodIds]);

  useEffect(() => {
    if (showAdult && type !== 'all') {
      setType('all');
    }
  }, [showAdult, type]);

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
    if (!showAdult) {
      adultAutoLoadRef.current = false;
      return;
    }

    if (adultAutoLoadRef.current) {
      return;
    }

    adultAutoLoadRef.current = true;
    handleRecommend({ scrollToResults: false });
  }, [handleRecommend, showAdult]);

  useEffect(() => {
    setResultsPage((currentPage) => Math.min(currentPage, Math.max(1, Math.ceil(displayResults.length / RESULTS_PAGE_SIZE))));
  }, [displayResults.length]);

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
  }, [scrollToResultsSection]);

  const handleTypeChange = useCallback((nextType) => {
    ensureCatalogWarm();
    setType(nextType);
  }, [ensureCatalogWarm]);

  const handleMoodsChange = useCallback((nextMoods) => {
    ensureCatalogWarm();
    setMoods(nextMoods);
  }, [ensureCatalogWarm]);

  const handleTimeOptionChange = useCallback((nextTimeOption) => {
    ensureCatalogWarm();
    setTimeOption(nextTimeOption);
  }, [ensureCatalogWarm]);

  const handleClearAllFilters = useCallback(() => {
    setMoods([]);
    setTimeOption(null);
    setType('all');
    setHideSeen(hideSeenByDefault);
  }, [hideSeenByDefault]);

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
