import { expect, test } from '@playwright/test';

const fixtureTitle = {
  id: 101,
  slug: 'discover-sample',
  canonical_title: 'Discover Sample',
  type: 'anime',
  subtype: 'anime',
  cover_image: '/battle-placeholder.svg',
  is_adult: false,
};

const titleResponse = {
  json: [fixtureTitle],
  headers: { 'content-range': '0-0/1' },
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('moodtoon-language', 'en'));
  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
});

test('successful data shows cards and no load errors', async ({ page }) => {
  await page.route('**/rest/v1/canonical_titles?*', (route) => route.fulfill(titleResponse));
  await page.goto('/discover');

  await expect(page.getByRole('heading', { name: 'Discover Sample' })).toBeVisible();
  await expect(page.locator('.dv2-results-count')).toHaveText('1 results');
  await expect(page.locator('.dv2-results [role="alert"]')).toHaveCount(0);
});

test('a failing catalog can be retried without reloading other sections', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let catalogUnavailable = true;
  let postsRequests = 0;
  let unblockRetry;
  const retryResponse = new Promise((resolve) => {
    unblockRetry = resolve;
  });
  await page.route('**/rest/v1/social_posts?*', (route) => {
    postsRequests += 1;
    return route.fulfill({ json: [] });
  });
  await page.route('**/rest/v1/canonical_titles?*', async (route) => {
    if (catalogUnavailable) {
      return route.fulfill({ status: 503, json: { message: 'Datastore temporarily unavailable' } });
    }
    await retryResponse;
    return route.fulfill(titleResponse);
  });
  await page.goto('/discover');

  const results = page.locator('.dv2-results');
  const error = results.getByRole('alert');
  await expect(error).toHaveText(/Failed to load discover catalog/, { timeout: 10_000 });
  await expect(error).toHaveCount(1);
  await expect(results.getByRole('heading', { name: 'Posts', exact: true })).toBeVisible();
  await expect(results.getByText('0 results', { exact: true })).toHaveCount(0);
  expect(postsRequests).toBeGreaterThan(0);
  const initialPostsRequests = postsRequests;

  catalogUnavailable = false;
  try {
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(results.getByRole('status')).toHaveText('Loading results…');
    await expect(results.locator('.dv2-title-skeleton').first()).toBeVisible();
    await expect(error).toHaveCount(0);
  } finally {
    unblockRetry();
  }

  await expect(results.getByRole('heading', { name: 'Discover Sample' })).toBeVisible();
  await expect(results.locator('.dv2-title-skeleton')).toHaveCount(0);
  expect(postsRequests).toBe(initialPostsRequests);
});

test('an offline search has a recovery state and resumes when connectivity returns', async ({ page, context }) => {
  await page.route('**/rest/v1/canonical_titles?*', (route) => route.fulfill(titleResponse));
  await page.goto('/discover');
  await expect(page.getByRole('heading', { name: 'Discover Sample' })).toBeVisible();
  await context.setOffline(true);

  const scopeTabs = page.locator('.dv2-scope-tabs');
  await scopeTabs.getByRole('button', { name: 'Titles', exact: true }).click();
  const results = page.locator('.dv2-results');
  await expect(results.getByRole('alert')).toHaveText(/You’re offline/);
  await expect(results.locator('.dv2-title-skeleton')).toHaveCount(0);

  await context.setOffline(false);
  await expect(results.getByRole('heading', { name: 'Discover Sample' })).toBeVisible();
  await expect(results.getByRole('alert')).toHaveCount(0);
});

test('newest with a mood filter requests one sorted page from Supabase', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const catalogRequests = [];
  const recentlyReleased = { ...fixtureTitle, id: 102, slug: 'recent-release', canonical_title: 'Recent Release', release_year: 2026, start_date: '2026-11-20' };
  const earlierRelease = { ...fixtureTitle, release_year: 2026, start_date: '2026-01-01' };
  await page.route('**/rest/v1/canonical_titles?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    catalogRequests.push(params);
    const rows = params.get('moods_cache') && params.get('order')?.includes('start_date.desc')
      ? [recentlyReleased, earlierRelease] : [earlierRelease];
    return route.fulfill({ json: rows, headers: { 'content-range': `0-${rows.length - 1}/${rows.length}` } });
  });
  await page.goto('/discover');
  await expect(page.getByRole('heading', { name: 'Discover Sample' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sort discovery results' }).selectOption('year');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('button', { name: 'Exceptional Lead', exact: true }).click();

  await expect(page.locator('.dv2-title-grid h3')).toHaveText(['Recent Release', 'Discover Sample']);
  expect(catalogRequests.some((params) => (
    params.get('moods_cache') === 'cs.[{"mood_id":"op-mc"}]'
    && params.get('is_adult') === 'eq.false'
    && params.get('order')?.startsWith('release_year.desc.nullslast,start_date.desc.nullslast,created_at.desc.nullslast')
    && params.get('limit') === '6'
  ))).toBe(true);
  expect(catalogRequests.some((params) => Number(params.get('limit')) >= 1000)).toBe(false);
});

test('a catalog that never replies exits loading and allows a retry', async ({ page }) => {
  await page.clock.install();
  let attempts = 0;
  await page.route('**/rest/v1/canonical_titles?*', () => { attempts += 1; });
  await page.goto('/discover', { waitUntil: 'domcontentloaded' });

  const results = page.locator('.dv2-results');
  await expect(results.locator('.dv2-title-skeleton').first()).toBeVisible();
  const initialAttempts = attempts;
  await page.clock.runFor(11_250);
  await expect.poll(() => attempts).toBeGreaterThan(initialAttempts);
  await page.clock.runFor(10_250);

  await expect(results.getByRole('alert')).toContainText('Failed to load discover catalog');
  await expect(results.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(results.locator('.dv2-title-skeleton')).toHaveCount(0);
});
