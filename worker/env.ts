/**
 * Bindings and variables the Worker receives (see wrangler.toml).
 *
 * The binding types are declared by hand, only as far as this Worker uses
 * them, rather than pulling in @cloudflare/workers-types: the project's
 * tsconfig includes the DOM library for the site, and the two sets of globals
 * conflict.
 */

export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: Fetcher;
  /** Dedupe hashes (`seen:<sha256>`) and the daily counter (`count:<date>`). */
  CV_REQUESTS: KVNamespace;
  CV_RATE_LIMITER: RateLimit;
  /** Where requests are delivered: Giorgio's own address. */
  CV_REQUEST_TO: string;
  /** Sender. Resend's shared `onboarding@resend.dev` until there is a domain. */
  CV_REQUEST_FROM: string;
  /** Emails per UTC day, across all visitors. */
  CV_REQUEST_DAILY_CAP?: string;
  /** Secret. Absent locally and on previews: the Worker logs instead of sending. */
  RESEND_API_KEY?: string;
  /** Secret. Absent means every request fails verification (fail closed). */
  TURNSTILE_SECRET_KEY?: string;
}
