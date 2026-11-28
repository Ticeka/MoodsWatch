import { expect, test } from '@playwright/test';

test('text lists can be built on mobile when the catalog fails', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => localStorage.setItem('moodtoon-language', 'th'));
  await page.route('**/rest/v1/**', (route) => route.fulfill({ status: 400, json: { message: 'Catalog unavailable' } }));
  await page.goto('/tierlist/create');

  await expect(page.getByRole('heading', { name: 'สร้างเทียร์ลิสต์' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('โหลดรายการไม่สำเร็จ');
  const source = page.getByRole('region', { name: 'เลือกแหล่งรายการ' });
  const items = page.getByRole('region', { name: 'เพิ่มรายการ', exact: true });
  const details = page.getByRole('region', { name: 'ตั้งค่าและสร้าง' });
  const create = details.getByRole('button', { name: 'สร้างและจัดอันดับ' });
  await source.getByRole('button', { name: 'ข้อความ', exact: true }).click();
  await expect(create).toBeDisabled();
  await expect(items.getByRole('alert')).toHaveCount(0);
  const input = items.getByRole('textbox', { name: 'ข้อความ', exact: true });
  await input.fill('ท้องฟ้า');
  await items.getByRole('button', { name: 'เพิ่มการ์ด' }).click();
  await expect(input).toBeFocused();
  await expect(details.getByText('เพิ่มอีก 1 รายการเพื่อเริ่มจัดอันดับ')).toBeVisible();

  await source.getByRole('button', { name: 'YouTube' }).click();
  await expect(source.getByRole('button', { name: 'เปลี่ยนแหล่งรายการ' })).toBeVisible();
  await source.getByRole('button', { name: 'ยกเลิก' }).click();
  await expect(source.getByRole('button', { name: 'ข้อความ', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(details.getByRole('button', { name: 'เอา ท้องฟ้า ออก' })).toBeVisible();

  await input.fill('ทะเล');
  await items.getByRole('button', { name: 'เพิ่มการ์ด' }).click();
  await details.getByRole('textbox', { name: 'ชื่อเทมเพลต' }).fill('สถานที่โปรด');
  await expect(create).toBeEnabled();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await create.click();
  await expect(page).toHaveURL(/\/tierlist\/play\//);
});

test('creation search and details placeholders fit the visible input area', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('moodtoon-language', 'en'));
  const catalog = [{
    id: 1, slug: 'sample-story', canonical_title: 'Sample Story', type: 'anime', subtype: 'anime', is_adult: false,
  }];
  await page.route('**/rest/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/canonical_titles') ? catalog : [],
  }));
  await page.goto('/tierlist/create');
  const search = page.getByRole('textbox', { name: 'Search titles' });
  const name = page.getByRole('textbox', { name: 'Template name' });

  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    for (const input of [search, name]) {
      await expect(input).toBeVisible();
      await expect.poll(() => input.evaluate((element) => {
        const style = getComputedStyle(element);
        const canvas = document.createElement('canvas').getContext('2d');
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const contentWidth = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return canvas.measureText(element.placeholder).width <= contentWidth;
      })).toBe(true);
    }
  }
});
