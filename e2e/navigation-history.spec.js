import { expect, test } from '@playwright/test';

const catalog = Array.from({ length: 40 }, (_, index) => ({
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
  await page.getByRole('button', { name: 'Next', exact: true }).click();

  const indicator = page.locator('.dv2-pagination-indicator');
  await expect(indicator).toHaveText('Page 2 / 2');
  const card = page.locator('.dv2-title-grid a[href="/title/comedy-40"]');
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
  await expect(indicator).toHaveText('Page 2 / 2');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);

  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Comedy 40', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(detailPosition);
});

test('Back restores Home recommendations, their page, and scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 740 });
  await page.goto('/');
  const mood = page.locator('.quick-moods').getByRole('button', { name: 'Comedy', exact: true });
  await mood.click();
  const results = page.locator('#results-section');
  const sort = results.getByRole('combobox', { name: 'Sort' });
  await sort.selectOption('title');
  await results.getByRole('button', { name: 'Next', exact: true }).click();
  const indicator = results.locator('.results-page-indicator');
  await expect(indicator).toHaveText('Page 2 / 4');
  const card = results.locator('.title-card').last();
  const href = await card.getAttribute('href');
  const position = await openResult(page, card);
  await page.goBack();

  await expect(mood).toHaveAttribute('aria-pressed', 'true');
  await expect(sort).toHaveValue('title');
  await expect(indicator).toHaveText('Page 2 / 4');
  await expect(card).toHaveAttribute('href', href);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);
});
