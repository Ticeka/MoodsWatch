import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabase';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAgeGate } from '@/shared/contexts/AgeGateContext';
import { useUrlPage, useUrlParams } from '@/shared/hooks/useUrlPage';
import { normalizeBattleLeaderboardRows } from '@/features/battle/lib/leaderboard';
import { Trophy, TrendingUp, Swords, ChevronLeft } from 'lucide-react';
import '../styles/BattleLeaderboard.css';

const PAGE_SIZE = 25;

const FILTERS = ['elo', 'wins', 'win_rate'];

export function BattleLeaderboard() {
  const { t } = useLanguage();
  const { showAdult } = useAgeGate();
  const [searchParams, updateParams] = useUrlParams();
  const selectedSort = searchParams.get('sort');
  const sortBy = FILTERS.includes(selectedSort) ? selectedSort : 'elo';
  const [page, setPage] = useUrlPage();
  const {
    data, fetchNextPage, hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, isPending,
  } = useInfiniteQuery({
    queryKey: ['battle', 'leaderboard', sortBy, showAdult],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      if (!supabase) return { entries: [], hasMore: false };
      const orderCol = sortBy === 'elo' ? 'elo_score' : sortBy === 'win_rate' ? 'win_rate' : 'wins';
      const { data, error } = await supabase
        .from('battle_title_stats')
        .select(`
          title_id,
          wins,
          losses,
          total_votes,
          win_rate,
          elo_score,
          canonical_titles!inner(
            id, canonical_title, slug, cover_image, type, is_adult
          )
        `)
        .gte('total_votes', 3)
        .eq('canonical_titles.is_adult', showAdult)
        .order(orderCol, { ascending: false })
        .order('title_id', { ascending: true })
        .range(pageParam * PAGE_SIZE, (pageParam + 1) * PAGE_SIZE - 1)
        .abortSignal(signal);

      if (error) throw error;
      const mapped = normalizeBattleLeaderboardRows(data, showAdult);

      if (sortBy === 'win_rate') {
        mapped.sort((a, b) => (b.winRate || 0) - (a.winRate || 0));
      }

      return { entries: mapped, hasMore: data?.length === PAGE_SIZE };
    },
    getNextPageParam: (lastPage, _pages, lastPageParam) => lastPage.hasMore ? lastPageParam + 1 : undefined,
  });
  const loadedPages = data?.pages.length ?? 0;
  const entries = data?.pages.slice(0, page).flatMap((result) => result.entries) ?? [];
  const needsMore = page > loadedPages && hasNextPage;
  const hasMore = loadedPages > page || hasNextPage;
  const loading = isPending || isFetchingNextPage || (needsMore && !isFetchNextPageError);

  useEffect(() => {
    if (needsMore && !isFetching && !isFetchNextPageError) void fetchNextPage();
  }, [fetchNextPage, isFetching, isFetchNextPageError, needsMore]);

  const handleLoadMore = () => {
    if (needsMore && isFetchNextPageError) {
      void fetchNextPage();
    } else {
      setPage(page + 1);
    }
  };

  const changeSort = (sort) => {
    if (sort === sortBy) return;
    updateParams((params) => {
      params.delete('page');
      if (sort === 'elo') params.delete('sort');
      else params.set('sort', sort);
    }, { replace: true });
  };

  const getRankIcon = (rank) => {
    if (rank === 1) return '🥇';
    if (rank === 2) return '🥈';
    if (rank === 3) return '🥉';
    return null;
  };

  return (
    <div className="leaderboard-page animate-fade-in">
      <section className="section pb-0">
        <div className="container">
          <div className="leaderboard-header">
            <Link to="/battle" className="leaderboard-back">
              <ChevronLeft size={16} /> {t('leaderboard.back')}
            </Link>
            <div className="leaderboard-hero">
              <span className="leaderboard-eyebrow">
                <Trophy size={14} /> {t('leaderboard.eyebrow')}
              </span>
              <h1 className="section-heading">{t('leaderboard.title')}</h1>
              <p className="leaderboard-subtitle">{t('leaderboard.subtitle')}</p>
            </div>
          </div>

          <div className="leaderboard-filter-row">
            {FILTERS.map((f) => (
              <button
                key={f}
                className={`leaderboard-filter-btn${sortBy === f ? ' active' : ''}`}
                onClick={() => changeSort(f)}
              >
                {t(`leaderboard.sortBy.${f}`)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          {loading && entries.length === 0 ? (
            <div className="leaderboard-loading">
              <Swords size={32} opacity={0.3} />
              <p>{t('common.loading')}</p>
            </div>
          ) : entries.length === 0 ? (
            <div className="leaderboard-empty">
              <Swords size={32} opacity={0.25} />
              <p>{t('leaderboard.noData')}</p>
            </div>
          ) : (
            <>
              <div className="leaderboard-table">
                <div className="leaderboard-table-head">
                  <span className="lb-col lb-rank">#</span>
                  <span className="lb-col lb-title">{t('leaderboard.colTitle')}</span>
                  <span className="lb-col lb-stat">{t('leaderboard.colWins')}</span>
                  <span className="lb-col lb-stat">{t('leaderboard.colWinRate')}</span>
                  <span className="lb-col lb-stat lb-elo">ELO</span>
                </div>
                {entries.map((entry, i) => {
                  const displayTitle = entry.title?.canonical_title || '—';
                  const rankIcon = getRankIcon(i + 1);
                  const winPct = entry.winRate != null
                    ? `${Math.round(entry.winRate * 100)}%`
                    : '—';
                  return (
                    <Link
                      key={entry.titleId}
                      to={`/title/${entry.title?.slug || entry.titleId}`}
                      className={`leaderboard-row${i < 3 ? ' leaderboard-row--top' : ''}`}
                    >
                      <span className="lb-col lb-rank">
                        {rankIcon ? <span className="lb-rank-icon">{rankIcon}</span> : <span className="lb-rank-num">{i + 1}</span>}
                      </span>
                      <span className="lb-col lb-title">
                        {entry.title?.cover_image && (
                          <img
                            src={entry.title.cover_image}
                            alt=""
                            className="lb-cover"
                            loading="lazy"
                          />
                        )}
                        <span className="lb-title-text">{displayTitle}</span>
                      </span>
                      <span className="lb-col lb-stat lb-wins">
                        <strong>{entry.wins}</strong>
                        <span className="lb-stat-sub">/ {entry.totalVotes}</span>
                      </span>
                      <span className="lb-col lb-stat lb-winrate-col">
                        <span className={`lb-winrate${entry.winRate >= 0.7 ? ' high' : entry.winRate <= 0.35 ? ' low' : ''}`}>
                          {winPct}
                        </span>
                      </span>
                      <span className="lb-col lb-stat lb-elo">
                        <TrendingUp size={12} />
                        {entry.elo}
                      </span>
                    </Link>
                  );
                })}
              </div>

              {hasMore && (
                <div className="leaderboard-load-more">
                  <button
                    className="leaderboard-load-btn"
                    onClick={handleLoadMore}
                    disabled={loading}
                  >
                    {loading ? t('common.loading') : t('leaderboard.loadMore')}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export default BattleLeaderboard;
