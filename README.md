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
| `pnpm check:translations` | Lists content not yet translated to Italian (warning only) |
| `pnpm rasterize` | Renders the authored SVGs to the posters, share card, favicon and sample cover |

pnpm is enforced. `npm install` and `yarn` are rejected by a preinstall guard.

## Editing content

All content lives in `src/content/` as YAML and Markdown, validated by Zod at build time, with one
folder per language (`en/`, then the Italian draft with the same file name in `it/`). Your name,
role and contact details are in `src/data/profile.ts`. There is no database and no CMS: edit a
file, open a pull request, and Cloudflare rebuilds the site after the merge.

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
its edge. A small Worker (`worker/`) answers `/api/*` only, for the CV request form; every other
request is a static file and never runs Worker code. Repo-side config is `wrangler.toml` plus
`public/_headers`.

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
  checks to pass, block force pushes, restrict deletions.
- **Web Analytics.** Once the custom domain is attached, add it under Analytics & Logs → Web
  Analytics (automatic setup for a domain on Cloudflare). Cloudflare then injects its cookieless
  beacon at the edge; the CSP in `public/_headers` already allows `static.cloudflareinsights.com`
  and `cloudflareinsights.com`. If the dashboard offers only the JavaScript snippet, the beacon tag
  and its public token go in the layout in a pull request.
- **Dependabot.** `.github/dependabot.yml` opens grouped update PRs every Monday. Under Settings →
  Code security, turn on Dependabot alerts, Dependabot security updates, secret scanning and push
  protection.

### CV requests

There is no downloadable CV. The contact section has a "Request my CV" form: the visitor types
their email, the Worker emails Giorgio (via [Resend](https://resend.com)) with `Reply-To` set to the
visitor, and Giorgio replies by hand with the right CV. Nothing is ever sent to the typed address.
Safeguards: same-origin JSON only, 2 kB body limit, a Zod schema that rejects unknown fields,
a honeypot, Cloudflare Turnstile, 3 requests a minute per IP, one email per address per 24 hours,
and 20 emails a day in total. Why it exists is in `docs/decisions.md`; the code is
`worker/cv-request.ts` and `src/scripts/cv-request.ts`.

**One-time steps (Giorgio):**

1. **Resend.** Sign up at resend.com **with `gio.whiteh@gmail.com`**: until a domain is verified,
   Resend's shared sender `onboarding@resend.dev` only delivers to the account's own address.
   API Keys → Create API key, permission *Sending access*.
2. **Turnstile.** Cloudflare dashboard → Turnstile → Add widget. Hostnames: the Worker's
   `silmaril.<account>.workers.dev` (and later the custom domain); mode *Managed*. Copy the
   **site key** into `src/data/cv-request.ts` (it is public; replace the test key and its
   `PLACEHOLDER` comment) and keep the **secret key** for the next step. Preview URLs are on other
   hostnames, so add those to the widget too if you want to test the form on a preview.
3. **Secrets.** Workers & Pages → `silmaril` → Settings → Variables and Secrets → Add, type
   *Secret*: `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY`. (Or `npx wrangler secret put <NAME>`.)
   Preview versions share the Worker's secrets, so to keep previews from emailing you, add
   `RESEND_API_KEY` only once you are ready to go live — without it the Worker logs "would send".
4. **KV.** Nothing to do normally: the `CV_REQUESTS` namespace has no `id` in `wrangler.toml`, and
   current Wrangler creates it on the first deploy (`silmaril-cv-requests`) and reuses it after. If
   the deploy log says it skipped provisioning for lack of permission, create it once in Storage &
   Databases → KV → Create (or `npx wrangler kv namespace create CV_REQUESTS`), then either bind it
   in the Worker's Settings → Bindings as `CV_REQUESTS`, or add its `id` to `wrangler.toml`.
5. The recipient, sender and daily cap are `[vars]` in `wrangler.toml`. With a domain later, change
   `CV_REQUEST_FROM` to an address on it (verified in Resend), or replace `sendEmail` in
   `worker/cv-request.ts` with Cloudflare Email Sending.

**Testing it locally:**

```bash
cp .dev.vars.example .dev.vars        # Turnstile test secret, no Resend key
pnpm build && npx wrangler dev        # site + Worker on http://localhost:8787
```

The page uses Cloudflare's test site key, which always passes invisibly. Submitting logs
`cv-request: would send to …` in the terminal. To check the rejections from a shell:

```bash
curl -i -X POST http://localhost:8787/api/cv-request \
  -H 'Origin: http://localhost:8787' -H 'Content-Type: application/json' \
  -d '{"email":"you@example.org","locale":"en","website":"","turnstileToken":"XXXX.DUMMY.TOKEN.XXXX"}'
```

After going live, send one request from the production site and check that the email arrives,
then reply to it to confirm `Reply-To` reaches the requester. Logs: Worker → Observability
(addresses are masked as `g***@example.org`).

### Rolling back

Cloudflare keeps every deployed version. In the Worker → Deployments, pick the last good version →
**Rollback**. The rollback is live in seconds; then revert the bad commit on `main` with a pull
request so the next deploy does not bring it back.
