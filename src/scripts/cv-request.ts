/**
 * The "Request my CV" form: lazy Turnstile, fetch submit, inline result.
 *
 * Turnstile's script (~60 kB, third-party) is fetched only once the visitor
 * focuses the form or scrolls near it, so no page pays for it up front. The
 * widget uses `interaction-only`, so most visitors never see it at all.
 *
 * The server is the protection; everything here is a convenience. The form
 * is hidden by CSS when scripting is off, and a <noscript> mailto replaces it.
 */

type MessageKey = 'ok' | 'empty' | 'invalid' | 'rate_limited' | 'daily_cap' | 'error' | 'verifying';

interface Turnstile {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  getResponse(widgetId: string): string | undefined;
  reset(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SERVER_CODES = new Set<string>(['ok', 'invalid', 'rate_limited', 'daily_cap', 'error']);
/** How long a submit waits for a token that is still being issued. */
const TOKEN_WAIT_MS = 6000;

let scriptPromise: Promise<Turnstile> | undefined;

function loadTurnstile(): Promise<Turnstile> {
  scriptPromise ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject());
    script.onerror = () => {
      scriptPromise = undefined;
      reject(new Error('turnstile'));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

function currentTheme(): 'light' | 'dark' {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === 'light' || chosen === 'dark') return chosen;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initForm(form: HTMLFormElement): void {
  const email = form.querySelector<HTMLInputElement>('input[name="email"]');
  const honeypot = form.querySelector<HTMLInputElement>('input[name="website"]');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const errorEl = form.querySelector<HTMLElement>('[data-cv-error]');
  const statusEl = form.querySelector<HTMLElement>('[data-cv-status]');
  const widgetEl = form.querySelector<HTMLElement>('[data-cv-widget]');
  if (!email || !honeypot || !button || !errorEl || !statusEl || !widgetEl) return;

  const messages = JSON.parse(form.dataset.messages ?? '{}') as Record<MessageKey, string>;
  const { sitekey = '', endpoint = '', locale = 'en', sendingLabel = '' } = form.dataset;
  const submitLabel = button.textContent ?? '';

  let widgetId: string | undefined;
  let tokenWaiters: Array<(token: string) => void> = [];

  const setError = (key: MessageKey | null) => {
    errorEl.textContent = key ? messages[key] : '';
    errorEl.hidden = key === null;
    if (key === null) email.removeAttribute('aria-invalid');
    else email.setAttribute('aria-invalid', 'true');
  };

  const setStatus = (key: MessageKey | null, tone: 'ok' | 'problem' = 'problem') => {
    statusEl.textContent = key ? messages[key] : '';
    statusEl.dataset.tone = tone;
  };

  const ensureWidget = async (): Promise<void> => {
    if (widgetId !== undefined) return;
    const turnstile = await loadTurnstile();
    if (widgetId !== undefined) return;
    widgetId = turnstile.render(widgetEl, {
      sitekey,
      action: 'cv-request',
      appearance: 'interaction-only',
      size: 'flexible',
      theme: currentTheme(),
      language: locale,
      'refresh-expired': 'auto',
      callback: (token: string) => {
        for (const resolve of tokenWaiters) resolve(token);
        tokenWaiters = [];
      },
    });
  };

  const getToken = async (): Promise<string> => {
    await ensureWidget();
    const turnstile = window.turnstile;
    if (!turnstile || widgetId === undefined) return '';
    const ready = turnstile.getResponse(widgetId);
    if (ready) return ready;
    return new Promise<string>((resolve) => {
      tokenWaiters.push(resolve);
      setTimeout(() => resolve(''), TOKEN_WAIT_MS);
    });
  };

  // Load on intent: first focus, or when the form is about to scroll in.
  const warm = () => {
    ensureWidget().catch(() => {});
  };
  form.addEventListener('focusin', warm, { once: true });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          warm();
        }
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(form);
  }

  email.addEventListener('input', () => {
    if (!errorEl.hidden && email.validity.valid) setError(null);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus(null);

    const value = email.value.trim();
    if (value === '') {
      setError('empty');
      email.focus();
      return;
    }
    if (!email.validity.valid) {
      setError('invalid');
      email.focus();
      return;
    }
    setError(null);

    button.disabled = true;
    button.textContent = sendingLabel;
    try {
      let token = '';
      try {
        token = await getToken();
      } catch {
        setStatus('error');
        return;
      }
      if (!token) {
        setStatus('verifying');
        return;
      }

      let code = 'error';
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: value,
            locale,
            website: honeypot.value,
            turnstileToken: token,
          }),
        });
        const body = (await response.json()) as { code?: unknown };
        if (typeof body.code === 'string' && SERVER_CODES.has(body.code)) code = body.code;
      } catch {
        code = 'error';
      }

      if (code === 'ok') {
        form.reset();
        setStatus('ok', 'ok');
      } else if (code === 'invalid') {
        // Usually the address; a failed Turnstile check is also `invalid`, and
        // the reset below issues a fresh token for the retry.
        setError('invalid');
        email.focus();
      } else {
        setStatus(code as MessageKey);
      }
    } finally {
      // Tokens are single-use: get a fresh one for any next attempt.
      if (window.turnstile && widgetId !== undefined) window.turnstile.reset(widgetId);
      button.disabled = false;
      button.textContent = submitLabel;
    }
  });
}

export function initCvRequest(): void {
  for (const form of document.querySelectorAll<HTMLFormElement>('form[data-cv-form]')) {
    initForm(form);
  }
}
