import { expect, test } from '@playwright/test';

const staff = {
  id: '92b9f251-6573-4a4c-b79a-23d37272ce3b',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'staff@example.test',
  app_metadata: { provider: 'email' },
  user_metadata: {},
};

const titles = Array.from({ length: 28 }, (_, index) => {
  const id = index + 1;
  return {
    id,
    canonical_title: `Catalog title ${id}`,
    slug: `catalog-title-${id}`,
    type: id > 25 ? 'manga' : 'anime',
    status: 'finished',
    is_adult: false,
  };
});

test('admin catalog pagination follows Back and the editor returns to the current catalog page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('moodtoon-language', 'en'));
  await page.route('**/auth/v1/user', (route) => route.fulfill({ json: staff }));
  await page.route('**/rest/v1/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: pathname.endsWith('/user_profiles') ? [{ id: staff.id, role: 'editor' }] : [],
    });
  });
  await page.route('**/rest/v1/canonical_titles?*', (route) => {
    const { searchParams } = new URL(route.request().url());
    const id = Number(searchParams.get('id')?.slice(3));
    if (id) return route.fulfill({ json: titles.find((title) => title.id === id) });

    const type = searchParams.get('type')?.slice(3);
    const matches = type ? titles.filter((title) => title.type === type) : titles;
    const offset = Number(searchParams.get('offset') || 0);
    const limit = Number(searchParams.get('limit') || matches.length);
    const rows = matches.slice(offset, offset + limit);
    return route.fulfill({
      json: rows,
      headers: {
        'content-range': `${offset}-${offset + rows.length - 1}/${matches.length}`,
        'access-control-expose-headers': 'content-range',
      },
    });
  });
  await page.goto('/');
  await page.evaluate(async (user) => {
    const { SUPABASE_AUTH_STORAGE_KEY } = await import('/src/shared/lib/supabase.js');
    localStorage.setItem(SUPABASE_AUTH_STORAGE_KEY, JSON.stringify({
      access_token: 'test',
      refresh_token: 'test',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    }));
  }, staff);

  await page.goto('/admin/titles');
  const pagination = page.locator('.admin-pagination');
  const next = pagination.getByRole('button', { name: 'Next', exact: true });
  const typeFilter = page.getByRole('combobox', { name: 'Type', exact: true });
  await typeFilter.selectOption('anime');
  await expect(page.getByText('Catalog title 1', { exact: true })).toBeVisible();
  await next.click();
  await expect(page).toHaveURL(/\/admin\/titles\?page=2$/);
  await expect(page.getByText('Catalog title 11', { exact: true })).toBeVisible();
  await next.click();
  await expect(page).toHaveURL(/\/admin\/titles\?page=3$/);
  await expect(page.getByText('Catalog title 21', { exact: true })).toBeVisible();
  await expect(page.getByText('Catalog title 26', { exact: true })).toHaveCount(0);

  await page.locator('a[href="/admin/titles/21"]').click();
  await expect(page.getByRole('heading', { name: 'Edit Title', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/titles\?page=3$/);
  await expect(typeFilter).toHaveValue('anime');
  await expect(page.getByText('Catalog title 21', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/titles\?page=2$/);
  await expect(page.getByText('Catalog title 11', { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/titles$/);
  await expect(page.getByText('Catalog title 1', { exact: true })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/admin\/titles\?page=2$/);
  await page.reload();
  await expect(page.getByText('Catalog title 11', { exact: true })).toBeVisible();
});
