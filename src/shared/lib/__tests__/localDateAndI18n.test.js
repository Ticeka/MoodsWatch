import { describe, expect, it } from 'vitest';
import { toLocalIsoDate } from '@/shared/lib/localDate';
import { createBattleSession } from '@/features/battle/lib/battleStore';
import { translations as EN } from '@/shared/i18n/en';
import { translations as TH } from '@/shared/i18n/th';

describe('localDate & audit regression checks', () => {
  it('formats local calendar YYYY-MM-DD without UTC day-shift', () => {
    // 2026-12-01 01:30 local time (in UTC+7 this is 2026-11-30T18:30Z)
    const earlyMorningLocal = new Date(2026, 11, 1, 1, 30, 0);
    expect(toLocalIsoDate(earlyMorningLocal)).toBe('2026-12-01');
  });

  it('preserves dailyChallengeDate on newly created battle sessions', () => {
    const titles = Array.from({ length: 8 }, (_, idx) => ({
      id: idx + 1,
      canonical_title: `Title ${idx + 1}`,
      type: 'anime',
    }));
    const session = createBattleSession(
      { key: 'daily-test', label: 'Daily Deck', titles, filters: { size: 8 } },
      { dailyChallengeDate: '2026-12-01' }
    );
    expect(session.dailyChallengeDate).toBe('2026-12-01');
    expect(session.titles).toHaveLength(8);
  });

  it('includes all required translation keys in both TH and EN dictionaries', () => {
    expect(TH.auth.forgotPassword).toBeTruthy();
    expect(EN.auth.forgotPassword).toBeTruthy();
    expect(TH.titleDetail.confirmDelete).toBeTruthy();
    expect(EN.titleDetail.confirmDelete).toBeTruthy();
    expect(TH.battle.copiedToClipboard).toBeTruthy();
    expect(EN.battle.copiedToClipboard).toBeTruthy();
    expect(TH.profile.uploadingPhoto).toBeTruthy();
    expect(EN.profile.uploadingPhoto).toBeTruthy();
    expect(TH.profile.hideReplies).toBeTruthy();
    expect(EN.profile.hideReplies).toBeTruthy();
    expect(TH.post.postFailed).toBeTruthy();
    expect(EN.post.postFailed).toBeTruthy();
    expect(TH.admin.daily.loadFailed).toBeTruthy();
    expect(EN.admin.daily.loadFailed).toBeTruthy();
  });
});
