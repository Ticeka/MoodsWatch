import { test, expect } from '@playwright/test';

const catalog = [{
  id: 1,
  slug: 'comedy-sample',
  canonical_title: 'Comedy Sample',
  type: 'anime',
  subtype: 'anime',
  cover_image: '/battle-placeholder.svg',
  is_adult: false,
  avg_score: 85,
  popularity_score: 100,
  status: 'ongoing',
  moods: [{ mood_id: 'funny' }],
}];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('moodtoon-language', 'th'));
  await page.route('**/rest/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/canonical_titles') ? catalog : [],
  }));
});

async function openFinder(page) {
  await page.getByRole('button', { name: 'ค้นหาเรื่องแนะนำ', exact: true }).click();
  return page.getByRole('region', { name: 'เลือกสิ่งที่อยากดู' });
}

test('home mood shortcuts show recommendations and pass the selection to the finder', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  const quickMoods = page.getByRole('group', { name: 'แนะนำตามอารมณ์' });
  await expect(quickMoods.getByRole('button')).toHaveCount(6);
  await expect(page.getByRole('group', { name: 'แนะนำตามแท็ก 18+' })).toHaveCount(0);
  const comedy = quickMoods.getByRole('button', { name: 'ตลก', exact: true });
  const idleBackground = await comedy.evaluate((button) => getComputedStyle(button).backgroundColor);
  await comedy.hover();
  const hoverBackground = await comedy.evaluate((button) => getComputedStyle(button).backgroundColor);
  expect(hoverBackground).not.toBe(idleBackground);
  await comedy.click();
  await expect(comedy).toHaveAttribute('aria-pressed', 'true');
  await expect(comedy.locator('.quick-mood-check')).toBeVisible();
  await expect(comedy).not.toHaveCSS('background-color', hoverBackground);
  const results = page.getByRole('region', { name: 'คำแนะนำสำหรับคุณ' });
  await expect(results.locator('.title-card')).toContainText('Comedy Sample');
  await expect(results.locator('.results-applied-filter')).toHaveText(['ตลก']);
  await results.getByRole('button', { name: 'ปรับตัวกรอง' }).click();
  const finder = page.getByRole('region', { name: 'เลือกสิ่งที่อยากดู' });
  const comedyFilter = finder.getByRole('button', { name: 'ตลก', exact: true });
  await expect(comedyFilter).toHaveAttribute('aria-pressed', 'true');
  await expect(comedyFilter.locator('.mood-check')).toBeVisible();
  await comedyFilter.click();
  await expect(comedyFilter.locator('.mood-check')).toHaveCount(0);
  await expect(results.locator('.results-applied-filter')).toHaveText(['ตลก']);
});

test('mobile 18+ finder shows the six tags after opening', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => localStorage.setItem('moodtoon-show-adult', 'true'));
  await page.goto('/');

  await expect(page.locator('.quick-moods')).toBeHidden();
  const finder = await openFinder(page);
  const tagButtons = finder.locator('.mood-btn');
  await expect(tagButtons.locator('.mood-name')).toHaveText(['ฮาเร็ม', 'NTR', 'CEO / ออฟฟิศ', 'ต้องห้าม / Taboo', 'Yandere / หมกมุ่น', 'Femdom']);
  await tagButtons.last().click();
  await expect(tagButtons.last()).toHaveAttribute('aria-pressed', 'true');
});

test('mood picker starts small and keeps selected moods visible when collapsed', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const finder = await openFinder(page);
  const moods = finder.locator('.mood-btn');
  await expect(moods).toHaveCount(6);
  for (const index of [0, 1, 2]) {
    await moods.nth(index).click();
    await expect(moods.nth(index)).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(moods.nth(3)).toBeDisabled();
  await moods.nth(1).click();
  await expect(moods.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(moods.nth(3)).toBeEnabled();

  const allMoods = finder.getByRole('button', { name: 'ดูมู้ดทั้งหมด' });
  const bedtime = finder.getByRole('button', { name: 'ก่อนนอน', exact: true });
  await expect(bedtime).toBeHidden();
  await allMoods.click();
  await bedtime.click();
  await finder.getByRole('button', { name: 'แสดงน้อยลง' }).click();
  await expect(moods).toHaveCount(7);
  await expect(bedtime).toHaveAttribute('aria-pressed', 'true');
  await expect(finder.getByRole('status')).toHaveText('เลือกแล้ว 3/3');
  await bedtime.click();
  await expect(moods).toHaveCount(6);
  await expect(allMoods).toBeFocused();
  await expect(page.locator('#results-section')).toHaveCount(0);
});

test('random pick opens from the mobile home and returns focus when closed', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const random = page.getByRole('button', { name: 'สุ่มรายการ' });
  await random.click();

  const dialog = page.getByRole('dialog', { name: 'เรื่องที่สุ่มได้' });
  await expect(dialog.locator('.title-card')).toContainText('Comedy Sample');
  const close = dialog.getByRole('button', { name: 'ปิดหน้าต่างสุ่มเรื่อง' });
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(random).toBeFocused();

  await random.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test.describe('Recommendation — trending section always shows', () => {
  test('trending grid is visible on page load without any selection', async ({ page }) => {
    await page.goto('/');
    // Trending section doesn't need mood selection — it loads immediately
    await expect(page.locator('.results-grid, .loading-grid').first()).toBeVisible({ timeout: 15000 });
  });

  test('title cards link to /title/:slug', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.title-card', { state: 'visible', timeout: 15000 });

    const firstCard = page.locator('.title-card').first();
    const href = await firstCard.getAttribute('href');
    expect(href).toMatch(/^\/title\//);
  });

  test('title card cover image has alt text', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.card-image', { state: 'visible', timeout: 15000 });

    const firstImage = page.locator('.card-image').first();
    const alt = await firstImage.getAttribute('alt');
    expect(alt?.length).toBeGreaterThan(0);
  });

  test('empty trending shelf offers a link to Discover', async ({ page }) => {
    await page.route('**/rest/v1/canonical_titles?*', (route) => route.fulfill({ json: [] }));
    await page.goto('/');
    const trending = page.locator('.trending-section');
    await expect(trending.getByText('ไม่มีเรื่องมาแรงให้แสดงตอนนี้')).toBeVisible();
    await expect(trending.getByRole('link', { name: 'ไปที่ Discover' })).toHaveAttribute('href', '/discover');
  });
});

test.describe('Recommendation — additional filters', () => {
  test('media comes first, status stays in the summary, and clear restores defaults', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    const finder = await openFinder(page);
    const more = finder.locator('summary');
    const media = finder.getByRole('group', { name: 'ประเภทสื่อ' });
    const anime = media.getByRole('radio', { name: 'อนิเมะ' });
    const all = media.getByRole('radio', { name: 'ทั้งหมด' });
    const status = finder.getByRole('combobox', { name: 'สถานะเรื่อง' });
    await expect(all).toBeChecked();
    await expect(status).toBeHidden();
    expect(await finder.evaluate((section) => (
      section.querySelector('.finder-media').getBoundingClientRect().bottom
      < section.querySelector('.mood-section-heading').getBoundingClientRect().top
    ))).toBe(true);
    await anime.check();
    await more.click();
    await status.selectOption('completed');
    const hideSeenLabel = finder.locator('label.hide-seen-toggle');
    const hideSeen = hideSeenLabel.getByRole('checkbox');
    const hideSeenByDefault = await hideSeen.isChecked();
    if (!hideSeenByDefault) await hideSeenLabel.locator('.toggle-label').click();
    const summaryStatus = more.locator('.finder-summary-status');
    await expect(summaryStatus).toHaveText('จบแล้ว · ซ่อนเรื่องที่ดูแล้ว');
    await more.press('Enter');
    await expect(status).toBeHidden();
    await expect(summaryStatus).toHaveText('จบแล้ว · ซ่อนเรื่องที่ดูแล้ว');
    await expect(more.locator('.finder-summary-chevron')).toHaveCSS('transform', 'none');
    expect(await more.evaluate((summary) => summary.scrollWidth <= summary.clientWidth)).toBe(true);
    await more.press('Enter');
    await expect(more.locator('.finder-summary-chevron')).toHaveCSS('transform', 'matrix(-1, 0, 0, -1, 0, 0)');
    await hideSeenLabel.locator('.toggle-label').click();
    await expect(hideSeen).not.toBeChecked();
    await more.click();
    await expect(status).toBeHidden();
    await expect(more).toContainText('จบแล้ว');
    await expect(anime).toBeChecked();
    await more.click();
    await expect(status).toHaveValue('completed');

    await finder.getByRole('button', { name: 'ล้างตัวกรองทั้งหมด' }).click();
    await expect(all).toBeChecked();
    await expect(status).toHaveValue('');
    await expect(hideSeen).toHaveJSProperty('checked', hideSeenByDefault);
    await expect(finder.getByRole('button', { name: 'หาเรื่องที่ใช่' })).toBeFocused();
  });
});

test.describe('Recommendation — result sort', () => {
  test('submitting a media type and mood shows matching recommendations and their sort selector', async ({ page }) => {
    const manga = {
      ...catalog[0], id: 2, slug: 'comedy-manga', canonical_title: 'Comedy Manga', type: 'manga', subtype: 'manga',
    };
    await page.route('**/rest/v1/canonical_titles?*', (route) => route.fulfill({ json: [...catalog, manga] }));
    await page.goto('/');
    const finder = await openFinder(page);
    await finder.getByRole('radio', { name: 'มังงะ' }).check();
    await expect(finder.locator('label[data-type="manga"] .finder-media-check')).toBeVisible();
    await finder.getByRole('button', { name: 'ตลก', exact: true }).click();
    await finder.getByRole('button', { name: 'หาเรื่องที่ใช่', exact: true }).click();

    await expect(finder).toBeHidden();
    const results = page.getByRole('region', { name: 'คำแนะนำสำหรับคุณ' });
    await expect(results).toBeFocused();
    await expect(results.locator('.results-applied-filter')).toHaveText(['มังงะ', 'ตลก']);
    const resultCards = results.locator('.title-card');
    await expect(resultCards).toHaveCount(1);
    await expect(resultCards.first()).toContainText('Comedy Manga');
    const sortSelect = results.getByRole('combobox');
    await sortSelect.selectOption('score');
    await expect(sortSelect).toHaveValue('score');
  });
});

test('home recommendations fill 12-card pages after hiding tracked titles', async ({ page }) => {
  // The eight favorites derived from the watchlist are excluded before ranking.
  const trackedCount = 398;
  const titles = Array.from({ length: trackedCount + 25 }, (_, index) => ({
    ...catalog[0],
    id: index + 1,
    slug: `comedy-${index + 1}`,
    canonical_title: `Comedy ${index + 1}`,
    avg_score: index < trackedCount ? 95 : 70,
  }));
  await page.addInitScript((count) => {
    localStorage.setItem('moodtoon-profile-preferences', JSON.stringify({ prioritizeUnseen: false }));
    localStorage.setItem('moodtoon-watchlist', JSON.stringify(
      Array.from({ length: count }, (_, index) => ({ titleId: index + 1, status: 'planned' }))
    ));
  }, trackedCount);
  await page.route('**/rest/v1/canonical_titles?*', (route) => {
    const limit = new URL(route.request().url()).searchParams.get('limit');
    return route.fulfill({ json: titles.slice(0, Number(limit ?? titles.length)) });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.reload();
  await page.getByRole('group', { name: 'แนะนำตามอารมณ์' }).getByRole('button', { name: 'ตลก', exact: true }).click();

  const results = page.getByRole('region', { name: 'คำแนะนำสำหรับคุณ' });
  const cards = results.locator('.title-card');
  const nextPage = results.getByRole('button', { name: 'ถัดไป', exact: true });
  await expect(results.getByRole('status')).toHaveText('แสดง 12 จาก 25 เรื่อง');
  await expect(cards).toHaveCount(12);
  await expect(cards.first()).toHaveAttribute('href', '/title/comedy-399');

  await nextPage.click();
  await expect(cards.first()).toHaveAttribute('href', '/title/comedy-411');
  await expect(cards).toHaveCount(12);

  await nextPage.click();
  await expect(results.getByRole('status')).toHaveText('แสดง 1 จาก 25 เรื่อง');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute('href', '/title/comedy-423');
  await expect(nextPage).toBeDisabled();
});

test.describe('Recommendation — empty state', () => {
  test('an empty search stays visible and Edit filters returns to the current selection', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const finder = await openFinder(page);
    await finder.locator('summary').click();
    const status = finder.getByRole('combobox', { name: 'สถานะเรื่อง' });
    await status.selectOption('completed');
    await finder.getByRole('button', { name: 'ตลก', exact: true }).click();
    await finder.getByRole('button', { name: 'หาเรื่องที่ใช่', exact: true }).click();

    const results = page.getByRole('region', { name: 'คำแนะนำสำหรับคุณ' });
    await expect(results).toBeFocused();
    await expect(results.getByRole('status')).toHaveText('ไม่พบเรื่องที่ตรง');
    await expect(results.locator('.results-applied-filter')).toHaveText(['ตลก', 'จบแล้ว']);
    await results.getByRole('button', { name: 'ปรับตัวกรอง' }).click();

    await expect(finder).toBeFocused();
    await expect(status).toHaveValue('completed');
    await expect(finder.getByRole('button', { name: 'ตลก', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a failed search announces the error and can retry the same selection', async ({ page }) => {
    let catalogRequests = 0;
    let finishFirstRequest;
    const firstRequest = new Promise((resolve) => { finishFirstRequest = resolve; });
    await page.route('**/rest/v1/canonical_titles?*', async (route) => {
      const order = new URL(route.request().url()).searchParams.get('order');
      if (order === 'id.asc' && ++catalogRequests === 1) {
        await firstRequest;
        await route.fulfill({ status: 400, json: { code: 'TEST_ERROR', message: 'Catalog unavailable' } });
        return;
      }
      await route.fulfill({ json: catalog });
    });

    await page.goto('/');
    const finder = await openFinder(page);
    await finder.getByRole('button', { name: 'ตลก', exact: true }).click();
    await finder.getByRole('button', { name: 'หาเรื่องที่ใช่', exact: true }).click();
    const results = page.getByRole('region', { name: 'คำแนะนำสำหรับคุณ' });
    try {
      await expect(results.getByRole('status')).toHaveText('กำลังหาเรื่องที่ตรง...');
    } finally {
      finishFirstRequest();
    }
    await expect(results.getByRole('alert')).toContainText('โหลดคำแนะนำไม่สำเร็จ');
    await results.getByRole('button', { name: 'ลองใหม่' }).click();
    await expect(results.locator('.title-card')).toContainText('Comedy Sample');
  });

  test('page does not crash on load without supabase data', async ({ page }) => {
    // Supabase may not be available in test env — app should degrade gracefully
    await page.goto('/');
    await expect(page.locator('body')).not.toContainText('Unexpected token');
    await expect(page.locator('body')).not.toContainText('Cannot read properties');
    await expect(page.locator('header')).toBeVisible();
  });
});
