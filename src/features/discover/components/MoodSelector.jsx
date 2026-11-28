import React, { useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { getLocalizedMoodName, getMoodOptionsForAgeGate } from '@/shared/data/moods';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useAgeGate } from '@/shared/contexts/AgeGateContext';
import '../styles/Selectors.css';

const MOOD_PREVIEW_LIMIT = 6;
const MAX_SELECTED_MOODS = 3;

export function MoodSelector({ selected, onChange }) {
  const { language, t } = useLanguage();
  const { showAdult } = useAgeGate();
  const [isExpanded, setIsExpanded] = useState(false);
  const gridId = useId();
  const toggleRef = useRef(null);

  const allMoods = getMoodOptionsForAgeGate(showAdult);
  const previewMoods = allMoods.filter((mood, index) => index < MOOD_PREVIEW_LIMIT || selected.includes(mood.id));
  const visibleMoods = isExpanded ? allMoods : previewMoods;
  const titleKey = showAdult ? 'selectors.moodTitleAdult' : 'selectors.moodTitle';
  const expandKey = showAdult ? 'selectors.showAllTags' : 'selectors.showAllMoods';
  const showToggle = previewMoods.length < allMoods.length || isExpanded;

  const toggleMood = (id) => {
    if (selected.includes(id)) {
      if (!isExpanded && allMoods.findIndex((mood) => mood.id === id) >= MOOD_PREVIEW_LIMIT) {
        toggleRef.current?.focus({ preventScroll: true });
      }
      onChange(selected.filter((moodId) => moodId !== id));
      return;
    }

    if (selected.length < MAX_SELECTED_MOODS) {
      onChange([...selected, id]);
    }
  };

  return (
    <div className="selector-container">
      <div className="mood-section-heading">
        <div>
          <h3 className="section-title">{t(titleKey)}</h3>
          <p className="mood-selection-count" role="status" aria-atomic="true">
            {t('selectors.selectionCount', { count: selected.length, max: MAX_SELECTED_MOODS })}
          </p>
        </div>
        {showToggle && (
          <button
            ref={toggleRef}
            type="button"
            className="mood-more"
            aria-expanded={isExpanded}
            aria-controls={gridId}
            onClick={() => setIsExpanded((current) => !current)}
          >
            {t(isExpanded ? 'selectors.showFewerMoods' : expandKey)}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div id={gridId} className={`mood-grid${showAdult ? ' mood-grid-adult' : ''}`}>
        {visibleMoods.map((mood) => {
          const isSelected = selected.includes(mood.id);
          const isDisabled = !isSelected && selected.length >= MAX_SELECTED_MOODS;

          return (
            <button
              key={mood.id}
              type="button"
              aria-pressed={isSelected}
              disabled={isDisabled}
              className={`mood-btn ${isSelected ? 'selected' : ''} ${mood.isAdult ? 'mood-btn-adult' : ''}`}
              onClick={() => toggleMood(mood.id)}
              style={{ '--mood-color': mood.color }}
            >
              <span className="mood-icon" aria-hidden="true">
                {isSelected ? <Check className="mood-check" size={14} strokeWidth={3} /> : mood.icon}
              </span>
              <span className="mood-name">{getLocalizedMoodName(mood, language)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
