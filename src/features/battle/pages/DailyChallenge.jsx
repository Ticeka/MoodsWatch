import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  fetchDailyChallengeByDate,
  fetchDailyChallengeCompletion,
  fetchDailyChallengeStreak,
  fetchPublicBattleDeckById,
  incrementRemotePublicBattleDeckPlayCount,
  persistRemoteBattleSession,
} from '@/features/battle/api';
import {
  createBattleSession,
  getStoredBattleDecks,
  saveBattleSession,
} from '@/features/battle/lib/battleStore';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { useAgeGate } from '@/shared/contexts/AgeGateContext';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { toLocalIsoDate } from '@/shared/lib/localDate';
import { CalendarDays, Trophy, CheckCircle2, Loader2, Swords } from 'lucide-react';
import '../styles/DailyChallenge.css';

export function DailyChallenge() {
  const { user } = useAuth();
  const { showAdult } = useAgeGate();
  const { language, pick, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const todayIso = toLocalIsoDate();
  const [challenge, setChallenge] = useState(null);
  const [completed, setCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [streak, setStreak] = useState(0);

  const fetchChallenge = useCallback(async () => {
    setLoading(true);
    try {
      const challengeData = await fetchDailyChallengeByDate(todayIso);
      setChallenge(challengeData);

      if (user && challengeData) {
        const completion = await fetchDailyChallengeCompletion(user.id, todayIso);
        setCompleted(!!completion);

        const recentCompletions = await fetchDailyChallengeStreak(user.id, 30);

        let streakCount = 0;
        const expectedDate = new Date();
        for (const comp of (recentCompletions || [])) {
          const expected = toLocalIsoDate(expectedDate);
          if (comp.challenge_date === expected) {
            streakCount += 1;
            expectedDate.setDate(expectedDate.getDate() - 1);
          } else {
            break;
          }
        }
        setStreak(streakCount);
      }
    } catch (err) {
      console.warn('Failed to load daily challenge:', err.message);
    } finally {
      setLoading(false);
    }
  }, [todayIso, user]);

  useEffect(() => {
    fetchChallenge();
  }, [fetchChallenge]);

  const handlePlay = async () => {
    if (!user) {
      navigate('/login', { state: { from: location } });
      return;
    }

    if (!challenge?.deck_id) {
      navigate('/battle');
      return;
    }

    setStarting(true);
    try {
      const deck = (await fetchPublicBattleDeckById(challenge.deck_id))
        || getStoredBattleDecks().find((entry) => entry.id === challenge.deck_id)
        || null;

      if (!deck || (deck.titles?.length || 0) < 2) {
        toast.error(pick('ไม่พบเด็คของโจทย์วันนี้ กรุณาลองด่านอื่นแทน', 'Daily challenge deck is unavailable right now.'));
        setStarting(false);
        return;
      }

      if (deck.id) {
        incrementRemotePublicBattleDeckPlayCount(deck.id);
      }

      const themeTitle = language === 'th'
        ? (challenge.theme_name_th || challenge.theme_name_en || deck.label)
        : (challenge.theme_name_en || challenge.theme_name_th || deck.label);

      let session = saveBattleSession(createBattleSession(
        { ...deck, label: themeTitle || deck.label },
        {
          catalogCount: deck.titles.length,
          excludesAdultContent: !showAdult,
          dailyChallengeDate: todayIso,
        },
      ));

      try {
        session = saveBattleSession(await persistRemoteBattleSession(user.id, session, {
          skipEmptyVotePrune: true,
        }));
        if (!session.dailyChallengeDate) {
          session = saveBattleSession({ ...session, dailyChallengeDate: todayIso });
        }
      } catch {
        // Keep local session so user can still play cleanly
      }

      navigate(`/battle/${session.id}`);
    } catch (err) {
      toast.error(err?.message || pick('เริ่มโจทย์ประจำวันไม่สำเร็จ', 'Failed to start daily challenge'));
      setStarting(false);
    }
  };

  const displayDate = new Date(`${todayIso}T00:00:00`).toLocaleDateString(
    language === 'th' ? 'th-TH' : 'en-US',
    { weekday: 'long', month: 'long', day: 'numeric' },
  );

  return (
    <div className="daily-challenge-page animate-fade-in">
      <section className="section">
        <div className="container">
          <div className="daily-challenge-hero glass-heavy">
            <div className="daily-challenge-top">
              <span className="daily-challenge-eyebrow">
                <CalendarDays size={14} /> {t('dailyChallenge.eyebrow')}
              </span>
              <span className="daily-challenge-date">{displayDate}</span>
            </div>

            {loading ? (
              <div className="daily-challenge-loading">{t('common.loading')}</div>
            ) : !challenge ? (
              <div className="daily-challenge-no-challenge">
                <Swords size={48} opacity={0.2} />
                <h2>{t('dailyChallenge.noChallengeTitle')}</h2>
                <p>{t('dailyChallenge.noChallengeHint')}</p>
              </div>
            ) : (
              <>
                <div className="daily-challenge-theme">
                  <span className="daily-challenge-theme-icon">{challenge.theme_icon}</span>
                  <div>
                    <p className="daily-challenge-theme-label">{t('dailyChallenge.todayTheme')}</p>
                    <h2 className="daily-challenge-theme-name">
                      {language === 'th' ? challenge.theme_name_th : challenge.theme_name_en}
                    </h2>
                  </div>
                </div>

                {completed ? (
                  <div className="daily-challenge-completed">
                    <CheckCircle2 size={32} className="daily-challenge-check" />
                    <h3>{t('dailyChallenge.completedTitle')}</h3>
                    <p>{t('dailyChallenge.completedHint')}</p>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="daily-challenge-play-btn"
                    onClick={handlePlay}
                    disabled={starting}
                  >
                    {starting ? <Loader2 size={20} className="animate-spin" /> : <Swords size={20} />}
                    {user ? t('dailyChallenge.playNow') : t('dailyChallenge.loginToPlay')}
                  </button>
                )}
              </>
            )}
          </div>

          {/* Streak display */}
          {user && streak > 0 && (
            <div className="daily-streak-card glass-heavy">
              <Trophy size={20} className="daily-streak-icon" />
              <div>
                <span className="daily-streak-label">{t('dailyChallenge.streakLabel')}</span>
                <strong className="daily-streak-count">{streak} {t('dailyChallenge.streakDays')}</strong>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default DailyChallenge;
