import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { getMoodOptionsForAgeGate, TIME_OPTIONS } from '@/shared/data/moods';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { readUrlPage, useUrlParams, writeUrlPage } from '@/shared/hooks/useUrlPage';
import { sortTitlesCollection, TITLE_SORT_OPTIONS } from '@/shared/lib/titleSorting';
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

function readType(params) {
  const type = params.get('type');
  return RECOMMENDATION_TYPE_OPTIONS.includes(type) ? type : 'all';
}

function readTimeOption(params) {
  const status = params.get('status');
  return TIME_OPTIONS.some((option) => option.id === status) ? status : null;
}

function sameFilters(left, right) {
  return left && right && left.type === right.type && left.timeOption === right.timeOption
    && left.showAdult === right.showAdult && left.moods.join(',') === right.moods.join(',');
}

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
  const [params, updateParams] = useUrlParams();
  const recommendationScope = `${user?.id || 'guest'}:${showAdult}`;
  const requestScope = `${entryKey}:${recommendationScope}`;
  const hideSeenByDefault = !showAdult && prefs.hideSeenByDefault;
  const [moods, setMoods] = useHistoryEntryState('home.moods', () => [...new Set(params.getAll('mood'))].slice(0, 3));
  const [timeOption, setTimeOption] = useHistoryEntryState('home.timeOption', () => readTimeOption(params));
  const [type, setType] = useHistoryEntryState('home.type', () => readType(params));
  const [recommendation, setRecommendation] = useHistoryEntryState(
    `home.recommendation:${recommendationScope}`, INITIAL_RECOMMENDATION
  );
  const [randomPick, setRandomPick] = useState(null);
  const [isRandomModalOpen, setIsRandomModalOpen] = useState(false);
  const [isRandomLoading, setIsRandomLoading] = useState(false);
  const [trending, setTrending] = useState([]);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [hideSeenSelection, setHideSeenSelection] = useHistoryEntryState('home.hideSeen', null);
  const requestedPage = readUrlPage(params);
  const [editorialBlocks, setEditorialBlocks] = useState([]);
  const [refreshToken, setRefreshToken] = useState(0);
  const sortParam = params.get('sort');
  const resultSortBy = TITLE_SORT_OPTIONS.some((option) => option.id === sortParam) ? sortParam : 'match';
  const [trendingSortBy, setTrendingSortBy] = useHistoryEntryState('home.trendingSortBy', 'popularity');
  const resultsSectionRef = useRef(null);
  const recommendRequestRef = useRef(null);
  const pendingScrollRef = useRef(false);
  const submittedEntryRef = useRef(null);
  const pendingPageScrollRef = useRef(false);
  const catalogWarmedRef = useRef(false);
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
  const requestedFilters = useMemo(() => {
    if (!showAdult && !params.has('recommend') && !params.has('page')) return null;
    return {
      type: showAdult ? 'all' : readType(params),
      moods: [...new Set(params.getAll('mood'))].filter((moodId) => visibleMoodIds.has(moodId)).slice(0, 3),
      timeOption: readTimeOption(params),
      showAdult,
    };
  }, [params, showAdult, visibleMoodIds]);
  const filtersMatch = sameFilters(recommendation.appliedFilters, requestedFilters);
  const { status: recommendationStatus, results } = filtersMatch
    ? recommendation
    : requestedFilters ? { ...INITIAL_RECOMMENDATION, status: 'loading' } : INITIAL_RECOMMENDATION;
  const isLoading = recommendationStatus === 'loading';
  const appliedFilters = requestedFilters;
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

  const runRecommendation = useCallback(async (requestFilters, scrollToResults = true) => {
    const request = { scope: requestScope };
    recommendRequestRef.current = request;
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
    showAdult,
    watchlist,
  ]);

  const submitRecommendation = useCallback((filters) => {
    const changed = updateParams((next) => {
      next.set('recommend', '1');
      next.delete('mood');
      for (const mood of filters.moods) next.append('mood', mood);
      if (filters.type !== 'all') next.set('type', filters.type);
      else next.delete('type');
      if (filters.timeOption) next.set('status', filters.timeOption);
      else next.delete('status');
      writeUrlPage(next, 1);
    });
    if (changed) {
      submittedEntryRef.current = entryKey;
    } else if (requestedFilters) {
      runRecommendation(requestedFilters);
    }
  }, [entryKey, requestedFilters, runRecommendation, updateParams]);

  const handleRecommend = useCallback(() => {
    submitRecommendation({ type: showAdult ? 'all' : type, moods: effectiveMoodFilters, timeOption });
  }, [effectiveMoodFilters, showAdult, submitRecommendation, timeOption, type]);

  const handleQuickMood = useCallback((moodId) => {
    if (!visibleMoodIds.has(moodId)) return;
    setMoods([moodId]);
    submitRecommendation({ type: showAdult ? 'all' : type, moods: [moodId], timeOption });
  }, [setMoods, showAdult, submitRecommendation, timeOption, type, visibleMoodIds]);

  const handleRefresh = useCallback(() => {
    if (appliedFilters) submitRecommendation(appliedFilters);
  }, [appliedFilters, submitRecommendation]);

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
  const resultsPage = Math.min(requestedPage, resultsTotalPages);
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
    if (!requestedFilters || recommendRequestRef.current?.scope === requestScope) return;
    const submitted = submittedEntryRef.current !== null && submittedEntryRef.current !== entryKey;
    if (submitted) submittedEntryRef.current = null;
    if (submitted || recommendationStatus === 'loading') runRecommendation(requestedFilters, submitted);
  }, [entryKey, recommendationStatus, requestScope, requestedFilters, runRecommendation]);

  useEffect(() => {
    if (recommendationStatus === 'success' && requestedPage > resultsTotalPages) {
      updateParams((next) => writeUrlPage(next, resultsTotalPages), { replace: true });
    }
  }, [recommendationStatus, requestedPage, resultsTotalPages, updateParams]);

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
    if (pendingScrollRef.current || pendingPageScrollRef.current) {
      pendingScrollRef.current = false;
      pendingPageScrollRef.current = false;
      scrollToResultsSection();
    }
  }, [entryKey, recommendation, scrollToResultsSection]);

  const handleResultsPageChange = useCallback((nextPage) => {
    pendingPageScrollRef.current = updateParams((next) => writeUrlPage(next, nextPage));
  }, [updateParams]);

  const setResultSortBy = useCallback((sort) => {
    updateParams((next) => {
      if (sort === 'match') next.delete('sort');
      else next.set('sort', sort);
    });
  }, [updateParams]);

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
