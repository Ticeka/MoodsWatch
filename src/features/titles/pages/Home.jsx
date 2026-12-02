import React, { useLayoutEffect, useRef } from 'react';
import { useFavoriteTitles } from '@/features/profile/hooks/useFavoriteTitles';
import { useHiddenTitles } from '@/features/profile/hooks/useHiddenTitles';
import { useProfilePreferences } from '@/features/profile/hooks/useProfilePreferences';
import { useWatchlist } from '@/features/watchlist/contexts/WatchlistContext';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAgeGate } from '@/shared/contexts/AgeGateContext';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { HomeContinueSection } from '@/features/titles/components/HomeContinueSection';
import { HomeEditorialSections } from '@/features/titles/components/HomeEditorialSections';
import { HomeFinderSection } from '@/features/titles/components/HomeFinderSection';
import { HomeHeroSection } from '@/features/titles/components/HomeHeroSection';
import { HomeRandomPickModal } from '@/features/titles/components/HomeRandomPickModal';
import { HomeResultsSection } from '@/features/titles/components/HomeResultsSection';
import { HomeTrendingSection } from '@/features/titles/components/HomeTrendingSection';
import { useHomeContinueWatching } from '@/features/titles/hooks/useHomeContinueWatching';
import { useHomeDiscovery } from '@/features/titles/hooks/useHomeDiscovery';
import '../styles/Home.css';

function focusFinder() {
  const finder = document.getElementById('finder-section');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  finder?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
  finder?.focus({ preventScroll: true });
}

export function Home() {
  const [isFinderOpen, setIsFinderOpen] = useHistoryEntryState('home.finderOpen', false);
  const focusFinderOnOpen = useRef(false);
  const { language, t } = useLanguage();
  const { showAdult } = useAgeGate();
  const { watchlist, advanceProgress, updateItem, setConsumptionTarget, catchUpToTarget } = useWatchlist();
  const { favoriteTitleIds } = useFavoriteTitles();
  const { hiddenFromRecommendationIds, hiddenFromDiscoveryIds } = useHiddenTitles();
  const { prefs } = useProfilePreferences();
  const discovery = useHomeDiscovery({
    watchlist,
    favoriteTitleIds,
    hiddenFromRecommendationIds,
    hiddenFromDiscoveryIds,
    prefs,
    showAdult,
  });
  const continueWatching = useHomeContinueWatching({
    watchlist,
    hiddenFromDiscoveryIds,
    showAdult,
    advanceProgress,
    updateItem,
    setConsumptionTarget,
    catchUpToTarget,
    t,
  });

  const heroTitle = discovery.heroBlock?.title || t('home.heroTitle');
  const heroSubtitle = discovery.heroBlock?.subtitle || t('home.heroSubtitle');
  const heroAccent = discovery.heroBlock?.config?.accentText || t('home.heroAccent');
  const heroCtaLabel = discovery.heroBlock?.config?.ctaLabel || t('home.startFinding');
  const configuredCtaHref = discovery.heroBlock?.config?.ctaHref;
  const heroCtaHref = configuredCtaHref === '#finder-section' || configuredCtaHref === '/#finder-section'
    ? null
    : configuredCtaHref;
  const showHomeShelves = !discovery.isLoading && discovery.displayResults.length === 0;
  const showContinueSection = showHomeShelves && (discovery.hasContinueBlock || !discovery.hasEditorialBlocks)
    && continueWatching.continueCards.length > 0;
  const showTrendingSection = showHomeShelves && (discovery.hasTrendingBlock || !discovery.hasEditorialBlocks);

  useLayoutEffect(() => {
    if (isFinderOpen && focusFinderOnOpen.current) {
      focusFinderOnOpen.current = false;
      focusFinder();
    }
  }, [isFinderOpen]);

  function openFinder() {
    if (isFinderOpen) {
      focusFinder();
    } else {
      focusFinderOnOpen.current = true;
      setIsFinderOpen(true);
    }
  }

  function closeFinder() {
    setIsFinderOpen(false);
    document.getElementById('home-finder-toggle')?.focus();
  }

  return (
    <div className="home-page animate-fade-in">
      <HomeRandomPickModal
        isOpen={discovery.isRandomModalOpen}
        isLoading={discovery.isRandomLoading}
        randomPick={discovery.randomPick}
        onClose={discovery.closeRandomModal}
        onPickAgain={discovery.handleRandomPick}
        t={t}
      />
      <HomeHeroSection
        heroBlock={discovery.heroBlock}
        heroTitle={heroTitle}
        heroAccent={heroAccent}
        heroSubtitle={heroSubtitle}
        heroCtaLabel={heroCtaLabel}
        heroCtaHref={heroCtaHref}
        isFinderOpen={isFinderOpen}
        onToggleFinder={isFinderOpen ? closeFinder : openFinder}
        onRandomPick={discovery.handleRandomPick}
        quickMoods={discovery.visibleMoods.slice(0, 6)}
        selectedMoods={discovery.moods}
        onQuickMood={(moodId) => {
          setIsFinderOpen(false);
          discovery.handleQuickMood(moodId);
        }}
        language={language}
        showAdult={showAdult}
        t={t}
      />
      <HomeFinderSection
        isOpen={isFinderOpen}
        onClose={closeFinder}
        language={language}
        t={t}
        hideSeen={discovery.hideSeen}
        onHideSeenChange={discovery.setHideSeen}
        shouldShowTypeSelector={discovery.shouldShowTypeSelector}
        type={discovery.type}
        onTypeChange={discovery.handleTypeChange}
        moods={discovery.moods}
        onMoodsChange={discovery.handleMoodsChange}
        timeOption={discovery.timeOption}
        onTimeOptionChange={discovery.handleTimeOptionChange}
        onRecommend={() => {
          setIsFinderOpen(false);
          discovery.handleRecommend();
        }}
        isLoading={discovery.isLoading}
        hasActiveFilters={discovery.hasFinderActiveFilters}
        onClearAllFilters={discovery.handleClearAllFilters}
      />
      <HomeResultsSection
        status={discovery.recommendationStatus}
        appliedFilters={discovery.appliedFilters}
        visibleMoods={discovery.visibleMoods}
        language={language}
        sectionRef={discovery.resultsSectionRef}
        t={t}
        hideSeen={discovery.hideSeen}
        displayResults={discovery.displayResults}
        shownResultsCount={discovery.shownResultsCount}
        resultSortBy={discovery.resultSortBy}
        onResultSortChange={discovery.setResultSortBy}
        onRefresh={discovery.handleRefresh}
        pagedResults={discovery.pagedResults}
        resultsTotalPages={discovery.resultsTotalPages}
        resultsPage={discovery.resultsPage}
        onResultsPageChange={discovery.handleResultsPageChange}
        onEditFilters={openFinder}
        onShowSeen={() => {
          discovery.setHideSeen(false);
          discovery.resultsSectionRef.current?.focus({ preventScroll: true });
        }}
      />
      <HomeContinueSection
        isVisible={showContinueSection}
        continueCards={continueWatching.continueCards}
        onContinueAdvance={continueWatching.handleContinueAdvance}
        onSetNextTarget={continueWatching.handleSetNextTarget}
        onCatchUpTarget={continueWatching.handleCatchUpTarget}
        onContinueComplete={continueWatching.handleContinueComplete}
        t={t}
      />
      <HomeEditorialSections
        isVisible={showHomeShelves && discovery.collectionBlocks.length > 0}
        collectionBlocks={discovery.collectionBlocks}
        showAdult={showAdult}
      />
      <HomeTrendingSection
        isVisible={showTrendingSection}
        isInitialLoad={discovery.isInitialLoad}
        displayTrending={discovery.displayTrending}
        hideSeen={discovery.hideSeen}
        onHideSeenChange={discovery.setHideSeen}
        trendingSortBy={discovery.trendingSortBy}
        onTrendingSortChange={discovery.setTrendingSortBy}
        t={t}
      />
    </div>
  );
}

export default Home;
