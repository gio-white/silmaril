import { defineConfig } from '@playwright/test';

/**
 * Visual regression tests: full-page screenshots of the built site, compared
 * against baselines committed in tests/visual/__screenshots__/.
 *
 * Baselines are generated on the GitHub Actions runner, never on a laptop:
 * font rasterisation differs between machines, so a baseline from macOS would
 * fail on Linux for reasons that have nothing to do with the layout. See the
 * "Visual tests" section of the README for how to regenerate them.
 *
 * Serves dist/ with `astro preview`, so run `pnpm build` first.
 */
// astro preview's default port, so an already running `pnpm preview` is reused
// locally (astro refuses to start a second preview server for the same root).
const PORT = 4321;

export default defineConfig({
  testDir: 'tests/visual',
  // The platform is part of the path so a baseline written on another OS
  // shows up as a new file instead of silently replacing the CI one.
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{projectName}/{arg}{ext}',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  expect: {
    toHaveScreenshot: {
      // Absorbs antialiasing noise, nothing more: 0.1% of a full page. A
      // one-pixel shift of any block moves everything below it, which is far
      // above this.
      maxDiffPixelRatio: 0.001,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The site honours reduced motion everywhere: no scroll-driven reveals,
    // and the WebGL hero never loads, so the static poster is what gets shot.
    reducedMotion: 'reduce',
    browserName: 'chromium',
  },
  projects: [
    {
      name: 'desktop',
      use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    },
    {
      name: 'phone',
      // A touch device, so `pointer: coarse` styles (44px targets) are covered.
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `pnpm exec astro preview --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    // Astro 7 moves `astro preview` to the background when it detects a coding
    // agent, which Playwright reads as the server exiting. This is the variable
    // astro sets for its own background child; it keeps the server in the
    // foreground where Playwright can manage it.
    env: { ASTRO_PREVIEW_BACKGROUND: '1' },
  },
});
