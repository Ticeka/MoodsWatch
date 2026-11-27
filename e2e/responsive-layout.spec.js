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

test('desktop search and Discover remain available across header breakpoints', async ({ page }) => {
  await page.goto('/');
  const desktopNav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  for (const width of [768, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(desktopNav.locator('a[href="/discover"]')).toBeVisible();
    await expect(page.locator('.header-mobile-search-btn')).toBeHidden();
    await expect(page.locator('.header-cmdk-btn')).toBeInViewport({ ratio: 1 });
  }
  await desktopNav.locator('a[href="/discover"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ค้นหาทั้งโลกของ MoodsWatch');
});

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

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
