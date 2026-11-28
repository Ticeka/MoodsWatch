import React from 'react';
import { TIME_OPTIONS, getLocalizedLabel } from '@/shared/data/moods';
import { useLanguage } from '@/shared/contexts/LanguageContext';

export function TimeSelector({ selected, onChange }) {
  const { language, t } = useLanguage();

  return (
    <label className="finder-select">
      <span>{t('home.filterStatus')}</span>
      <select value={selected ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{t('home.filterAllStatuses')}</option>
        {TIME_OPTIONS.map((time) => (
          <option key={time.id} value={time.id}>{getLocalizedLabel(time, language)}</option>
        ))}
      </select>
    </label>
  );
}
