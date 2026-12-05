/**
 * Scroll-spy for the axis gutter.
 *
 * This is the one thing on the site that genuinely needs JavaScript. CSS
 * scroll-driven animations can animate an element against its *own* position,
 * but marking a tick elsewhere in the DOM as active requires `timeline-scope`,
 * which is still incomplete even where scroll-driven animation has shipped.
 *
 * Deliberately computed from bounding rects rather than from
 * IntersectionObserver visibility. An observer answers "is this section on
 * screen", which is the wrong question: with tall sections, several are on
 * screen at once. Reading positions against a single reading line answers
 * "which section am I reading", and it is deterministic — the same scroll
 * position lights the same tick whichever way you arrived at it.
 *
 * Three rules keep the lit tick honest:
 *
 * 1. Each target is measured where a jump to it lands: its top minus its
 *    scroll-margin (sections use a negative margin so their heading, not their
 *    top padding, lands under the header). The reading line sits a quarter of
 *    the way down the visible area below the header, so a clicked section is
 *    always past it and the next one never is.
 * 2. Over the last screenful of scroll the reading line slides down to the
 *    bottom edge, so short final sections that can never reach it still get
 *    their turn, in order, before the page stops.
 * 3. A tick that was clicked (or a #hash that was followed) stays current
 *    until the visitor scrolls by hand. Without that, clicking a short section
 *    near the bottom lands on it and lights its neighbour.
 *
 * Cost is trivial — a handful of getBoundingClientRect calls, rAF-throttled,
 * on passive listeners.
 */

const ACTIVE = 'is-current';

/** Where the reading line sits, as a fraction of the viewport below the
 *  header offset. */
const LINE_RATIO = 0.25;

/** Keys that scroll the page; pressing one hands control back to the spy. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

export function initAxis(): void {
  const axis = document.querySelector<HTMLElement>('[data-axis]');
  if (!axis) return;
  const nav = axis;

  const ticks = new Map<string, HTMLElement>();
  for (const tick of nav.querySelectorAll<HTMLElement>('[data-axis-tick]')) {
    const id = tick.dataset.axisTick;
    if (id) ticks.set(id, tick);
  }

  const targets = [...ticks.keys()]
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => el !== null);
  if (targets.length === 0) return;

  // Scroll margins and the root scroll padding come from tokens that scale
  // with the viewport, so they are re-read on resize rather than every frame.
  let margins: number[] = [];
  let padding = 0;
  function measure(): void {
    margins = targets.map((el) => Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
    padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  }

  let pinned: string | undefined;
  let painted: string | undefined;

  function activeId(): string | undefined {
    const view = window.innerHeight;
    const remaining = document.documentElement.scrollHeight - view - window.scrollY;
    const line = padding + (view - padding) * LINE_RATIO;
    // Rule 2: within the last (view - line) pixels of scroll, the line moves
    // down as fast as the page moves up, reaching the bottom edge at the end.
    const reading = Math.max(line, view - Math.max(remaining, 0));

    let active: string | undefined;
    let activeTop = Number.NEGATIVE_INFINITY;
    targets.forEach((el, i) => {
      const top = el.getBoundingClientRect().top - (margins[i] ?? 0);
      // The last target past the line wins. Strictly lower down, though:
      // cards side by side in a grid row share a top, and the first of them
      // is the one being read.
      if (top <= reading + 1 && top > activeTop + 1) {
        active = el.id;
        activeTop = top;
      }
    });
    return active;
  }

  function paint(): void {
    const current = pinned ?? activeId();
    if (current === painted) return;
    painted = current;

    for (const [id, tick] of ticks) {
      const isCurrent = id === current;
      tick.classList.toggle(ACTIVE, isCurrent);
      if (isCurrent) {
        tick.setAttribute('aria-current', 'location');
        // A long index scrolls inside the gutter; keep the lit tick in view
        // without scrolling the page (scrollIntoView would).
        const row = tick.offsetTop - nav.offsetTop;
        if (row < nav.scrollTop || row + tick.offsetHeight > nav.scrollTop + nav.clientHeight) {
          nav.scrollTop = row - nav.clientHeight / 2;
        }
      } else {
        tick.removeAttribute('aria-current');
      }
    }
  }

  let queued = false;
  function schedule(): void {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      paint();
    });
  }

  function pin(id: string | undefined): void {
    pinned = id !== undefined && ticks.has(id) ? id : undefined;
    schedule();
  }

  function release(): void {
    if (pinned === undefined) return;
    pinned = undefined;
    schedule();
  }

  function hashTarget(): string | undefined {
    return decodeURIComponent(window.location.hash.slice(1)) || undefined;
  }

  // Rule 3. The browser does the scrolling (smooth or not, per
  // prefers-reduced-motion in CSS); this only decides which tick is lit.
  nav.addEventListener('click', (event) => {
    const tick = (event.target as Element).closest<HTMLElement>('[data-axis-tick]');
    if (tick) pin(tick.dataset.axisTick);
  });
  window.addEventListener('hashchange', () => pin(hashTarget()));
  window.addEventListener('wheel', release, { passive: true });
  window.addEventListener('touchstart', release, { passive: true });
  window.addEventListener('keydown', (event) => {
    if (SCROLL_KEYS.has(event.key)) release();
  });
  // Dragging the scrollbar: a press anywhere outside the gutter.
  window.addEventListener('pointerdown', (event) => {
    if (!nav.contains(event.target as Node)) release();
  });

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener(
    'resize',
    () => {
      measure();
      schedule();
    },
    { passive: true },
  );

  measure();
  pinned = ticks.has(hashTarget() ?? '') ? hashTarget() : undefined;
  paint();
}

/**
 * Drive the mobile progress rail when CSS scroll-driven animation is missing.
 * The CSS path (animation-timeline: scroll()) is preferred; this is the
 * Firefox / reduced-capability counterpart. Scale rather than height so it
 * stays on the compositor.
 */
export function initAxisRail(): void {
  const fill = document.querySelector<HTMLElement>('[data-axis-rail]');
  if (fill === null) return;
  const rail = fill;

  // Scroll-driven CSS already drives the fill. Under reduced-motion that
  // animation is killed, so we still need JS — setting scaleY from scroll
  // position is a reading, not a motion.
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && window.CSS?.supports('animation-timeline: scroll()')) return;

  function paint(): void {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const progress = max <= 0 ? 0 : Math.min(1, Math.max(0, window.scrollY / max));
    rail.style.transform = `scaleY(${progress})`;
  }

  let queued = false;
  function schedule(): void {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      paint();
    });
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  paint();
}
