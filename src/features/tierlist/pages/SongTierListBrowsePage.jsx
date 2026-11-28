import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Loader2, Music, Search, X } from 'lucide-react';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { getTitlesByIds } from '@/features/discover/lib/recommend';
import { TierListArtworkImage as ArtworkImage, TierListBrowseHeader, TierListBrowseTabs, TierListEmptyPanel, TierListErrorPanel } from '@/features/tierlist/components';
import { getMediaTypeLabel } from '@/features/tierlist/lib/tierlistLabels';
import { getSongCountMap } from '@/features/tierlist/lib/tierlistBrowseHelpers';
import { Button } from '@/shared/components/ui/Button';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAgeGate } from '@/shared/contexts/AgeGateContext';
import { filterTitlesForAgeGate } from '@/shared/lib/ageGate';
import { getCatalogEntityName } from '@/shared/lib/catalogEntities';
import '../styles/TierList.css';

const MEDIA_TYPES = ['all', 'anime', 'manga', 'manhwa'];
const SONG_PAGE_SIZE = 24;

export function SongTierListBrowsePage() {
  const { pick } = useLanguage();
  const { user } = useAuth();
  const { showAdult } = useAgeGate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [titlesWithSongs, setTitlesWithSongs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const query = searchParams.get('q') || '';
  const typeFilter = MEDIA_TYPES.includes(searchParams.get('type')) ? searchParams.get('type') : 'all';
  const requestedPage = Number(searchParams.get('page'));
  const limit = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage * SONG_PAGE_SIZE : SONG_PAGE_SIZE;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setIsLoading(true);
      setLoadError('');

      // Step 1: get only the title IDs that have songs (fast, no full catalog)
      const songCountMap = await getSongCountMap();

      const uniqueTitleIds = [...songCountMap.keys()];
      const catalog = await getTitlesByIds(uniqueTitleIds);
      if (cancelled) return;

      const filtered = filterTitlesForAgeGate(catalog, showAdult);

      const result = filtered
        .map((t) => ({ ...t, songCount: songCountMap.get(Number(t.id)) || 0 }))
        .filter((t) => t.songCount > 0)
        .sort((a, b) => b.songCount - a.songCount);

      setTitlesWithSongs(result);
      setIsLoading(false);
    }

    load().catch((err) => {
      if (!cancelled) {
        setLoadError(err?.message || pick('โหลดไม่สำเร็จ', 'Failed to load'));
        setIsLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [loadAttempt, pick, showAdult]);

  const filteredTitles = useMemo(() => {
    let result = typeFilter === 'all' ? titlesWithSongs : titlesWithSongs.filter((t) => t.type === typeFilter);
    const q = query.trim().toLowerCase();
    if (q) {
      result = result.filter((t) => {
        const haystack = [t.title_th, t.title_en, t.canonical_title].filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(q);
      });
    }
    return result;
  }, [titlesWithSongs, typeFilter, query]);

  const updateParams = (changes) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (!('page' in changes)) next.delete('page');
      Object.entries(changes).forEach(([name, value]) => {
        if (value) next.set(name, value);
        else next.delete(name);
      });
      return next;
    }, { replace: true });
  };

  return (
    <div className="tierlist-page tierlist-hub tierlist-hub-songs">
      <TierListBrowseHeader
        pick={pick}
        userId={user?.id}
        title={pick('เทียร์ลิสต์เพลง', 'Song tier lists')}
        description={pick('เลือกเรื่องเพื่อจัดอันดับเพลงเปิดและเพลงปิด', 'Pick a title to rank its opening and ending songs.')}
      />

      <section className="container tierlist-section" aria-labelledby="tierlist-song-heading">
        <div className="tierlist-hub-section-head">
          <h2 id="tierlist-song-heading">{pick('เรื่องที่มีเพลงเปิด–ปิด', 'Titles with theme songs')}</h2>
          <span role="status" className="tierlist-browse-result-count">
            {!isLoading && !loadError && pick(`${filteredTitles.length} เรื่อง`, `${filteredTitles.length} ${filteredTitles.length === 1 ? 'title' : 'titles'}`)}
          </span>
        </div>
        <div className="tierlist-hub-controls">
          <TierListBrowseTabs
            activeTabValue={typeFilter}
            label={pick('ประเภทเรื่อง', 'Title type')}
            onSelectTab={(value) => updateParams({ type: value === 'all' ? null : value })}
            tabItems={MEDIA_TYPES.map((value) => ({ value, label: getMediaTypeLabel(value, pick) }))}
          />
          <div className="tierlist-hub-search-field">
            <label htmlFor="tierlist-songs-query">{pick('ค้นหาชื่อเรื่อง', 'Search titles')}</label>
            <div className="tierlist-hub-search">
              <Search size={17} aria-hidden="true" />
              <input id="tierlist-songs-query" type="search" value={query} onChange={(e) => updateParams({ q: e.target.value })} />
              {query && (
                <button type="button" onClick={() => updateParams({ q: null })} aria-label={pick('ล้างคำค้นหา', 'Clear search')}>
                  <X size={17} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {isLoading ? (
          <TierListEmptyPanel
            icon={<Loader2 size={28} className="animate-spin" />}
            title={pick('กำลังโหลดรายชื่อ', 'Loading titles')}
          />
        ) : loadError ? (
          <TierListErrorPanel
            message={loadError}
            onRetry={() => setLoadAttempt((current) => current + 1)}
          />
        ) : filteredTitles.length === 0 ? (
          <TierListEmptyPanel
            icon={<Music size={28} />}
            title={pick('ไม่พบเรื่องที่ตรง', 'No titles found')}
            message={
              query || typeFilter !== 'all'
                ? pick('ลองล้างคำค้นหาหรือเปลี่ยนประเภท', 'Try clearing the search or switching the type filter.')
                : pick('ยังไม่มีเรื่องที่มีข้อมูลเพลงในตอนนี้', 'No titles with song data are available yet.')
            }
            action={query || typeFilter !== 'all' ? (
              <Button variant="outline" onClick={() => updateParams({ q: null, type: null })}>
                {pick('ล้างตัวกรอง', 'Clear filters')}
              </Button>
            ) : null}
          />
        ) : (
          <>
            <div className="tierlist-hub-song-grid">
              {filteredTitles.slice(0, limit).map((title) => (
                <Link key={title.id} className="tierlist-hub-song-card" to={`/tierlist/songs/${title.slug}`}>
                  <ArtworkImage entity={title} alt="" loading="lazy" />
                  <div>
                    <h3>{getCatalogEntityName(title)}</h3>
                    <small>{getMediaTypeLabel(title.type || 'anime', pick)} · {pick(`${title.songCount} เพลง`, `${title.songCount} ${title.songCount === 1 ? 'song' : 'songs'}`)}</small>
                  </div>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </Link>
              ))}
            </div>
            {filteredTitles.length > limit && (
              <div className="tierlist-pagination">
                <Button variant="outline" onClick={() => updateParams({ page: limit / SONG_PAGE_SIZE + 1 })}>
                  {pick('แสดงเพิ่ม', 'Show more titles')}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default SongTierListBrowsePage;
