import React from 'react';
import { ArrowUpRight, Check, Dices, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/shared/components/ui/Button';
import { getLocalizedMoodName } from '@/shared/data/moods';
import { splitAccentHeadline } from '@/shared/lib/splitAccentHeadline';

export function HomeHeroSection({
  heroBlock,
  heroTitle,
  heroAccent,
  heroSubtitle,
  heroCtaLabel,
  heroCtaHref,
  isFinderOpen,
  onToggleFinder,
  onRandomPick,
  quickMoods,
  selectedMoods,
  onQuickMood,
  language,
  showAdult,
  t,
}) {
  const headline = splitAccentHeadline(heroTitle, heroAccent);

  return (
    <section className="hero-section">
      <div className="hero-bg-effects" aria-hidden="true">
        <div className="hero-orb hero-orb-1" />
        <div className="hero-orb hero-orb-2" />
        <div className="hero-orb hero-orb-3" />
        <div className="hero-grid-pattern" />
      </div>
      <div className="container hero-container">
        <div className="hero-intro">
          <p className="hero-badge">
            <span className="hero-badge-dot" aria-hidden="true" />
            {heroBlock?.config?.badgeLabel || t('home.heroBadge')}
          </p>
          <h1 className="hero-title">
            {headline.before}
            {headline.match && <span className="text-gradient">{headline.match}</span>}
            {headline.after}
          </h1>
          <p className="hero-subtitle">{heroSubtitle}</p>

          {quickMoods.length > 0 && (
            <div className="quick-moods" role="group" aria-label={t(showAdult ? 'home.quickTags' : 'home.quickMoods')}>
              {quickMoods.map((mood) => {
                const isSelected = selectedMoods.includes(mood.id);
                return (
                  <button
                    key={mood.id}
                    type="button"
                    className="quick-mood-chip"
                    aria-pressed={isSelected}
                    onClick={() => onQuickMood(mood.id)}
                    style={{ '--chip-color': mood.color }}
                  >
                    <span className="quick-mood-mark" aria-hidden="true">
                      {isSelected
                        ? <Check className="quick-mood-check" size={13} strokeWidth={3} />
                        : <span className="quick-mood-dot" />}
                    </span>
                    {getLocalizedMoodName(mood, language)}
                  </button>
                );
              })}
            </div>
          )}

          <div className="hero-actions">
            <Button
              id="home-finder-toggle"
              type="button"
              className="home-action-primary"
              aria-controls="finder-section"
              aria-expanded={isFinderOpen}
              size="lg"
              icon={<Sparkles size={18} />}
              onClick={onToggleFinder}
            >
              {heroCtaHref ? t('home.startFinding') : heroCtaLabel}
            </Button>
            <Button type="button" size="lg" variant="secondary" className="home-action-random" onClick={onRandomPick} icon={<Dices size={18} />}>
              {t('home.randomPick')}
            </Button>
            {heroCtaHref && (
              <Link to={heroCtaHref} className="btn btn-ghost btn-md">
                {heroCtaLabel} <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            )}
          </div>

          <nav className="hero-quick-links" aria-label={t('home.heroQuickLinks')}>
            <Link to="/discover" className="quick-link">
              <span aria-hidden="true">{t('home.discoverShortcut')}</span>
              {t('home.discoverLink')}
            </Link>
            <Link to="/watchlist" className="quick-link">
              <span aria-hidden="true">{t('home.watchlistShortcut')}</span>
              {t('home.watchlistLink')}
            </Link>
          </nav>
        </div>
      </div>
    </section>
  );
}
