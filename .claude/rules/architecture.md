
# Architecture

Keep this file current. If you change the routing, the content model, or where a kind of file
belongs, update this rule and `docs/architecture.md` in the same commit.

## Shape of the site

A static multi-page site. **The home page is self-contained** — it condenses every section and
stands alone, because it is the URL that gets shared. Dedicated pages exist for depth.

```
/                     home: hero, about, projects, experience, skills, contact
/projects             all projects
/projects/<slug>      case study
/experience           work history and education
/skills               tech stack and certifications
/now                  what Giorgio is focused on (src/content/now/<locale>/now.md)
404                   not-found page; Cloudflare serves the nearest 404.html for unknown paths
#contact              anchor, present on every page — never a route
#cv-request           the "Request my CV" form inside #contact (posts to /api/cv-request)
/api/cv-request       POST only; the one route that runs Worker code (worker/)
```

There is no downloadable CV and no `/cv` page: visitors request it through the form and Giorgio
replies by hand. Do not reintroduce a PDF in `public/`.

Every route also exists under `/it/` (Italian). English has no prefix. Route files are thin
wrappers around `src/views/`; never put page markup in `src/pages/`.

Reserved for later, do not invent a different scheme: `/writing/<slug>`.

## Languages

- Never hardcode interface text in a component: add a key to `src/i18n/en.ts` and the same key to
  `src/i18n/it.ts` (the type makes a missing key an error). Read the locale with
  `toLocale(Astro.currentLocale)` and the strings with `useTranslations(locale)`.
- Internal links go through `localizePath(path, locale)`.
- Content goes in `src/content/<collection>/en/` first, then the Italian draft with the same file
  name in `…/it/`. Certifications are English-only by design.
- Format dates with the helpers in `src/lib/content.ts`, which take the locale.

## The limit pattern

Each content domain has **one** section component that takes an optional `limit`. The home page
passes a limit; the dedicated page does not. There is no separate "summary" component.

```astro
<ProjectList limit={3} />   <!-- home -->
<ProjectList />             <!-- /projects -->
```

The "see all" link renders only when the collection is longer than the limit, so the site reads
as a one-pager while content is thin and promotes itself as content grows. Never hardcode
whether a link is shown.

## Where things go

| Path | Contains |
| --- | --- |
| `src/pages/` | Routes only. Thin — compose layouts and sections, no logic. |
| `src/layouts/` | Page shells: `<head>`, nav, footer, theme script. |
| `src/sections/` | One per content domain, `limit`-aware. Numeric filename prefixes are ordering hints for humans and must never appear in rendered output. |
| `src/components/` | Reusable pieces used by more than one section. |
| `src/content/` | Content collections and their Zod schemas. The single source of truth for all CV data. |
| `src/three/` | `Scene3D` loader plus one folder per scene. |
| `src/styles/` | `tokens.css`, `reset.css`, `type.css`, `motion.css`. Component styles are colocated CSS Modules. |
| `src/scripts/` | The small amount of plain TypeScript shipped to the browser. |
| `scripts/` | Node scripts for the build and for CI (including the live-site health check), never shipped. |
| `worker/` | The Worker for `/api/*` (`run_worker_first` in `wrangler.toml`). Outside `src/` so Astro never bundles it. Every other path stays a static asset. |
| `tests/visual/` | Playwright screenshot tests (`playwright.config.ts` at the root). Baselines in `__screenshots__/` come only from the CI runner. A new route that matters visually gets a line in `PAGES`. |

**`.astro` files stay thin.** Biome's `.astro` support is experimental, so real logic belongs in
`.ts`/`.tsx` where linting is reliable.

## The axis gutter

The left-column axis is an **"on this page" index**: ticks are the current page's sections, never
the site's pages (the header lists those). Each view builds its items with `src/lib/axis.ts` and
passes them to `<AxisGutter slot="axis" items={…} />`; a page too short to need one (`/now`, 404)
leaves the slot empty and the layout drops the column.

- Every tick targets a stable id on the same page. Ids derived from content come from the helpers
  in `src/lib/axis.ts` (`projectAnchor`, `roleAnchor`), used by both the section and the axis.
- Labels are dictionary strings or already-localised content, never hardcoded text.
- `--header-offset` is the shared "top": `scroll-padding-top`, the sticky axis and the
  scroll-spy all read it. Do not add a second header-height value.
- `.shell__axis` must stay stretched to the main column, or the sticky axis scrolls away.

## Content lives in files, not a database

Content collections in `src/content/`, validated by Zod at build time, baked into static HTML.
Nothing is fetched at runtime (the CV request form posts to the Worker but reads nothing back).
Editing content means editing a YAML or Markdown file.

Collections: `roles`, `education`, `projects`, `skills`, `certifications`, `now`; the profile is
the typed module `src/data/profile.ts`.

`/now` is linked from the footer, not the header: the header stays at four items plus Contact so
it fits on one line on a phone.

## The Worker

`worker/index.ts` routes `/api/cv-request` to `worker/cv-request.ts`; any other `/api/*` is a JSON
404. New endpoints follow the same shape: POST + JSON only, same-origin `Origin`, a capped body,
a `z.strictObject` schema, Turnstile, the rate-limit binding, stable JSON `code`s, no stack traces,
no full addresses in logs, and secrets only as Worker secrets (`.dev.vars` locally, never
committed). Binding types are declared by hand in `worker/env.ts`.

If a schema gains a required field, update the placeholder entries too — a build that fails on
missing content is the schema working correctly, not a bug to route around.

## 3D scenes

Every scene loads through `src/three/Scene3D.astro`, which owns capability gating, lazy import,
the poster fallback and pause-when-hidden. **Do not bypass it for a new scene.** The point is
that scene number two inherits the guardrails instead of relitigating them.

Hard rules for any 3D asset:

- glTF only, Draco or meshopt compressed, **300 kB per asset maximum**.
- Never on the critical path. Always behind a static AVIF poster (WebP fallback).
- Never loads under `prefers-reduced-motion: reduce`, or below the 48rem viewport gate.
- Authored posters are SVG in `src/assets/posters/`; `pnpm rasterize` emits the AVIF/WebP
  the page actually serves.
