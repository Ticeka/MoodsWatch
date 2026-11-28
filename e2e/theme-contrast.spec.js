import { expect, test } from '@playwright/test';

async function textContrast(locator, pseudo = null) {
  return locator.evaluate((element, pseudoElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const readColor = (value) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data;
    };
    const blend = (foreground, background) => {
      const alpha = foreground[3] / 255;
      return background.map((channel, i) => alpha * foreground[i] + (1 - alpha) * channel);
    };
    const luminance = (rgb) => rgb.reduce((sum, channel, i) => {
      const value = channel / 255;
      const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);

    const backgrounds = [];
    for (let node = element; node; node = node.parentElement) {
      const color = readColor(getComputedStyle(node).backgroundColor);
      backgrounds.unshift(color);
      if (color[3] === 255) break;
    }
    const background = backgrounds.reduce((base, color) => blend(color, base), [255, 255, 255]);
    const style = getComputedStyle(element, pseudoElement);
    const text = readColor(style.color);
    text[3] *= Number(style.opacity);
    const contrastAgainst = (surface) => {
      const a = luminance(blend(text, surface));
      const b = luminance(surface);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const stops = getComputedStyle(element).backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g) || [];
    return Math.min(contrastAgainst(background), ...stops.map((stop) => contrastAgainst(blend(readColor(stop), background))));
  }, pseudo);
}

for (const theme of ['light', 'dark']) {
  test(`search and selected filters remain readable in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('moodtoon-theme', value);
      localStorage.setItem('moodtoon-language', 'th');
    }, theme);
    await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));

    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/discover');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const activeTab = page.locator('.dv2-scope-tab.is-active');
      const search = page.locator('.dv2-searchbox-input');
      const submit = page.locator('.dv2-searchbox-submit');
      await expect(activeTab).toBeVisible();
      await expect.poll(() => textContrast(activeTab)).toBeGreaterThanOrEqual(4.5);
      await expect.poll(() => textContrast(search, '::placeholder')).toBeGreaterThanOrEqual(4.5);
      await expect.poll(() => textContrast(submit)).toBeGreaterThanOrEqual(4.5);
      if (width === 390) {
        const filters = page.locator('.dv2-mobile-filters-toggle');
        await expect.poll(() => textContrast(filters)).toBeGreaterThanOrEqual(4.5);
        await filters.click();
        await expect.poll(() => textContrast(filters)).toBeGreaterThanOrEqual(4.5);
      }
      const moods = page.locator('.dv2-mood-pill');
      await expect(moods.first()).toBeVisible();
      for (const mood of await moods.all()) {
        expect(await textContrast(mood)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test(`home actions and the media picker keep contrast in the ${theme} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript((value) => {
      localStorage.setItem('moodtoon-theme', value);
      localStorage.setItem('moodtoon-language', 'th');
    }, theme);
    await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const find = page.getByRole('button', { name: 'เริ่มค้นหา' });
    const random = page.getByRole('button', { name: 'สุ่มรายการ' });
    await expect.poll(() => textContrast(find)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => textContrast(random)).toBeGreaterThanOrEqual(4.5);
    await expect(random).toHaveCSS('border-top-width', '1px');
    const quickMood = page.locator('.quick-mood-chip').first();
    expect(await textContrast(quickMood)).toBeGreaterThanOrEqual(4.5);
    await quickMood.click();
    await expect(quickMood).toHaveAttribute('aria-pressed', 'true');
    expect(await textContrast(quickMood)).toBeGreaterThanOrEqual(4.5);
    expect(await textContrast(page.locator('.hero-quick-links .quick-link').first())).toBeGreaterThanOrEqual(4.5);
    await find.click();

    const types = page.locator('.finder-media-options label > span');
    await expect(types).toHaveCount(4);
    const fills = await types.evaluateAll((labels) => labels.map((label) => getComputedStyle(label).backgroundColor));
    expect(new Set(fills).size).toBeGreaterThanOrEqual(3);
    for (const label of await types.all()) expect(await textContrast(label)).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('radio', { name: 'มันฮวา', exact: true }).check();
    await expect.poll(() => textContrast(types.last())).toBeGreaterThanOrEqual(4.5);

    const mood = page.locator('.mood-btn').first();
    expect(await textContrast(mood)).toBeGreaterThanOrEqual(4.5);
    await mood.click();
    await expect.poll(() => textContrast(mood)).toBeGreaterThanOrEqual(4.5);

    const extraFilters = page.locator('.finder-extra-filters > summary');
    await extraFilters.click();
    await page.getByRole('combobox', { name: 'สถานะเรื่อง' }).selectOption('completed');
    expect(await textContrast(extraFilters)).toBeGreaterThanOrEqual(4.5);
    expect(await textContrast(extraFilters.locator('.finder-summary-status'))).toBeGreaterThanOrEqual(4.5);
  });
}
