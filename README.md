# Giorgio Bianchini — personal site

A static personal website and CV for a Data & AI engineer, in English and Italian. Astro,
near-zero JavaScript, light and dark themes, and a lazy-loaded three.js hero.

## Quick start

Requires Node `>=22.23.4` (see `.nvmrc`) and pnpm.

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
| `pnpm test:visual` | Screenshot tests of key pages against the committed baselines (needs a build) |
| `pnpm test:visual:update` | Rewrites the baselines that changed; CI runs it for you (see below) |
| `pnpm cv:pdf` | Prints `/cv` and `/it/cv` to `public/cv.pdf` and `cv-it.pdf` (needs a build and Chrome) |
| `pnpm rasterize` | Renders the authored SVGs to the posters, share card, favicon and sample cover |

pnpm is enforced. `npm install` and `yarn` are rejected by a preinstall guard.

## Visual tests

`pnpm test:visual` takes full-page screenshots of the home page (English and Italian),
`/experience`, `/skills`, `/projects`, one case study and the 404, at desktop (1440×900) and phone
(390×844) size, in light and dark, and compares each with a baseline image in
`tests/visual/__screenshots__/`. They run on every pull request in CI as the **Visual regression**
check, so a dependency update that quietly breaks a layout turns the PR red. When a check fails,
the run's summary has a `visual-diffs` artifact with the expected, actual and diff image of each
page that changed.

The screenshots are taken with reduced motion, so the static hero poster shows instead of the 3D
scene and nothing is mid-animation; the footer's copyright year is masked so the new year does not
fail every page.

**Baselines come from the CI runner, not a laptop**, because fonts render slightly differently on
every machine. After a change that is *meant* to alter how a page looks:

1. Push the branch and open the PR as usual. The visual check fails, which is expected; look at the
   `visual-diffs` artifact to confirm the change is the one you meant.
2. In GitHub, Actions → **Update visual baselines** → Run workflow → choose the PR's branch.
3. When it finishes, download its `visual-baselines` artifact into place and commit it (the run ID
   is the number at the end of the run's URL):

   ```bash
   rm -rf tests/visual/__screenshots__/linux
   gh run download <run-id> --name visual-baselines --dir tests/visual/__screenshots__
   git add tests/visual/__screenshots__ && git commit -m "test: update visual baselines"
   git push
   ```

   (Or download the zip from the run page and unzip it into `tests/visual/__screenshots__/`.)

To run the tests locally: `pnpm build`, then `pnpm test:visual` (the first time,
`pnpm exec playwright install chromium`). On Linux the results are close to CI; on macOS every page
differs slightly and the comparisons go to `__screenshots__/darwin/`, which git ignores. Either
way, never commit baselines made on your own machine.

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
   budgets, an internal link check on `dist/`, Lighthouse CI (thresholds in
   `lighthouserc.json`) and the screenshot comparisons described under [Visual tests](#visual-tests).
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
  target `main`: require a pull request, require the **Check and build**, **Lighthouse** and
  **Visual regression** status checks to pass, block force pushes, restrict deletions.
- **Web Analytics.** Once the custom domain is attached, add it under Analytics & Logs → Web
  Analytics (automatic setup for a domain on Cloudflare). Cloudflare then injects its cookieless
  beacon at the edge; the CSP in `public/_headers` already allows `static.cloudflareinsights.com`
  and `cloudflareinsights.com`. If the dashboard offers only the JavaScript snippet, the beacon tag
  and its public token go in the layout in a pull request.
- **Dependabot.** `.github/dependabot.yml` opens grouped update PRs every Monday. Under Settings →
  Code security, turn on Dependabot alerts, Dependabot security updates, secret scanning and push
  protection.

### Rolling back

Cloudflare keeps every deployed version. In the Worker → Deployments, pick the last good version →
**Rollback**. The rollback is live in seconds; then revert the bad commit on `main` with a pull
request so the next deploy does not bring it back.
