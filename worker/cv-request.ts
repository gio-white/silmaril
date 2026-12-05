/**
 * POST /api/cv-request: a visitor asks for Giorgio's CV by typing their email
 * address. Giorgio gets a plain-text email with Reply-To set to the visitor and
 * answers by hand. Nothing is ever sent to the typed address, so the form
 * cannot be used to mail strangers.
 *
 * Checks run cheapest first, and each one rejects before any later one spends
 * a subrequest or a KV operation:
 *
 *   method → content type → Origin → body size → JSON shape → honeypot →
 *   schema → per-IP rate limit → Turnstile → per-address dedupe →
 *   global daily cap → send
 *
 * Every response is JSON with a stable `code`; the page localises the message
 * from the code, so the messages here are generic and never echo input.
 */

import { z } from 'zod';
import type { Env } from './env';

export type Code = 'ok' | 'invalid' | 'rate_limited' | 'daily_cap' | 'error';

const MESSAGES: Record<Code, string> = {
  ok: 'Thanks, the request was sent.',
  invalid: 'The request was not valid.',
  rate_limited: 'Too many requests. Try again in a minute.',
  daily_cap: 'Too many requests today. Try again tomorrow.',
  error: 'Something went wrong. Please email instead.',
};

/** Bigger than any honest request (an email address, a locale and a Turnstile
 *  token come to well under 1 kB), small enough that parsing costs nothing. */
export const MAX_BODY_BYTES = 2048;

const DEDUPE_TTL_SECONDS = 24 * 60 * 60;
/** The counter only needs to outlive its UTC day; two days absorbs clock skew. */
const COUNTER_TTL_SECONDS = 2 * 24 * 60 * 60;
const DEFAULT_DAILY_CAP = 20;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const RESEND_URL = 'https://api.resend.com/emails';
const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * `strictObject` rejects unknown keys, so a client cannot smuggle extra fields
 * through. `website` is the honeypot: a real visitor never sees it.
 */
export const RequestBody = z.strictObject({
  email: z.email().max(254),
  locale: z.enum(['en', 'it']),
  website: z.string().max(200),
  turnstileToken: z.string().min(1).max(2048),
});

export function json(code: Code, status: number, extra: HeadersInit = {}): Response {
  const headers = new Headers(extra);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  // Worker responses do not get public/_headers, which applies to static
  // assets only, so the API sets its own.
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  headers.set('Referrer-Policy', 'no-referrer');
  return new Response(JSON.stringify({ code, message: MESSAGES[code] }), { status, headers });
}

/** `g***@example.org`: enough to match a log line to an email, never the
 *  whole address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Read at most `limit` bytes. Content-Length can be absent (chunked) or
 *  wrong, so the stream itself is the authority. Returns null when over. */
async function readCapped(request: Request, limit: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > limit) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function verifyTurnstile(env: Env, token: string, ip: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) {
    // Fail closed: without a secret nothing can be verified.
    console.error('cv-request: TURNSTILE_SECRET_KEY is not set');
    return false;
  }
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  if (ip) form.set('remoteip', ip);
  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: unknown };
    // Hostname binding is enforced by the widget's hostname list in the
    // Turnstile dashboard, so `success` is the check that matters here.
    return result.success === true;
  } catch (error) {
    console.error('cv-request: Turnstile verification failed', String(error));
    return false;
  }
}

interface Details {
  email: string;
  locale: 'en' | 'it';
  country: string;
  timestamp: string;
}

/** Plain text, and the only user-controlled value in it is the address, which
 *  has already passed `z.email()` (no spaces, no newlines). */
function emailText({ email, locale, country, timestamp }: Details): string {
  return [
    'Someone asked for your CV through the website.',
    '',
    `Requester: ${email}`,
    `Page language: ${locale === 'it' ? 'Italian (it)' : 'English (en)'}`,
    `Time (UTC): ${timestamp}`,
    `Country: ${country || 'unknown'}`,
    '',
    'Reply to this email to answer them directly.',
  ].join('\n');
}

async function sendEmail(env: Env, details: Details, idempotencyKey: string): Promise<boolean> {
  const to = env.CV_REQUEST_TO;
  const from = env.CV_REQUEST_FROM;
  if (!to || !from) {
    console.error('cv-request: CV_REQUEST_TO or CV_REQUEST_FROM is not set');
    return false;
  }
  if (!env.RESEND_API_KEY) {
    // Local dev and preview versions have no key, so they can never email
    // Giorgio by accident.
    console.log(
      `cv-request: would send to ${to} for ${maskEmail(details.email)} (no RESEND_API_KEY)`,
    );
    return true;
  }
  try {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: details.email,
        subject: `CV request (${details.locale})`,
        text: emailText(details),
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`cv-request: Resend answered ${response.status}`);
      return false;
    }
    console.log(`cv-request: sent for ${maskEmail(details.email)}`);
    return true;
  } catch (error) {
    console.error('cv-request: Resend request failed', String(error));
    return false;
  }
}

function isJsonContentType(value: string | null): boolean {
  return (value ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

export async function handleCvRequest(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json('invalid', 405, { Allow: 'POST' });
  if (!isJsonContentType(request.headers.get('Content-Type'))) return json('invalid', 415);

  // Same-origin only. The page and the API always share an origin (the
  // workers.dev host, a preview host or the custom domain), so comparing with
  // the request's own origin needs no allow-list to maintain.
  const origin = request.headers.get('Origin');
  if (origin !== new URL(request.url).origin) return json('invalid', 403);

  const raw = await readCapped(request, MAX_BODY_BYTES);
  if (raw === null) return json('invalid', 413);

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json('invalid', 400);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return json('invalid', 400);
  }

  // Honeypot before anything else that costs: answer exactly as a success
  // would, so a bot learns nothing.
  const website = (data as Record<string, unknown>).website;
  if (typeof website === 'string' && website.trim() !== '') {
    console.log('cv-request: honeypot filled; ignored');
    return json('ok', 200);
  }

  const parsed = RequestBody.safeParse(data);
  if (!parsed.success) return json('invalid', 400);
  const { email, locale, turnstileToken } = parsed.data;

  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  const { success: withinRate } = await env.CV_RATE_LIMITER.limit({ key: ip || 'unknown' });
  if (!withinRate) return json('rate_limited', 429, { 'Retry-After': '60' });

  if (!(await verifyTurnstile(env, turnstileToken, ip))) return json('invalid', 400);

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const hash = await sha256Hex(email.trim().toLowerCase());
  const dedupeKey = `seen:${hash}`;
  const counterKey = `count:${day}`;

  // The same address within 24 hours: Giorgio already has the first request,
  // so answer as a success without sending. Saying "already requested" would
  // let anyone probe which addresses have asked.
  if ((await env.CV_REQUESTS.get(dedupeKey)) !== null) {
    console.log(`cv-request: duplicate within 24 h for ${maskEmail(email)}; not sent`);
    return json('ok', 200);
  }

  const cap = Number.parseInt(env.CV_REQUEST_DAILY_CAP ?? '', 10) || DEFAULT_DAILY_CAP;
  const sentToday = Number.parseInt((await env.CV_REQUESTS.get(counterKey)) ?? '0', 10) || 0;
  if (sentToday >= cap) {
    console.log(`cv-request: daily cap of ${cap} reached`);
    return json('daily_cap', 429, { 'Retry-After': '3600' });
  }

  // Claim the address before sending, so a burst of identical requests does
  // not each send; released again if the send fails, so the visitor can retry.
  await env.CV_REQUESTS.put(dedupeKey, '1', { expirationTtl: DEDUPE_TTL_SECONDS });

  const cf = (request as Request & { cf?: { country?: unknown } }).cf;
  const sent = await sendEmail(
    env,
    {
      email,
      locale,
      country: typeof cf?.country === 'string' ? cf.country : '',
      timestamp: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    },
    `cv-${day}-${hash}`,
  );
  if (!sent) {
    await env.CV_REQUESTS.delete(dedupeKey);
    return json('error', 502);
  }

  // KV is eventually consistent, so the cap can overshoot slightly under a
  // burst. For a ceiling on a personal inbox that is acceptable.
  await env.CV_REQUESTS.put(counterKey, String(sentToday + 1), {
    expirationTtl: COUNTER_TTL_SECONDS,
  });
  return json('ok', 200);
}
