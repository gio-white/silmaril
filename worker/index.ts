/**
 * The Worker entry. It runs only for /api/* (`run_worker_first` in
 * wrangler.toml); every other request is served straight from the static
 * assets in dist/, with public/_headers, the 404 pages and the trailing-slash
 * redirects exactly as before. Lives outside src/ so Astro never bundles it.
 */

import { handleCvRequest, json } from './cv-request';
import type { Env } from './env';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/cv-request') {
      try {
        return await handleCvRequest(request, env);
      } catch (error) {
        // Never a stack trace in the response; the log keeps the message.
        console.error('cv-request: unhandled error', String(error));
        return json('error', 500);
      }
    }

    if (pathname.startsWith('/api/')) return json('invalid', 404);

    // Not reachable with the current run_worker_first patterns; kept so a
    // routing change degrades to the static site rather than an error.
    return env.ASSETS.fetch(request);
  },
};
