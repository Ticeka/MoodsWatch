import React, { useId, useRef } from 'react';
import { Check, ChevronDown, Loader2, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { MoodSelector } from '@/features/discover/components/MoodSelector';
import { TimeSelector } from '@/features/discover/components/TimeSelector';
import { Button } from '@/shared/components/ui/Button';
import { TypeIcon } from '@/shared/components/ui/TypeIcon';
import { TIME_OPTIONS, TYPE_OPTIONS, getLocalizedLabel } from '@/shared/data/moods';

export function HomeFinderSection({
  isOpen,
  onClose,
  language,
  t,
  hideSeen,
  onHideSeenChange,
  shouldShowTypeSelector,
  type,
  onTypeChange,
  moods,
  onMoodsChange,
  timeOption,
  onTimeOptionChange,
  onRecommend,
  isLoading,
  hasActiveFilters,
  onClearAllFilters,
}) {
  const submitRef = useRef(null);
  const mediaGroupName = useId();
  const selectedStatus = TIME_OPTIONS.find((option) => option.id === timeOption);
  const filterSummary = [
    selectedStatus && getLocalizedLabel(selectedStatus, language),
    hideSeen && t('home.hideSeenTitles'),
  ].filter(Boolean).join(' · ');

  return (
    <section id="finder-section" className="section finder-section" aria-labelledby="finder-title" tabIndex={-1} hidden={!isOpen}>
      <div className="container">
        <div className="main-finder">
          <div className="finder-header">
            <h2 id="finder-title" className="finder-title">{t('home.chooseWhatYouWant')}</h2>

            <button type="button" className="finder-close" onClick={onClose} aria-label={t('home.closeFinder')}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>

          {shouldShowTypeSelector && (
            <fieldset className="finder-media">
              <legend>{t('home.filterType')}</legend>
              <div className="finder-media-options">
                {TYPE_OPTIONS.map((option) => (
                  <label key={option.id} data-type={option.id}>
                    <input
                      type="radio"
                      name={mediaGroupName}
                      value={option.id}
                      checked={type === option.id}
                      onChange={() => onTypeChange(option.id)}
                    />
                    <span className="finder-media-card">
                      <span className="finder-media-icon" aria-hidden="true">
                        {type === option.id
                          ? <Check className="finder-media-check" size={14} strokeWidth={3} />
                          : <TypeIcon option={option} />}
                      </span>
                      {t(`home.filterTypeOptions.${option.id}`)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <MoodSelector selected={moods} onChange={onMoodsChange} />

          <details className="finder-extra-filters">
            <summary className="home-options-summary">
              <SlidersHorizontal className="finder-summary-icon" size={18} aria-hidden="true" />
              <span className="finder-filter-summary">
                <span>{t('home.moreFinderFilters')}</span>
                {filterSummary && <span className="finder-summary-status">{filterSummary}</span>}
              </span>
              <ChevronDown className="finder-summary-chevron" size={18} aria-hidden="true" />
            </summary>

            <div className="finder-extra-fields">
              <TimeSelector selected={timeOption} onChange={onTimeOptionChange} />

              <label className="hide-seen-toggle">
                <input
                  type="checkbox"
                  checked={hideSeen}
                  onChange={(event) => onHideSeenChange(event.target.checked)}
                />
                <span className="toggle-track">
                  <span className="toggle-thumb"></span>
                </span>
                <span className="toggle-label">{t('home.hideSeenTitles')}</span>
              </label>
            </div>
          </details>

          <div className="finder-submit">
            <Button
              ref={submitRef}
              type="button"
              onClick={() => onRecommend()}
              disabled={isLoading}
              icon={isLoading ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
              className="home-action-primary"
            >
              {isLoading ? t('home.findingMatches') : t('home.findMyMatch')}
            </Button>

            {hasActiveFilters && (
              <button
                type="button"
                className="clear-all-btn"
                onClick={() => {
                  submitRef.current?.focus({ preventScroll: true });
                  onClearAllFilters();
                }}
              >
                {t('home.clearAllFilters')}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
