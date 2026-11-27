import React from 'react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { splitAccentHeadline } from '@/shared/lib/splitAccentHeadline';

export function DiscoverHero({ children }) {
  const { t } = useLanguage();
  const accent = t('discover.accent');
  const title = t('discover.title');
  const headline = splitAccentHeadline(title, accent);

  return (
    <section className="dv2-hero">
      <div className="dv2-hero-inner">
        <h1 className="dv2-hero-title">
          {headline.before}
          {headline.match ? <span className="dv2-hero-title-accent">{headline.match}</span> : null}
          {headline.after}
        </h1>

        {children}
      </div>
    </section>
  );
}
