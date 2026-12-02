import { expect, test } from '@playwright/test';

const owner = {
  id: '26ca7975-56fc-49f7-a201-8006da234b60',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'tierlist-test@example.test',
  user_metadata: { username: 'tierlist_tester' },
};

const template = {
  id: 'tierlist-browse-fixture',
  title: 'Seasonal anime favorites',
  description: 'Rank your favorites from this season.',
  category: 'anime',
  title_ids: [],
  default_rows: [],
  is_public: true,
  has_adult_content: false,
  owner_user_id: owner.id,
  plays: 3,
};

const songTitle = {
  id: 707,
  slug: 'tierlist-song-fixture',
  canonical_title: 'A story with opening music',
  type: 'anime',
  subtype: 'anime',
  is_adult: false,
  cover_image: '/battle-placeholder.svg',
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    localStorage.setItem('moodtoon-language', 'en');
    localStorage.setItem('moodtoon-age-gate', 'false');
  });
  await page.route('**/rest/v1/**', (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname.split('/').at(-1)) {
      case 'tierlist_templates':
        return route.fulfill({ json: [template] });
      case 'title_theme_songs':
        return route.fulfill({ json: [{ canonical_title_id: songTitle.id }] });
      case 'canonical_titles':
        return route.fulfill({ json: [songTitle] });
      default:
        return route.fulfill({ json: [] });
    }
  });
});

test('template browse preserves literal searches and resets them at 320px', async ({ page }) => {
  await page.goto('/tierlist');
  const navigation = page.getByRole('navigation', { name: 'Tier list pages' });
  await expect(navigation.getByRole('link', { name: 'Templates' })).toHaveAttribute('aria-current', 'page');
  const results = page.getByRole('region', { name: 'Explore templates' });
  await expect(results.getByRole('heading', { name: template.title })).toBeVisible();

  const search = results.getByRole('searchbox', { name: 'Search templates' });
  await expect(search).toBeInViewport({ ratio: 1 });
  await search.fill('all');
  await expect(page).toHaveURL(/[?&]q=all(?:&|$)/);
  await expect(results.getByText('No matching templates')).toBeVisible();
  await results.getByRole('button', { name: 'Reset filters' }).click();
  await expect(search).toHaveValue('');
  await expect(results.getByRole('heading', { name: template.title })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('song browse searches the catalog and links to the song board', async ({ page }) => {
  await page.goto('/tierlist');
  await page.getByRole('navigation', { name: 'Tier list pages' }).getByRole('link', { name: 'Opening & ending songs' }).click();
  await expect(page.getByRole('heading', { name: 'Song tier lists', level: 1 })).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search titles' });
  await search.fill('opening');
  const result = page.getByRole('link', { name: /A story with opening music/ });
  await expect(result).toHaveAttribute('href', `/tierlist/songs/${songTitle.slug}`);
  await search.fill('unknown');
  await expect(page.getByText('No titles found')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(result).toBeVisible();
});

test('template pagination records pages for Back, Forward, and reload', async ({ page }) => {
  const templates = Array.from({ length: 21 }, (_, index) => ({
    ...template,
    id: `pagination-template-${index + 1}`,
    title: `Popular template ${index + 1}`,
    plays: 21 - index,
  }));
  await page.route('**/rest/v1/tierlist_templates?*', (route) => route.fulfill({ json: templates }));
  await page.goto('/tierlist');

  const pagination = page.getByRole('navigation', { name: 'Template pages' });
  const pageIndicator = pagination.locator('[aria-current="page"]');
  const next = pagination.getByRole('button', { name: 'Next' });
  await expect(pageIndicator).toHaveText('1 / 3');
  await next.click();
  await expect(page).toHaveURL(/\/tierlist\?page=2$/);
  await expect(pageIndicator).toHaveText('2 / 3');
  await next.click();
  await expect(page).toHaveURL(/\/tierlist\?page=3$/);
  await expect(pageIndicator).toHaveText('3 / 3');

  await page.goBack();
  await expect(pageIndicator).toHaveText('2 / 3');
  await page.goBack();
  await expect(pageIndicator).toHaveText('1 / 3');
  await page.goForward();
  await page.reload();
  await expect(pageIndicator).toHaveText('2 / 3');
});

test('personal tier lists separate rankings and templates, with labeled editing fields', async ({ page }) => {
  await page.route('**/auth/v1/user', (route) => route.fulfill({ json: owner }));
  await page.goto('/tierlist');
  await page.evaluate(async (user) => {
    const { SUPABASE_AUTH_STORAGE_KEY } = await import('/src/shared/lib/supabase.js');
    localStorage.setItem(SUPABASE_AUTH_STORAGE_KEY, JSON.stringify({
      access_token: 'test',
      refresh_token: 'test',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    }));
  }, owner);

  await page.goto('/tierlist/me');
  await expect(page.getByRole('heading', { name: 'My tier lists', level: 1 })).toBeVisible();
  await expect(page.getByText('No rankings yet')).toBeVisible();
  await page.getByRole('group', { name: 'My collection type' }).getByRole('button', { name: 'Templates' }).click();
  const card = page.getByRole('article').filter({ hasText: template.title });
  await card.getByRole('button', { name: 'Edit name and description' }).click();
  await expect(card.getByRole('textbox', { name: 'Template name' })).toBeFocused();
  await expect(card.getByRole('textbox', { name: 'Description' })).toHaveValue(template.description);
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card.getByRole('link', { name: 'Open template' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
