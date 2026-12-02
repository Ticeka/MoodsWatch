import { expect, test } from '@playwright/test';

const staff = { name_full: 'Étoile Staff', role: 'Director' };
const staffPath = '/title/history-title/staff/%C3%A9toile-staff';
const mainTitle = {
  id: 1,
  slug: 'history-title',
  canonical_title: 'History Title',
  type: 'anime',
  subtype: 'anime',
  cover_image: '/battle-placeholder.svg',
  genres: [{ genre_name: 'Action' }],
  staff: [staff],
  characters: [{ anilist_id: 92, name_full: 'Character Sample', role: 'MAIN' }],
  is_adult: false,
};

const relatedTitles = Array.from({ length: 7 }, (_, index) => ({
  id: index + 2,
  slug: `related-${index + 1}`,
  canonical_title: `Related Title ${index + 1}`,
  type: 'anime',
  subtype: 'anime',
  cover_image: '/battle-placeholder.svg',
  genres: mainTitle.genres,
  is_adult: false,
}));

const themeSongs = [
  ...Array.from({ length: 11 }, (_, index) => ({
    id: index + 1,
    theme_type: 'OP',
    theme_sequence: index + 1,
    song_title: `Opening Theme ${index + 1}`,
  })),
  { id: 12, theme_type: 'ED', theme_sequence: 1, song_title: 'Ending Theme 1' },
];

test.beforeEach(async ({ context, page }) => {
  const catalog = [mainTitle, ...relatedTitles];
  await context.addInitScript(() => window.localStorage.setItem('moodtoon-language', 'en'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await context.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
  await context.route('**/rest/v1/canonical_titles?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const slug = params.get('slug')?.replace(/^eq\./, '');
    return route.fulfill({ json: slug ? catalog.filter((title) => title.slug === slug) : catalog });
  });
  await context.route('**/rest/v1/title_genres?*', (route) => route.fulfill({
    json: relatedTitles.map((title) => ({ canonical_title_id: title.id })),
  }));
  await context.route('**/rest/v1/title_theme_songs?*', (route) => {
    const titleId = new URL(route.request().url()).searchParams.get('canonical_title_id');
    return route.fulfill({ json: titleId === 'eq.1' ? themeSongs : [] });
  });
  await context.route('**/rest/v1/title_staff?*', (route) => route.fulfill({
    json: relatedTitles.map((title) => ({ role: staff.role, canonical_titles: title })),
  }));
});

test('song pages and links to other titles keep browser history', async ({ page }) => {
  await page.goto('/title/history-title');
  const songs = page.locator('.theme-songs-aside-card');
  const next = songs.getByRole('button', { name: 'Next', exact: true });
  const indicator = songs.locator('.song-pager-label');

  await expect(indicator).toHaveText('1 / 3');
  await next.click();
  await expect(page).toHaveURL('/title/history-title?songPage=2');
  await expect(indicator).toHaveText('2 / 3');
  await next.click();
  await expect(page).toHaveURL('/title/history-title?songPage=3');
  await expect(songs.getByText('Opening Theme 11', { exact: true })).toBeVisible();

  await page.goBack();
  await expect(indicator).toHaveText('2 / 3');
  await page.goBack();
  await expect(indicator).toHaveText('1 / 3');
  await page.goForward();
  await expect(indicator).toHaveText('2 / 3');

  await page.locator('.similar-rail a[href="/title/related-1"]').click();
  await expect(page.getByRole('heading', { name: 'Related Title 1', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/title/history-title?songPage=2');
  await expect(songs.getByText('Opening Theme 6', { exact: true })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL('/title/related-1');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL('/title/history-title?songPage=2');
  await page.reload();
  await expect(indicator).toHaveText('2 / 3');

  await songs.getByRole('button', { name: /Ending/ }).click();
  await expect(page).toHaveURL('/title/history-title?songs=ED');
  await expect(songs.getByText('Ending Theme 1', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(indicator).toHaveText('2 / 3');
});

test('person credits keep their own page and return to the original title tab', async ({ page }) => {
  await page.goto('/title/history-title?songPage=2');
  await page.getByRole('tab', { name: /Staff/ }).click();
  const parentUrl = '/title/history-title?songPage=2&cast=staff';
  await expect(page).toHaveURL(parentUrl);
  await page.getByRole('button', { name: /Open staff detail for Étoile Staff/ }).click();
  await expect(page).toHaveURL(staffPath);

  const next = page.getByRole('button', { name: 'Next page', exact: true });
  const relatedCard = page.locator('.person-detail-related-list a[href="/title/related-7"]');
  await next.click();
  await expect(page).toHaveURL(`${staffPath}?page=2`);
  await relatedCard.click();
  await expect(page.getByRole('heading', { name: 'Related Title 7', exact: true })).toBeVisible();
  await page.goBack();
  await expect(relatedCard).toBeVisible();

  await page.getByRole('link', { name: 'Back to title detail', exact: true }).click();
  await expect(page).toHaveURL(parentUrl);
  await expect(page.getByRole('tab', { name: /Staff/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.theme-songs-aside-card .song-pager-label')).toHaveText('2 / 3');
  await page.goForward();
  await expect(page).toHaveURL(staffPath);

  const directPage = await page.context().newPage();
  await directPage.goto(`${staffPath}?page=2`);
  await expect(directPage.locator('.person-detail-related-list a[href="/title/related-7"]')).toBeVisible();
  await directPage.getByRole('link', { name: 'Back to title detail', exact: true }).click();
  await expect(directPage).toHaveURL('/title/history-title');
});

test('the title Back link stays in the app from a direct URL', async ({ page }) => {
  await page.goto('/title/history-title?songPage=3');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL('/discover');
});
