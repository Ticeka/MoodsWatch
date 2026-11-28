import { expect, test } from '@playwright/test';

const staff = {
  id: '92b9f251-6573-4a4c-b79a-23d37272ce3b', aud: 'authenticated', role: 'authenticated',
  email: 'staff@example.test', app_metadata: { provider: 'email' }, user_metadata: {},
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('moodtoon-language', 'en'));
  await page.route('**/auth/v1/user', (route) => route.fulfill({ json: staff }));
  await page.route('**/rest/v1/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const json = pathname.endsWith('/user_profiles') ? [{ id: staff.id, role: 'editor' }] : [];
    return route.fulfill({ json });
  });
  await page.route('**/functions/v1/**', (route) => route.fulfill({ json: {} }));
  await page.goto('/');
  await page.evaluate(async (user) => {
    const { SUPABASE_AUTH_STORAGE_KEY } = await import('/src/shared/lib/supabase.js');
    localStorage.setItem(SUPABASE_AUTH_STORAGE_KEY, JSON.stringify({
      access_token: 'test', refresh_token: 'test', expires_at: Math.floor(Date.now() / 1000) + 3600, user,
    }));
    localStorage.setItem('admin-pornhwadb-api-key', 'obsolete-test-key');
  }, staff);
});

test('18+ Manhwa imports recent titles with the same Fetch action and server credentials', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const proxyCalls = [];
  const titles = [];
  await page.route('**/functions/v1/pornhwadb-proxy', (route) => {
    proxyCalls.push(route.request().postDataJSON());
    return route.fulfill({ json: {
      data: [{ id: 33, title: 'Example Manhwa', slug: 'example-manhwa', status: 'On Going', genreTags: [], averageRating: null }],
      pagination: { hasMore: false },
    } });
  });
  await page.route('**/rest/v1/canonical_titles?*', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    titles.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { id: 4242 } });
  });

  await page.goto('/admin/fetch');
  await page.getByRole('button', { name: '18+ Manhwa', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('admin-pornhwadb-api-key'))).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole('button', { name: 'Fetch', exact: true }).click();
  await expect(page.getByText('Import complete', { exact: true }).first()).toBeVisible();
  expect(proxyCalls).toEqual([{ page: 1, limit: 25, sort: 'updated_at', order: 'desc' }]);
  expect(titles).toHaveLength(1);
  expect(titles[0]).toMatchObject({ canonical_title: 'Example Manhwa', type: 'manga', subtype: 'manhwa', is_adult: true, avg_score: null });
});

test('18+ Manhwa reports a failed fetch and lets staff try again', async ({ page }) => {
  let calls = 0;
  await page.route('**/functions/v1/pornhwadb-proxy', (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 503, json: { error: 'Set the PORNHWADB_API_KEY server secret' } })
      : route.fulfill({ json: { data: [], pagination: { hasMore: false } } });
  });

  await page.goto('/admin/fetch');
  await page.getByRole('button', { name: '18+ Manhwa', exact: true }).click();
  const fetchButton = page.getByRole('button', { name: 'Fetch', exact: true });
  await fetchButton.click();
  await expect(page.getByText('Import failed', { exact: true })).toBeVisible();
  await expect(page.getByText('Set the PORNHWADB_API_KEY server secret', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Import complete', { exact: true })).toHaveCount(0);

  await fetchButton.click();
  await expect(page.getByText('No titles matched the filters', { exact: true }).first()).toBeVisible();
  expect(calls).toBe(2);
});
