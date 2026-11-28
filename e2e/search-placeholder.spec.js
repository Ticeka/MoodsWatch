import { expect, test } from '@playwright/test';

async function expectPlaceholderToFit(input) {
  await expect(input).toBeVisible();
  await expect.poll(() => input.evaluate((element) => {
    const style = getComputedStyle(element);
    const placeholderStyle = getComputedStyle(element, '::placeholder');
    const canvas = document.createElement('canvas').getContext('2d');
    canvas.font = [
      placeholderStyle.fontWeight || style.fontWeight,
      placeholderStyle.fontSize || style.fontSize,
      placeholderStyle.fontFamily || style.fontFamily,
    ].join(' ');
    const availableWidth = element.getBoundingClientRect().width
      - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    return availableWidth - canvas.measureText(element.placeholder).width;
  })).toBeGreaterThanOrEqual(0);
}

for (const language of ['th', 'en']) {
  test(`search placeholders fit and clear controls stay on one row in ${language}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('moodtoon-language', value), language);
    await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await page.evaluate(() => document.fonts.ready);

    for (const width of [768, 1024, 1100, 1199, 1200, 1280, 1400, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expectPlaceholderToFit(page.locator('#header-global-search'));
    }

    await page.setViewportSize({ width: 320, height: 640 });
    await page.locator('.mobile-menu-btn').click();
    await expectPlaceholderToFit(page.locator('#drawer-global-search'));
    await page.keyboard.press('Escape');

    await page.locator('.header-mobile-search-btn').click();
    await expectPlaceholderToFit(page.locator('.cmd-palette-input'));
    await page.keyboard.press('Escape');

    await page.goto('/discover');
    const discover = page.locator('#dv2-search');
    await expectPlaceholderToFit(discover);
    await discover.fill('Test');
    await expect(page.locator('.dv2-searchbox')).toHaveJSProperty('scrollWidth', await page.locator('.dv2-searchbox').evaluate((element) => element.clientWidth));

    const [clear, submit] = await Promise.all([
      page.locator('.dv2-searchbox-clear').boundingBox(),
      page.locator('.dv2-searchbox-submit').boundingBox(),
    ]);
    expect(clear.x + clear.width).toBeLessThanOrEqual(submit.x);
    expect(Math.abs(clear.y + clear.height / 2 - (submit.y + submit.height / 2))).toBeLessThan(1);
  });
}
