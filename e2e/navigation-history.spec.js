import { expect, test } from '@playwright/test';

const catalog = Array.from({ length: 60 }, (_, index) => ({
  id: index + 1,
  slug: `comedy-${index + 1}`,
  canonical_title: `Comedy ${index + 1}`,
  type: 'anime',
  subtype: 'anime',
  cover_image: '/battle-placeholder.svg',
  is_adult: false,
  avg_score: 85,
  popularity_score: 100 - index,
  status: 'ongoing',
  moods: [{ mood_id: 'funny' }],
}));

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => window.localStorage.setItem('moodtoon-language', 'en'));
  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/canonical_titles?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const slug = params.get('slug');
    if (slug?.startsWith('eq.')) {
      return route.fulfill({ json: [catalog.find((title) => title.slug === slug.slice(3))] });
    }
    const offset = Number(params.get('offset') || 0);
    const limit = Number(params.get('limit') || catalog.length);
    const rows = catalog.slice(offset, offset + limit);
    return route.fulfill({
      json: rows,
      headers: { 'content-range': `${offset}-${offset + rows.length - 1}/${catalog.length}` },
    });
  });
});

async function openResult(page, card) {
  await card.scrollIntoViewIfNeeded();
  const position = await page.evaluate(() => window.scrollY);
  expect(position).toBeGreaterThan(0);
  const href = await card.getAttribute('href');
  await card.click();
  await expect(page).toHaveURL(href);
  await expect(page.locator('main h1')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  return position;
}

test('Back restores Discover search, filters, page, and scroll', async ({ page }) => {
  await page.goto('/discover');
  const searchInput = page.locator('main input[type="search"]');
  await searchInput.fill('Comedy');
  await expect(page).toHaveURL(/q=Comedy/);
  await page.locator('main h1').click();
  const titles = page.locator('.dv2-scope-tabs').getByRole('button', { name: 'Titles', exact: true });
  await titles.click();
  const sort = page.getByRole('combobox', { name: 'Sort discovery results' });
  await sort.selectOption('score');
  const indicator = page.locator('.dv2-pagination-indicator');
  const nextPage = page.getByRole('button', { name: 'Next', exact: true });
  await nextPage.click();
  await expect(page).toHaveURL(/scope=titles&sort=score&page=2/);
  const card = page.locator('.dv2-title-grid a[href="/title/comedy-40"]');
  await expect(card).toBeVisible();
  await nextPage.click();
  await expect(page).toHaveURL(/page=3/);
  await expect(indicator).toHaveText('Page 3 / 3');
  await page.goBack();
  await expect(card).toBeVisible();
  await expect(indicator).toHaveText('Page 2 / 3');
  await page.goBack();
  await expect(indicator).toHaveText('Page 1 / 3');
  await expect(page).toHaveURL(/scope=titles&sort=score$/);
  await page.goForward();
  await expect(indicator).toHaveText('Page 2 / 3');
  const position = await openResult(page, card);
  const detailPosition = await page.evaluate(() => {
    window.scrollTo({ top: 320, behavior: 'instant' });
    return window.scrollY;
  });
  expect(detailPosition).toBeGreaterThan(0);
  await page.goBack();

  await expect(searchInput).toHaveValue('Comedy');
  await expect(searchInput).not.toBeFocused();
  await expect(titles).toHaveAttribute('aria-pressed', 'true');
  await expect(sort).toHaveValue('score');
  await expect(indicator).toHaveText('Page 2 / 3');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);

  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Comedy 40', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(detailPosition);

  await page.goBack();
  await page.reload();
  await expect(card).toBeVisible();
  await expect(indicator).toHaveText('Page 2 / 3');
});

test('Back restores Home recommendations, their page, and scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 740 });
  await page.goto('/');
  const mood = page.locator('.quick-moods').getByRole('button', { name: 'Comedy', exact: true });
  await mood.click();
  await expect(page).toHaveURL(/recommend=1&mood=funny/);
  const results = page.locator('#results-section');
  const sort = results.getByRole('combobox', { name: 'Sort' });
  await sort.selectOption('title');
  await results.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  const indicator = results.locator('.results-page-indicator');
  await expect(indicator).toHaveText('Page 2 / 5');
  const card = results.locator('.title-card').last();
  const href = await card.getAttribute('href');
  const position = await openResult(page, card);
  await page.goBack();

  await expect(mood).toHaveAttribute('aria-pressed', 'true');
  await expect(sort).toHaveValue('title');
  await expect(indicator).toHaveText('Page 2 / 5');
  await expect(card).toHaveAttribute('href', href);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);

  await page.goBack();
  await expect(indicator).toHaveText('Page 1 / 5');
  await page.goForward();
  await expect(indicator).toHaveText('Page 2 / 5');
  await page.reload();
  await expect(mood).toHaveAttribute('aria-pressed', 'true');
  await expect(sort).toHaveValue('title');
  await expect(card).toHaveAttribute('href', href);
  await expect(indicator).toHaveText('Page 2 / 5');
});

test('Battle Browse records each numbered page for Back and Forward', async ({ page }) => {
  const titles = catalog.slice(0, 8).map((title) => ({
    id: title.id, title_en: title.canonical_title, is_adult: false,
  }));
  const decks = Array.from({ length: 26 }, (_, index) => ({
    id: `deck-${index + 1}`,
    deck_label: `Sample Stage ${index + 1}`,
    filters: { type: 'anime' },
    title_ids: titles.map((title) => title.id),
    titles_snapshot: titles,
  }));
  await page.route('**/rest/v1/battle_public_decks?*', (route) => route.fulfill({ json: decks }));
  await page.goto('/battle/browse');
  const indicator = page.locator('.game-page-indicator');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(indicator).toHaveText('Page 1 / 3');
  await next.click();
  await expect(indicator).toHaveText('Page 2 / 3');
  const secondPageUrl = page.url();
  await next.click();
  await expect(indicator).toHaveText('Page 3 / 3');
  await page.goBack();
  await expect(page).toHaveURL(secondPageUrl);
  await expect(indicator).toHaveText('Page 2 / 3');
  await page.goBack();
  await expect(indicator).toHaveText('Page 1 / 3');
  await page.goForward();
  await page.reload();
  await expect(indicator).toHaveText('Page 2 / 3');
});

test('Party room Load more restores the visible batches after Back and reload', async ({ page }) => {
  const rooms = Array.from({ length: 41 }, (_, index) => ({
    id: index + 1,
    room_code: `room-${index + 1}`,
    room_name: `Sample Room ${index + 1}`,
    settings: { modeType: 'quiz' },
    party_room_members: [],
  }));
  await page.route('**/rest/v1/party_rooms?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('offset') || 0);
    const limit = Number(params.get('limit') || rooms.length);
    return route.fulfill({ json: rooms.slice(offset, offset + limit) });
  });
  await page.goto('/party/rooms');
  const cards = page.locator('.prd-card');
  const loadMore = page.getByRole('button', { name: 'Load more', exact: true });
  await expect(cards).toHaveCount(20);
  await loadMore.click();
  await expect(cards).toHaveCount(40);
  await loadMore.click();
  await expect(page).toHaveURL(/page=3/);
  await expect(cards).toHaveCount(41);
  await page.goBack();
  await expect(page).toHaveURL(/page=2/);
  await expect(cards).toHaveCount(40);
  await page.goBack();
  await expect(cards).toHaveCount(20);
  await page.goForward();
  await page.reload();
  await expect(cards).toHaveCount(40);
});
