import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('moodtoon-language', 'th'));
});

test('mobile search, drawer links and Thai labels work at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/rest/v1/discover_search_events*', (route) => route.fulfill({ status: 201 }));
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('วันนี้อยากเลือกดูอะไรดี?');
  const openMenu = page.getByRole('button', { name: 'เปิดเมนู', exact: true });
  const openSearch = page.getByRole('button', { name: 'ค้นหาทั้งแพลตฟอร์ม', exact: true });
  const drawer = page.getByRole('navigation', { name: 'เมนูมือถือ' });
  await expect(openMenu).toBeInViewport({ ratio: 1 });
  await expect(openSearch).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('navigation', { name: 'เมนูด้านล่าง' }).getByRole('link', { name: 'เข้าสู่ระบบ' })).toBeInViewport({ ratio: 1 });
  await expect(drawer).toHaveCount(0);

  await openSearch.click();
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('textbox', { name: 'ค้นหาทั่วระบบ' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  await openMenu.click();
  const tierList = drawer.getByRole('link', { name: 'เทียร์ลิสต์' });
  await expect(tierList).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(openMenu).toBeFocused();

  await openMenu.click();
  await tierList.click();
  await expect(page).toHaveURL(/\/tierlist(?:[/?]|$)/);
  await expect(drawer).toHaveCount(0);

  await openSearch.click();
  const searchField = palette.getByRole('textbox', { name: 'ค้นหาทั่วระบบ' });
  await expect(searchField).toBeFocused();
  await searchField.fill('แฟนตาซี');
  await searchField.press('Enter');
  await expect(page).toHaveURL((url) => url.pathname === '/discover' && url.searchParams.get('q') === 'แฟนตาซี');
});

test('PromptPay can be opened from the bottom of the mobile drawer', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    window.localStorage.setItem('moodswatch-donate-config', JSON.stringify({
      enabled: true,
      campaignNameTh: 'สนับสนุน MoodsWatch',
    }));
  });
  await page.route('**/rest/v1/donate_config?*', (route) => route.fulfill({
    json: { enabled: true, campaign_name_th: 'สนับสนุน MoodsWatch' },
  }));
  await page.goto('/');
  await page.getByRole('button', { name: 'เปิดเมนู', exact: true }).click();
  const drawer = page.getByRole('navigation', { name: 'เมนูมือถือ' });
  await drawer.getByRole('button', { name: 'โดเนทผ่าน PromptPay' }).click();
  await expect(page.getByRole('dialog', { name: 'สนับสนุน MoodsWatch' })).toBeVisible();
  await expect(drawer).toHaveCount(0);
});

test('mobile support prompt fits at 320px and opens the enabled payment option', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.localStorage.setItem('moodswatch-donate-config', JSON.stringify({
      enabled: true,
      campaignNameTh: 'สนับสนุนผ่าน PromptPay',
    }));
    window.localStorage.setItem('moodswatch-support-config', JSON.stringify({
      kickerTh: 'มุมขอกำลังใจเล็ก ๆ',
      titleTh: 'อยู่เป็นเพื่อนเรามาสักพักแล้ว...',
    }));
  });
  await page.route('**/rest/v1/donate_config?*', (route) => route.fulfill({
    json: { enabled: true, campaign_name_th: 'สนับสนุนผ่าน PromptPay' },
  }));
  await page.goto('/');

  const menu = page.getByRole('button', { name: 'เปิดเมนู', exact: true });
  await menu.focus();
  await page.evaluate(() => window.dispatchEvent(new Event('moodswatch:support-modal-open')));
  const support = page.getByRole('dialog', { name: 'สนับสนุน MoodsWatch' });
  const close = support.getByRole('button', { name: 'ปิดหน้าต่างสนับสนุน' });
  await expect(support).toBeInViewport({ ratio: 1 });
  await expect(support.locator('.coffee-support-kicker')).toHaveCount(0);
  await expect(close).toBeFocused();
  const { width, height } = await close.boundingBox();
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  await support.getByRole('checkbox', { name: 'ไม่แสดงอีกในวันนี้' }).check();
  await close.click();
  await expect(support).toBeHidden();
  await expect(menu).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('moodswatch-support-modal-dismiss-today'))).toBeTruthy();

  await page.evaluate(() => window.dispatchEvent(new Event('moodswatch:support-modal-open')));
  await support.getByRole('button', { name: 'โดเนทผ่าน PromptPay' }).click();
  await expect(support).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'สนับสนุนผ่าน PromptPay' })).toBeVisible();
});

test('the desktop support close button stays reachable with long custom copy', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.localStorage.setItem('moodswatch-support-config', JSON.stringify({
      kickerTh: 'ข้อความเพิ่มเติมจากทีม',
      titleTh: 'ขอบคุณที่ช่วยสนับสนุน',
      bodyTh: 'ทุกการสนับสนุนช่วยให้ทีมพัฒนาเว็บต่อได้ '.repeat(70),
    }));
  });
  await page.goto('/');

  const search = page.locator('.header-cmdk-btn');
  await search.focus();
  await page.evaluate(() => window.dispatchEvent(new Event('moodswatch:support-modal-open')));
  const support = page.getByRole('dialog', { name: 'ขอบคุณที่ช่วยสนับสนุน' });
  await expect(support.locator('.coffee-support-kicker')).toHaveText('ข้อความเพิ่มเติมจากทีม');
  const close = support.getByRole('button', { name: 'ปิดหน้าต่างสนับสนุน' });
  const initialBounds = await close.boundingBox();
  const scrollTop = await support.locator('.coffee-support-content').evaluate((content) => {
    content.scrollTop = content.scrollHeight;
    return content.scrollTop;
  });
  expect(scrollTop).toBeGreaterThan(0);
  expect(await close.boundingBox()).toEqual(initialBounds);
  await page.keyboard.press('Escape');
  await expect(support).toBeHidden();
  await expect(search).toBeFocused();
});

test('desktop search and Discover remain available across header breakpoints', async ({ page }) => {
  await page.goto('/');
  const desktopNav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  const shortcuts = page.getByRole('navigation', { name: 'ทางลัดหน้าแรก' });
  const find = page.getByRole('button', { name: 'ค้นหาเรื่องแนะนำ', exact: true });
  const quickMoods = page.locator('.quick-moods');
  for (const width of [768, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(desktopNav.locator('a[href="/discover"]')).toBeVisible();
    await expect(shortcuts.getByRole('link', { name: 'ไปที่ Discover' })).toHaveAttribute('href', '/discover');
    await expect(shortcuts.getByRole('link', { name: 'เปิดลิสต์ของฉัน' })).toHaveAttribute('href', '/watchlist');
    await expect(page.locator('.header-mobile-search-btn')).toBeHidden();
    await expect(page.locator('.header-cmdk-btn')).toBeInViewport({ ratio: 1 });
    await expect(find).toBeInViewport({ ratio: 1 });
    await expect(quickMoods).toBeVisible();
    const cta = await find.boundingBox();
    expect(cta.y + cta.height).toBeLessThan((await quickMoods.boundingBox()).y);
  }
  await desktopNav.locator('a[href="/discover"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ค้นหาทั้งโลกของ MoodsWatch');
});

test('home finder can be reached and operated with a keyboard on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const start = page.getByRole('button', { name: 'ค้นหาเรื่องแนะนำ', exact: true });
  const finder = page.getByRole('region', { name: 'เลือกสิ่งที่อยากดู' });
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(start).toHaveAttribute('aria-expanded', 'false');
  await expect(finder).toBeHidden();
  await start.press('Enter');

  await expect(start).toHaveAttribute('aria-expanded', 'true');
  await expect(finder).toBeFocused();
  const media = finder.getByRole('group', { name: 'ประเภทสื่อ' });
  const all = media.getByRole('radio', { name: 'ทั้งหมด' });
  const anime = media.getByRole('radio', { name: 'อนิเมะ' });
  const mediaOptions = media.getByRole('radio');
  await expect(mediaOptions).toHaveCount(4);
  const targets = await mediaOptions.evaluateAll((options) => options.map((option) => {
    const { left, right, top, width, height } = option.getBoundingClientRect();
    return { left, right, top, width, height };
  }));
  expect(new Set(targets.map(({ top }) => top)).size).toBe(1);
  expect(targets.every(({ left, right, width, height }) => left >= 0 && right <= 320 && width >= 44 && height >= 44)).toBe(true);
  await all.press('ArrowRight');
  await expect(anime).toBeChecked();
  await expect(anime).toBeFocused();
  await anime.press('ArrowLeft');
  await expect(all).toBeChecked();
  const extraFilters = finder.locator('summary');
  const status = finder.getByRole('combobox', { name: 'สถานะเรื่อง' });
  await expect(status).toBeHidden();
  await extraFilters.press('Enter');
  await expect(status).toBeVisible();
  await status.press('End');
  await expect(status).toHaveValue('ongoing');
  await status.press('Home');
  await expect(status).toHaveValue('');

  await finder.getByRole('button', { name: 'ปิดตัวเลือกแนะนำ' }).press('Enter');
  await expect(finder).toBeHidden();
  await expect(start).toBeFocused();
});

test('mobile home shows trending cards before opening any category filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const titles = [1, 2].map((id) => ({
    id, slug: `trending-${id}`, canonical_title: `Trending title ${id}`, type: 'anime',
    subtype: 'anime', is_adult: false, cover_image: '/battle-placeholder.svg',
  }));
  await page.route('**/rest/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/canonical_titles') ? titles : [],
  }));
  await page.goto('/');
  for (const selector of ['.hero-badge', '.hero-subtitle', '.hero-quick-links', '.quick-moods']) {
    await expect(page.locator(selector)).toBeHidden();
  }
  const bottomNav = page.getByRole('navigation', { name: 'เมนูด้านล่าง' });
  await expect(bottomNav.locator('a[href="/discover"]')).toBeVisible();
  await expect(bottomNav.locator('a[href="/watchlist"]')).toBeVisible();
  const cards = page.locator('.trending-section .title-card');
  await expect(cards).toHaveCount(2);
  const [card, secondCard] = await cards.all();
  await expect(card).toBeVisible();
  await expect(card.locator('.card-title')).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => document.fonts.ready);
  const firstCardBounds = await card.boundingBox();
  const secondCardBounds = await secondCard.boundingBox();
  expect(firstCardBounds.y).toBeLessThan(270);
  expect(secondCardBounds.y).toBeCloseTo(firstCardBounds.y, 0);
  expect(secondCardBounds.x).toBeGreaterThan(firstCardBounds.x + firstCardBounds.width);
  await expect(page.locator('#finder-section')).toBeHidden();
  const save = card.locator('.save-btn');
  const saveTarget = await save.evaluate((button) => Math.min(button.offsetWidth, button.offsetHeight));
  expect(saveTarget).toBeGreaterThanOrEqual(44);

  const sort = page.locator('.trending-section select');
  await expect(sort).toBeHidden();
  const trendingFilters = page.locator('.trending-options summary');
  await expect(trendingFilters).toHaveAccessibleName('เรียงและกรอง');
  await trendingFilters.click();
  await sort.selectOption('score');
  await expect(sort).toHaveValue('score');
});

test('mobile home keeps continue watching progress controls within reach', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('moodtoon-watchlist', JSON.stringify([
    { titleId: 1, status: 'watching', progressEpisode: 2, targetEpisode: 5 },
  ])));
  const title = {
    id: 1, slug: 'continue-title', canonical_title: 'Continue title', type: 'anime',
    subtype: 'anime', episodes: 12, is_adult: false, cover_image: '/battle-placeholder.svg',
  };
  await page.route('**/rest/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/canonical_titles') ? [title] : [],
  }));
  await page.goto('/');

  const section = page.locator('.continue-section');
  const advance = section.getByRole('button', { name: '+1 EP', exact: true });
  const more = section.locator('.continue-mobile-options > summary');
  const setTarget = section.getByRole('button', { name: 'ตั้งเป้าหมาย' });
  await expect(section.getByRole('heading', { name: 'Continue title' })).toBeInViewport({ ratio: 1 });
  await expect(advance).toBeInViewport({ ratio: 1 });
  await expect(more).toHaveAccessibleName('อื่น ๆ');
  await expect(setTarget).toHaveCount(0);
  await expect(section.locator('.continue-copy strong')).toContainText('2 / 12');
  await advance.click();
  await expect(section.locator('.continue-copy strong')).toContainText('3 / 12');
  await more.press('Enter');
  await expect(setTarget).toBeVisible();
  await setTarget.click();
  await expect(section.locator('.continue-target-pill')).toContainText('EP 4');
});

test('mobile Discover starts with two title cards and collapsible filters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const titles = Array.from({ length: 4 }, (_, i) => ({
    id: i + 1, slug: `mock-${i + 1}`, canonical_title: `Discover title ${i + 1}`,
    type: 'anime', subtype: 'anime', is_adult: false, cover_image: '/battle-placeholder.svg',
  }));
  await page.route('**/rest/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/canonical_titles') ? titles : [],
    headers: { 'content-range': '0-3/4' },
  }));
  await page.goto('/discover');

  const toggle = page.locator('.dv2-mobile-filters-toggle');
  const panel = page.locator('.dv2-sidebar-panel');
  const grid = page.locator('.dv2-title-grid').first();
  const cards = grid.locator('.discover-title-card');
  await expect(cards).toHaveCount(4);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  const [first, second] = await cards.evaluateAll((items) => items.slice(0, 2).map((item) => {
    const { x, y, width } = item.getBoundingClientRect();
    return { x, y, width };
  }));
  expect(first.y).toBeLessThan(430);
  expect(first.y).toBeCloseTo(second.y, 0);
  expect(first.x + first.width).toBeLessThan(second.x);
  await expect(page.getByRole('button', { name: 'เทียร์ลิสต์', exact: true })).toBeInViewport({ ratio: 1 });

  await toggle.click();
  await expect(panel).toBeVisible();
  await panel.locator('.dv2-check-row').filter({ hasText: 'อนิเมะ' }).click();
  await expect(panel.getByRole('checkbox', { name: 'อนิเมะ', exact: true })).toBeChecked();
  await toggle.click();
  await expect(panel).toBeHidden();
  await expect(toggle).toContainText('1');
  await toggle.click();
  await expect(panel.getByRole('checkbox', { name: 'อนิเมะ', exact: true })).toBeChecked();
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(panel).toBeVisible();
});

test('all Watchlist tabs fit and open at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
  await page.goto('/watchlist');

  const tablist = page.locator('.watchlist-tabs-nav');
  const tabs = tablist.getByRole('tab');
  await expect(tabs).toHaveCount(3);
  const bounds = await tablist.boundingBox();

  for (const tab of await tabs.all()) {
    const tabBounds = await tab.boundingBox();
    expect(tabBounds.x).toBeGreaterThanOrEqual(bounds.x);
    expect(tabBounds.x + tabBounds.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(tabBounds.height).toBeGreaterThanOrEqual(44);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const panelId = await tab.getAttribute('aria-controls');
    await expect(page.locator(`#${panelId}`)).toBeVisible();
  }
});

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('mobile moods are available by opening the finder', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
    await page.goto('/');
    const finder = page.getByRole('region', { name: 'เลือกสิ่งที่อยากดู' });
    await expect(finder).toBeHidden();
    await page.getByRole('button', { name: 'ค้นหาเรื่องแนะนำ', exact: true }).tap();
    const comedy = finder.getByRole('button', { name: 'ตลก', exact: true });
    await expect(comedy).toBeVisible();
    await comedy.tap();
    await expect(comedy).toHaveAttribute('aria-pressed', 'true');
  });

  test('a horizontal swipe changes routes and leaves one active page', async ({ page }) => {
    await page.goto('/');
    const homeTitle = page.getByRole('heading', { name: 'วันนี้อยากเลือกดูอะไรดี?' });
    await expect(homeTitle).toBeVisible();
    const bounds = await homeTitle.boundingBox();
    const y = Math.round(bounds.y + bounds.height / 2);
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 230, y }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 110, y }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect(page).toHaveURL('/discover');
    await expect(page.getByRole('heading', { name: 'ค้นหาทั้งโลกของ MoodsWatch' })).toBeVisible();
    await expect(homeTitle).toHaveCount(0);
  });
});
