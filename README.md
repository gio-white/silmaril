# Giorgio Bianchini — personal site

A static personal website and CV for a Data & AI engineer, in English and Italian. Astro,
near-zero JavaScript, light and dark themes, and a lazy-loaded three.js hero.

## Quick start

Requires Node `>=22.19.0` (see `.nvmrc`) and pnpm.

```bash
pnpm install
pnpm dev
```

## Commands

| Command | Does |
| --- | --- |
| `pnpm dev` | Dev server |
| `pnpm build` | Production build to `dist/`, then the Italian 404 move, CSP hashes and size budgets |
| `pnpm preview` | Serve the built output |
| `pnpm lint` | Biome, no writes |
| `pnpm format` | Biome with `--write` |
| `pnpm check` | Biome + `astro check` — must pass before any change is done |
| `pnpm check:budgets` | Gzip/size budgets against `dist/` (also runs at the end of `pnpm build`) |
| `pnpm check:launch` | Fails while `PLACEHOLDER` or `example.com` remain; must pass before go-live |
| `pnpm check:live -- <url>` | Checks a deployed site from outside: every sitemap page in both languages, both 404s, security and cache headers, the LinkedIn link. Add `--local` against `pnpm preview`, which does not apply `_headers` or the Italian 404 |
| `pnpm check:translations` | Lists content not yet translated to Italian (warning only) |
| `pnpm check:freshness` | Warns about a `/now` page older than 90 days and certifications expiring within 60 days (warning only) |
| `pnpm cv:pdf` | Prints `/cv` and `/it/cv` to `public/cv.pdf` and `cv-it.pdf` (needs a build and Chrome) |
| `pnpm rasterize` | Renders the authored SVGs to the posters, share card, favicon and sample cover |

pnpm is enforced. `npm install` and `yarn` are rejected by a preinstall guard.

## Editing content

All content lives in `src/content/` as YAML and Markdown, validated by Zod at build time, with one
folder per language (`en/`, then the Italian draft with the same file name in `it/`). Your name,
role and contact details are in `src/data/profile.ts`. There is no database and no CMS: edit a
file, open a pull request, and Cloudflare rebuilds the site after the merge.

After changing content, run `pnpm build && pnpm cv:pdf` so the downloadable CVs match the site.

If you are filling the site in for the first time, [`docs/content-intake.md`](docs/content-intake.md)
is a template listing everything it needs.

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — how the site fits together
- [`docs/design-system.md`](docs/design-system.md) — palette, type, motion, and the reasoning
- [`docs/decisions.md`](docs/decisions.md) — why things are the way they are, and what was rejected
- [`docs/content-intake.md`](docs/content-intake.md) — content template
- [`CHANGELOG.md`](CHANGELOG.md) — what changed and why

Agent instructions live in [`CLAUDE.md`](CLAUDE.md), with longer rule sets in `.claude/rules/`.
The phased roadmap is [`docs/plan-of-action.md`](docs/plan-of-action.md).

## Deployment

Cloudflare Workers with static assets, free tier: Cloudflare serves the built `dist/` folder from
its edge, with no server code. Repo-side config is `wrangler.toml` plus `public/_headers`.

### How a change ships

1. Work happens on a branch, one pull request per change.
2. GitHub Actions (`.github/workflows/ci.yml`) runs `pnpm check`, `pnpm build` with the size
   budgets, an internal link check on `dist/`, and Lighthouse CI (thresholds in
   `lighthouserc.json`).
3. Cloudflare Workers Builds builds the same branch and uploads it as a preview version with its
   own URL on `*.workers.dev`. Previews are public.
4. Giorgio reviews the preview and merges. Workers Builds deploys `main` to production in about a
   minute.

### One-time setup (Cloudflare and GitHub dashboards)

These cannot be done from the repository.

- **Cloudflare Worker.** Workers & Pages → Create application → Import a repository (Connect to
  Git) → this repo. Settings:

  | Field | Value |
  | --- | --- |
  | Project name | `silmaril` (must match `name` in `wrangler.toml`) |
  | Build command | `pnpm build` |
  | Deploy command | `npx wrangler deploy` |
  | Non-production branch deploy command | `npx wrangler versions upload` |
  | Root directory | empty |
  | Build variables | `NODE_VERSION` = the value in `.nvmrc` without the `v`; `PNPM_VERSION` = the version in `package.json` `packageManager` |

  In the Worker's Settings, keep **Preview URLs** on so non-production branches get a link.
- **Branch protection on `main`.** GitHub → Settings → Rules → Rulesets → New branch ruleset,
  target `main`: require a pull request, require the **Check and build** and **Lighthouse** status
  checks to pass, block force pushes, restrict deletions, and add **Repository admin** to the
  bypass list. Dependabot auto-merge relies on this ruleset; see
  [Dependency updates](#dependency-updates).
- **Web Analytics.** Once the custom domain is attached, add it under Analytics & Logs → Web
  Analytics (automatic setup for a domain on Cloudflare). Cloudflare then injects its cookieless
  beacon at the edge; the CSP in `public/_headers` already allows `static.cloudflareinsights.com`
  and `cloudflareinsights.com`. If the dashboard offers only the JavaScript snippet, the beacon tag
  and its public token go in the layout in a pull request.
- **Dependabot.** `.github/dependabot.yml` opens grouped update PRs every Monday. Under Settings →
  Code security, turn on Dependabot alerts, Dependabot security updates, secret scanning and push
  protection. Small updates merge themselves; see [Dependency updates](#dependency-updates).

### Dependency updates

The site is built from open-source packages (Astro, three.js, the fonts) and GitHub Actions, and
those get new versions all the time. **Dependabot** is GitHub's bot that watches for them: every
Monday it opens a pull request per group of updates, and CI checks each one like any other change.

**What merges by itself.** Patch and minor updates (for example 7.2.1 → 7.2.4 or 7.2 → 7.4), which
by convention fix bugs or add features without breaking anything. The workflow
`.github/workflows/dependabot-automerge.yml` switches on GitHub's auto-merge for these PRs, so each
one is squash-merged the moment **all** required checks pass. If a check fails, nothing merges and
the PR waits for you.

**What stays manual.** Major updates (for example 7.x → 8.0), which are allowed to break things. A
grouped PR counts as major if *any* package in it is a major bump. These get a comment saying they
need a manual review: read the changelogs, check the preview, merge by hand. Updates whose size
Dependabot cannot tell are treated the same way.

**Two settings make it work.** GitHub does not let a workflow change them, so they are switched on
once, by hand:

1. **Allow auto-merge.** GitHub → Settings → General → Pull Requests → tick **Allow auto-merge**.
   Until it is on, the workflow fails with a message saying so.
2. **A ruleset on `main` that requires the CI checks.** GitHub → Settings → Rules → Rulesets → New
   ruleset → New branch ruleset. Name it, set Enforcement status to **Active**, add the target
   branch `main` (Add target → Include by pattern → `main`), tick **Require a pull request before
   merging** and **Require status checks to pass**, then Add checks → **Check and build** and
   **Lighthouse** (and the visual-regression check once it exists). Under Bypass list → Add bypass,
   add **Repository admin**. Without required checks, auto-merge has nothing to wait for and would
   merge before CI finishes.

To make an open Dependabot PR pick up the workflow, comment `@dependabot rebase` on it.

### Monitoring

Two scheduled workflows check the **production** site, not the repository, so they notice what CI
cannot: a bad deploy, an outage, or an external link that died.

| Workflow | When | Checks |
| --- | --- | --- |
| **Uptime** (`uptime.yml`) | Every hour, at minute 17 | `/` and `/it/` answer 200 within 15 seconds, retried once so one dropped request is not an outage |
| **Site health** (`site-health.yml`) | Mondays 06:41 UTC, and on demand (Actions → Site health → Run workflow) | Every page in the live sitemap in both languages returns 200; `/nope` and `/it/nope` return 404 with the English and Italian page; `Content-Security-Policy` with sha256 script hashes, `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`; `/_astro/*` assets cached as immutable; external links (lychee); Lighthouse on both home pages with the thresholds in `lighthouserc.json` |

LinkedIn answers automated requests with 999 or 403 even when a profile is fine, so the link check
counts those two codes from linkedin.com as reachable and fails only on a 404, a 410 or no answer.

**Setup, once:** GitHub → Settings → Secrets and variables → Actions → **Variables** tab → New
repository variable, name `SITE_URL`, value the production address (today
`https://silmaril.<account>.workers.dev`, the custom domain after go-live). Until it is set, both
workflows finish green with a notice saying so, and check nothing.

**When something fails,** the run opens one issue labelled `site-health` (the label is created if
missing), and GitHub emails the repository owner. The issue holds a short list of what failed and a
link to the run, for example:

> **Weekly site health check failed.** [Run log](#)
>
> **Routes, 404s, headers and LinkedIn**
>
> 1 of 23 checks failed against https://<production-url>:
> - **Not-found pages:** /it/nope returns 404 but the page is lang="en", expected "it"

While that issue is open, later failures add a comment instead of a new issue (an outage that keeps
failing the hourly check with the same findings is reported once, not every hour). When a check
passes again it comments and closes the issue. The hourly check only closes an issue that holds
nothing but uptime failures; anything the weekly check found waits for the weekly check to pass,
which you can trigger by hand after fixing it.

To run the same checks yourself: `pnpm check:live -- https://<production-url>`.

### Rolling back

Cloudflare keeps every deployed version. In the Worker → Deployments, pick the last good version →
**Rollback**. The rollback is live in seconds; then revert the bad commit on `main` with a pull
request so the next deploy does not bring it back.
