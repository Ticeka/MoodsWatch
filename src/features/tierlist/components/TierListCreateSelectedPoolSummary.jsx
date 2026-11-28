import React from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';

function getPlaybackStatusLabel(status, pick) {
  switch (String(status || '').toLowerCase()) {
    case 'ready':
      return pick('พร้อมเล่น', 'Ready');
    case 'limited':
      return pick('จำกัด', 'Limited');
    case 'blocked':
      return pick('บล็อก', 'Blocked');
    case 'unknown':
      return pick('ไม่ทราบ', 'Unknown');
    default:
      return '';
  }
}

export function TierListCreateSelectedPoolSummary({
  customItemsCount,
  getArtworkSource,
  getDisplayName,
  getMetaLine,
  onRemoveSelectedPoolItem,
  pick,
  selectedItems,
}) {
  return (
    <section className="tierlist-create-summary is-visible" aria-labelledby="tierlist-create-selection-heading">
      <div className="tierlist-create-summary-head">
        <h3 id="tierlist-create-selection-heading">{pick('รายการที่เลือก', 'Selected items')}</h3>
        <div className="tierlist-create-summary-meta">
          <span>{pick(`${selectedItems.length} รายการ`, `${selectedItems.length} items`)}</span>
          {customItemsCount > 0 && <span>{pick(`เพิ่มเอง ${customItemsCount} รายการ`, `${customItemsCount} custom`)}</span>}
        </div>
      </div>
      {selectedItems.length > 0 ? (
        <div className="tierlist-create-summary-list">
          {selectedItems.map((entry) => {
            const artworkSource = getArtworkSource(entry);
            const metaLine = entry?.isCustomTierItem
              ? (entry?.trailer_site === 'youtube'
                  ? pick('นำเข้าจาก YouTube', 'Imported from YouTube')
                  : pick('อิมพอร์ตจากข้างนอก', 'Imported from outside'))
              : getMetaLine(entry) || pick('เลือกจากคลังในเว็บ', 'Selected from the site catalog');
            const playbackLabel = entry?.trailer_site === 'youtube'
              ? getPlaybackStatusLabel(entry?.playback_status, pick)
              : '';
            return (
              <article key={`selected-pool-${entry.id}`} className="tierlist-create-summary-item">
                <div className="tierlist-create-summary-thumb">
                  {artworkSource ? <img src={artworkSource} alt="" loading="lazy" /> : null}
                </div>
                <div className="tierlist-create-summary-copy">
                  <div className="tierlist-create-summary-item-tags">
                    <span className="tierlist-chip">
                      {entry?.isCustomTierItem
                        ? (entry?.trailer_site === 'youtube' ? 'YouTube' : pick('อิมพอร์ต', 'Imported'))
                        : pick('จากเว็บ', 'Catalog')}
                    </span>
                    {entry?.is_adult ? <span className="tierlist-chip tierlist-chip-adult">18+</span> : null}
                    {playbackLabel ? (
                      <span className={`tierlist-chip tierlist-chip-youtube-${entry.playback_status || 'unknown'}`}>
                        {playbackLabel}
                      </span>
                    ) : null}
                  </div>
                  <strong>{getDisplayName(entry)}</strong>
                  <span>{metaLine}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={pick(`เอา ${getDisplayName(entry)} ออก`, `Remove ${getDisplayName(entry)}`)}
                  onClick={() => onRemoveSelectedPoolItem(entry)}
                >
                  <Trash2 size={14} /> {pick('เอาออก', 'Remove')}
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="tierlist-create-summary-empty">
          {pick('ยังไม่ได้เลือกรายการ', 'No items selected yet.')}
        </p>
      )}
    </section>
  );
}
