import { expect, test } from '@playwright/test';

function luminance(rgb: string) {
  const channels = rgb.match(/[\d.]+/g)?.slice(0, 3).map(channel => {
    const value = Number(channel) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  if (!channels || channels.length !== 3) throw new Error(`Expected an RGB color, got ${rgb}`);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

test('public and private pages share readable light and dark themes', async ({ page }) => {
  const renderedContrast = (selector: string, foreground = 'color', background?: string) =>
    page.locator(selector).first().evaluate((element, args) => {
      const style = getComputedStyle(element);
      if (args.background) return [style.getPropertyValue(args.foreground),
        getComputedStyle(document.querySelector(args.background)!).backgroundColor];
      let surface: Element | null = element;
      while (surface) {
        const fill = getComputedStyle(surface).backgroundColor;
        if (fill !== 'rgba(0, 0, 0, 0)' && fill !== 'transparent') return [style.getPropertyValue(args.foreground), fill];
        surface = surface.parentElement;
      }
      throw new Error('No background to measure');
    }, { foreground, background }).then(([color, fill]) => {
      const values = [luminance(color), luminance(fill)].sort((a, b) => b - a);
      return (values[0] + 0.05) / (values[1] + 0.05);
    });

  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');
    if (theme === 'dark') await page.getByRole('button', { name: '다크 모드' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('heading', { name: 'cw_b_site', exact: true })).toBeVisible();
    for (const selector of ['.hero h1', '.hero-date', '.hero .primary', '.section-head .text-link', '.side-nav [aria-current="page"]']) {
      expect(await renderedContrast(selector), `${theme} ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(await renderedContrast('.side-nav [aria-current="page"]', 'border-inline-start-color'), theme).toBeGreaterThanOrEqual(3);

    await page.goto('/app/new?kind=memo');
    await expect(page.getByRole('textbox', { name: '본문' })).toBeVisible();
    expect(await renderedContrast('textarea.editor-body', 'border-top-color'), theme).toBeGreaterThanOrEqual(3);
    await page.getByRole('textbox', { name: '본문' }).focus();
    expect(await renderedContrast('textarea.editor-body', 'outline-color', 'body'), theme).toBeGreaterThanOrEqual(3);

    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('heading', { name: '공개 기록' })).toBeVisible();
    expect(await renderedContrast('.public-heading h1'), theme).toBeGreaterThanOrEqual(4.5);
    expect(await renderedContrast('.tabs [aria-pressed=true]'), theme).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Noto Sans KR Variable');
  }
});
