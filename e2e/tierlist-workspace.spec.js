import { expect, test } from '@playwright/test';

const customItems = [
  { id: -101, title: 'Indigo cover', entityType: 'title', imageUrl: '/battle-placeholder.svg' },
  { id: -102, title: 'Coral cover', entityType: 'title', imageUrl: '/battle-placeholder.svg' },
];
const rows = [
  { id: 'tier-s', label: 'S', color: '#ffabb8', titleIds: [] },
  { id: 'tier-a', label: 'A', color: '#ffd094', titleIds: [] },
];
const library = {
  templates: [{
    id: 'workspace-template',
    title: 'Weekend favorites',
    customItems,
    titleIds: [-101, -102],
    defaultRows: ['S', 'A'],
    isPublic: false,
  }],
  lists: [{
    id: 'workspace-ranking',
    title: 'My weekend ranking',
    rows,
    poolTitleIds: [-101, -102],
    customItems,
  }],
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((initialLibrary) => {
    localStorage.setItem('moodtoon-language', 'en');
    const key = 'moodtoon-tierlist-v3';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(initialLibrary));
  }, library);
  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
});

test('a template opens a ranking directly and the editor supports pointer drag and presentation', async ({ page }) => {
  await page.goto('/tierlist/template/workspace-template');
  await expect(page.getByRole('heading', { level: 1, name: 'Weekend favorites' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play with friends' })).toHaveAttribute('href', '/party');
  await page.getByRole('button', { name: 'Play This Template' }).click();
  await expect(page).toHaveURL(/\/tierlist\/play\//);

  const editor = page.locator('.tiermaker-editor');
  const item = editor.getByRole('button', { name: 'Indigo cover' });
  const firstTier = editor.locator('.tiermaker-row').first();
  const from = await item.boundingBox();
  const to = await firstTier.locator('.tiermaker-dropzone').boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const firstStep = from.x > to.x ? -14 : 14;
  await page.mouse.move(from.x + from.width / 2 + firstStep, from.y + from.height / 2);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(firstTier.getByRole('button', { name: 'Indigo cover' })).toBeVisible();

  await editor.getByText('Tools', { exact: true }).click();
  const imageDownload = page.waitForEvent('download');
  await editor.getByRole('button', { name: 'Download image' }).click();
  expect((await imageDownload).suggestedFilename()).toBe('weekend-favorites.png');

  await editor.getByRole('button', { name: 'Present', exact: true }).click();
  const exit = editor.getByRole('button', { name: 'Exit presentation' });
  await expect(exit).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(exit).toHaveCount(0);
});

test.describe('narrow touch layout', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 680 } });

  test('items can be assigned by tap, moved by keyboard, and saved across reload', async ({ page }) => {
    await page.goto('/tierlist/play/workspace-ranking');
    const editor = page.locator('.tiermaker-editor');
    const tools = editor.getByText('Tools', { exact: true });
    await tools.tap();
    await expect(editor.getByRole('textbox', { name: 'Tier list name' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await tools.tap();
    const search = editor.getByRole('searchbox', { name: 'Search unranked items' });
    await search.fill('Indigo');
    await expect(editor.getByRole('button', { name: 'Coral cover' })).toHaveCount(0);
    await editor.getByRole('button', { name: 'Indigo cover' }).tap();
    const destination = editor.getByRole('combobox', { name: 'Move to tier' });
    await destination.selectOption({ label: 'S' });
    await editor.getByRole('button', { name: 'Move', exact: true }).tap();

    const firstTier = editor.locator('.tiermaker-row[data-row-id="tier-s"]');
    const secondTier = editor.locator('.tiermaker-row[data-row-id="tier-a"]');
    const rankedItem = firstTier.getByRole('button', { name: 'Indigo cover' });
    await expect(rankedItem).toBeVisible();
    await editor.getByRole('button', { name: 'Clear selection' }).click();
    await rankedItem.press('Enter');
    await expect(destination).toBeFocused();
    await destination.selectOption({ label: 'A' });
    await editor.getByRole('button', { name: 'Move', exact: true }).press('Enter');
    await expect(secondTier.getByRole('button', { name: 'Indigo cover' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await editor.getByRole('button', { name: 'Save ranking' }).click();
    await expect(editor.locator('.tiermaker-toolbar-status')).toHaveText('Latest changes are saved');
    await page.reload();
    await expect(secondTier.getByRole('button', { name: 'Indigo cover' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign in to publish' }).click();
    await expect(page).toHaveURL('/login');
    const savedVisibility = await page.evaluate(() => JSON.parse(localStorage.getItem('moodtoon-tierlist-v3'))
      .lists.find((list) => list.id === 'workspace-ranking')?.isPublic);
    expect(savedVisibility).toBe(false);
  });
});
