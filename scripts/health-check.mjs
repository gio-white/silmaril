/**
 * Check a deployed copy of the site from the outside, the way a visitor sees it.
 *
 *   pnpm check:live -- https://silmaril.example.workers.dev
 *   node scripts/health-check.mjs --uptime <url>       home and /it/ only
 *   node scripts/health-check.mjs --list-pages <url>   print the sitemap's pages
 *
 * The full check reads the page list from the live sitemap (never a hardcoded
 * list), so a page added or removed on the site is checked or dropped without
 * touching this file. The sitemap's URLs carry the configured `site`, which may
 * not be the host under test, so only their paths are used.
 *
 * Options:
 *   --local          skip what only Cloudflare applies: response headers from
 *                    _headers and the Italian 404 (`astro preview` serves
 *                    neither). Use against `pnpm preview`; `npx wrangler dev`
 *                    serves both, so it needs no flag.
 *   --no-external    skip the LinkedIn profile check (no outside requests).
 *   --summary <file> also write a Markdown summary, for the alert issue.
 *
 * Exit 0 when everything passes, 1 on any failure, 2 on bad usage. Node
 * built-ins only, so CI runs it without installing dependencies.
 */

import { writeFile } from 'node:fs/promises';

const TIMEOUT_MS = 15_000;
const RETRY_DELAY_MS = 20_000;
const USER_AGENT = 'silmaril-site-health (+https://github.com/gio-white/silmaril)';
const REQUIRED_HEADERS = ['x-content-type-options', 'referrer-policy', 'x-frame-options'];

// ---------------------------------------------------------------- arguments

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const flag = (name) => args.includes(name);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const summaryPath = option('--summary');
const positional = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--summary');
const mode = flag('--uptime') ? 'uptime' : flag('--list-pages') ? 'list' : 'full';
const local = flag('--local');
const external = !flag('--no-external') && !local;

if (positional.length !== 1 || !/^https?:\/\//.test(positional[0])) {
  console.error('Usage: pnpm check:live -- https://<site> [--uptime] [--local] [--no-external]');
  process.exit(2);
}
const base = new URL(positional[0]);
base.pathname = '/';
const url = (path) => new URL(path, base).href;

// ---------------------------------------------------------------- reporting

/** @type {{ group: string, ok: boolean, text: string }[]} */
const results = [];
let group = '';

function section(name) {
  group = name;
  if (mode !== 'list') console.log(`\n${name}`);
}
function pass(text) {
  results.push({ group, ok: true, text });
  console.log(`  ok    ${text}`);
}
function fail(text) {
  results.push({ group, ok: false, text });
  console.log(`  FAIL  ${text}`);
}
function note(text) {
  console.log(`  note  ${text}`);
}

// ---------------------------------------------------------------- requests

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET without following redirects, so a route that suddenly redirects shows up
 * as a finding instead of being hidden. Network errors become status 0.
 */
async function get(target, { redirect = 'manual' } = {}) {
  try {
    const response = await fetch(target, {
      redirect,
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: response.status, headers: response.headers, body: await response.text() };
  } catch (error) {
    const reason =
      error.name === 'TimeoutError'
        ? `no answer in ${TIMEOUT_MS / 1000}s`
        : (error.cause?.code ?? error.cause?.message ?? error.message);
    return { status: 0, headers: new Headers(), body: '', error: `network error (${reason})` };
  }
}

const statusOf = (res) => (res.status === 0 ? res.error : `HTTP ${res.status}`);

/** Retry once after a pause, so a single dropped request is not an outage. */
async function getWithRetry(target, isOk) {
  const first = await get(target);
  if (isOk(first)) return first;
  note(`${new URL(target).pathname} gave ${statusOf(first)}; retrying once`);
  await sleep(RETRY_DELAY_MS);
  return get(target);
}

// ---------------------------------------------------------------- checks

async function checkUptime() {
  section('Uptime');
  for (const path of ['/', '/it/']) {
    const res = await getWithRetry(url(path), (r) => r.status === 200);
    if (res.status === 200) pass(`${path} returns 200`);
    else fail(`${path} returns ${statusOf(res)}, expected 200`);
  }
}

const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
const hreflangs = (xml) =>
  [...xml.matchAll(/<xhtml:link[^>]*hreflang="([^"]+)"[^>]*href="([^"]+)"/g)].map((m) => ({
    lang: m[1],
    path: new URL(m[2]).pathname,
  }));

/** Paths from sitemap-index.xml and the sitemaps it lists, plus their hreflang alternates. */
async function readSitemap() {
  const index = await get(url('/sitemap-index.xml'));
  if (index.status !== 200) {
    fail(`/sitemap-index.xml returns ${statusOf(index)}, expected 200`);
    return { paths: [], alternates: [], reachable: false };
  }
  const paths = new Set();
  const alternates = [];
  for (const sitemapUrl of locs(index.body)) {
    const sitemapPath = new URL(sitemapUrl).pathname;
    const sitemap = await get(url(sitemapPath));
    if (sitemap.status !== 200) {
      fail(`${sitemapPath} returns ${statusOf(sitemap)}, expected 200`);
      continue;
    }
    for (const loc of locs(sitemap.body)) {
      // Plain paths only: the list is passed on to the link checker's command line.
      const path = new URL(loc).pathname;
      if (/^[\w\-./~%]+$/.test(path)) paths.add(path);
      else fail(`sitemap lists an unexpected path: ${JSON.stringify(path)}`);
    }
    alternates.push(...hreflangs(sitemap.body));
  }
  return { paths: [...paths].sort(), alternates, reachable: true };
}

async function checkRoutes() {
  section('Pages listed in the sitemap');
  const { paths, alternates, reachable } = await readSitemap();
  if (!reachable) return new Map();
  const english = paths.filter((p) => !p.startsWith('/it/'));
  const italian = paths.filter((p) => p.startsWith('/it/'));
  if (english.length === 0 || italian.length === 0) {
    fail(`sitemap lists ${english.length} English and ${italian.length} Italian pages`);
  } else {
    pass(`sitemap lists ${english.length} English and ${italian.length} Italian pages`);
  }
  if (!paths.some((p) => /^\/projects\/[^/]+\/$/.test(p))) {
    fail('sitemap lists no project case study (/projects/<slug>/)');
  }

  // Each language's alternate must itself be a listed page: a dropped
  // translation shows up here rather than as a dead hreflang link.
  const missing = [...new Set(alternates.map((a) => a.path))].filter((p) => !paths.includes(p));
  if (missing.length > 0) fail(`hreflang alternates not in the sitemap: ${missing.join(', ')}`);

  /** @type {Map<string, string>} */
  const pages = new Map();
  for (const path of paths) {
    const res = await getWithRetry(url(path), (r) => r.status === 200);
    if (res.status === 200) {
      pages.set(path, res.body);
      pass(`${path}`);
    } else {
      const where = res.headers.get('location');
      fail(`${path} returns ${statusOf(res)}${where ? ` → ${where}` : ''}, expected 200`);
    }
  }
  return pages;
}

async function checkNotFound() {
  section('Not-found pages');
  for (const [path, lang] of [
    ['/nope', 'en'],
    ['/it/nope', 'it'],
  ]) {
    const res = await get(url(path));
    const pageLang = res.body.match(/<html[^>]*\blang="([^"]+)"/)?.[1];
    if (res.status !== 404) {
      fail(`${path} returns ${statusOf(res)}, expected 404`);
    } else if (pageLang === lang) {
      pass(`${path} returns 404 with the ${lang === 'it' ? 'Italian' : 'English'} page`);
    } else if (local && lang === 'it') {
      note(`${path} returns 404 in "${pageLang}"; the Italian 404 is Cloudflare's (--local)`);
    } else {
      fail(`${path} returns 404 but the page is lang="${pageLang}", expected "${lang}"`);
    }
  }
}

async function checkHeaders(homeHtml) {
  section('Security and cache headers');
  if (local) {
    note('skipped: _headers is applied by Cloudflare, not by `astro preview` (--local)');
    return;
  }
  for (const path of ['/', '/it/']) {
    const { headers, status } = await get(url(path));
    if (status !== 200) continue; // already reported by the route check
    const csp = headers.get('content-security-policy') ?? '';
    if (!csp) fail(`${path} has no Content-Security-Policy`);
    else if (!/script-src[^;]*'sha256-/.test(csp)) {
      fail(`${path} CSP script-src has no sha256 hashes (did scripts/csp-hashes.mjs run?)`);
    } else pass(`${path} Content-Security-Policy with sha256 script hashes`);
    const absent = REQUIRED_HEADERS.filter((name) => !headers.has(name));
    if (absent.length > 0) fail(`${path} is missing ${absent.join(', ')}`);
    else pass(`${path} ${REQUIRED_HEADERS.join(', ')}`);
  }

  // Any hashed asset the home page references stands in for all of /_astro/*.
  if (homeHtml === undefined) {
    note('skipped: the home page did not load');
    return;
  }
  const asset = homeHtml?.match(/["'(](\/_astro\/[^"'()\s]+)/)?.[1];
  if (!asset) {
    fail('home page references no /_astro/ asset to check the cache header on');
    return;
  }
  const res = await get(url(asset));
  const cache = res.headers.get('cache-control') ?? '';
  if (res.status !== 200) fail(`${asset} returns ${statusOf(res)}, expected 200`);
  else if (/immutable/.test(cache) && /max-age=31536000/.test(cache)) {
    pass(`${asset} Cache-Control: ${cache}`);
  } else fail(`${asset} Cache-Control is "${cache}", expected max-age=31536000, immutable`);
}

/**
 * LinkedIn answers automated requests with 999 or 403 even for a live profile,
 * so link checkers cannot tell a working profile from a blocked one. lychee
 * skips linkedin.com; this treats 999 and 403 as "reachable, bot-blocked" and
 * fails only on an answer that means the profile is gone (404, 410) or on no
 * answer at all.
 */
async function checkLinkedIn(pages) {
  section('LinkedIn links');
  if (!external) {
    note('skipped (--no-external or --local)');
    return;
  }
  const links = new Set();
  for (const html of pages.values()) {
    for (const m of html.matchAll(/href="(https:\/\/(?:[a-z]+\.)?linkedin\.com\/[^"]+)"/g)) {
      links.add(m[1]);
    }
  }
  if (pages.size === 0) note('skipped: no pages loaded');
  else if (links.size === 0) note('no linkedin.com links on the site');
  for (const link of links) {
    const res = await getWithRetry(link, (r) => r.status !== 0 && r.status < 500);
    if (res.status === 999 || res.status === 403) {
      pass(`${link} answers ${res.status}: LinkedIn blocks bots, counted as reachable`);
    } else if (res.status >= 200 && res.status < 400) pass(`${link} returns ${res.status}`);
    else fail(`${link} returns ${statusOf(res)}`);
  }
}

// ---------------------------------------------------------------- summary

function markdownSummary() {
  const failures = results.filter((r) => !r.ok);
  const title = mode === 'uptime' ? 'Uptime' : 'Routes, 404s, headers and LinkedIn';
  if (failures.length === 0) return `### ${title}\n\nAll ${results.length} checks passed.\n`;
  const lines = failures.map((r) => `- **${r.group}:** ${r.text}`);
  return `### ${title}\n\n${failures.length} of ${results.length} checks failed against ${base.origin}:\n\n${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------- main

if (mode === 'list') {
  const { paths } = await readSitemap();
  for (const path of paths) console.log(url(path));
  process.exit(paths.length > 0 ? 0 : 1);
}

console.log(`Checking ${base.origin}${local ? ' (local: host headers skipped)' : ''}`);
if (mode === 'uptime') {
  await checkUptime();
} else {
  const pages = await checkRoutes();
  await checkNotFound();
  await checkHeaders(pages.get('/'));
  await checkLinkedIn(pages);
}

const failed = results.filter((r) => !r.ok).length;
console.log(
  failed === 0
    ? `\nAll ${results.length} checks passed.`
    : `\n${failed} of ${results.length} checks failed.`,
);
if (summaryPath) await writeFile(summaryPath, markdownSummary());
process.exit(failed === 0 ? 0 : 1);
