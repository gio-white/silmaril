import { expect, type Page, test } from '@playwright/test';

/**
 * One full-page screenshot per page, theme and viewport (the viewports are the
 * projects in playwright.config.ts). A failure means the page looks different
 * from its committed baseline: either a regression, or an intended change
 * whose baselines need regenerating.
 */

const PAGES = [
  { name: 'home', path: '/' },
  { name: 'experience', path: '/experience/' },
  { name: 'skills', path: '/skills/' },
  { name: 'projects', path: '/projects/' },
  { name: 'project-lakehouse-cost-lens', path: '/projects/lakehouse-cost-lens/' },
  { name: 'it-home', path: '/it/' },
  { name: '404', path: '/this-page-does-not-exist/' },
] as const;

const THEMES = ['light', 'dark'] as const;

/** Make the page deterministic before it is shot. */
async function settle(page: Page): Promise<void> {
  // Lazy images below the fold would otherwise be blank in a full-page shot.
  await page.evaluate(async () => {
    const images = Array.from(document.images);
    for (const img of images) img.loading = 'eager';
    await Promise.all(images.map((img) => img.decode().catch(() => undefined)));
    await document.fonts.ready;
  });
}

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test.beforeEach(async ({ page, baseURL }) => {
      // Compare the site, not third parties: anything not served by the local
      // preview (Cloudflare Turnstile once the CV form scrolls into view, for
      // example) is aborted, so its timing and markup cannot change a shot.
      const origin = new URL(baseURL ?? '').origin;
      await page.route(
        (url) => url.origin !== origin && url.protocol.startsWith('http'),
        (route) => route.abort(),
      );

      // The same key the theme toggle writes; the inline head script reads it
      // before first paint.
      await page.addInitScript((choice) => {
        localStorage.setItem('theme', choice);
      }, theme);
    });

    for (const { name, path } of PAGES) {
      test(`${name}`, async ({ page }) => {
        const response = await page.goto(path, { waitUntil: 'load' });
        expect(response?.status()).toBe(name === '404' ? 404 : 200);
        await settle(page);

        await expect(page).toHaveScreenshot(`${name}-${theme}.png`, {
          fullPage: true,
          // The copyright year comes from the build date.
          mask: [page.locator('.footer__meta')],
        });
      });
    }
  });
}
