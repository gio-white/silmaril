/**
 * Public configuration for the "Request my CV" form.
 *
 * The Turnstile site key is public by design (it is in every page's HTML), so
 * it lives in the repo. The matching secret is a Worker secret and never does.
 *
 * A `PUBLIC_TURNSTILE_SITE_KEY` build variable overrides the committed key,
 * which is how local runs use Cloudflare's test key once the real one is here.
 */

/** Cloudflare's documented test site key: always passes, never shows a
 *  challenge, and only verifies against the matching test secret. */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

// PLACEHOLDER: replace with the real Turnstile site key before launch (README,
// "CV requests"). With the test key, production verification always fails.
const committedSiteKey = TURNSTILE_TEST_SITE_KEY;

export const turnstileSiteKey: string =
  import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || committedSiteKey;

export const cvRequestEndpoint = '/api/cv-request';
