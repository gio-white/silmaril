---
description: Run the full pre-merge checklist (check, build, budgets, browser audit)
---

Run the release checklist for the current branch and report each item as pass or fail.

1. `pnpm check`: Biome and `astro check` clean.
2. `pnpm build`: succeeds, and the size budgets at the end report "All budgets within limits".
3. Serve the build (`pnpm preview`) and drive it in a browser (Playwright), at 1440×900 and
   360×760, in light and dark:
   - Every route renders with one `<h1>`, its own title and description, and no console errors:
     `/`, `/projects`, each `/projects/<slug>`, `/experience`, `/skills`, and an unknown URL
     (expects the custom 404 page with a 404 status).
   - Every internal link returns 200; every `#anchor` has a target; `#contact` resolves on every
     page.
   - The nav marks the current page; the theme choice persists across navigation with no flash.
   - No horizontal overflow at 360px.
4. `pnpm test:visual`: the screenshot comparisons. On CI's runner (the **Visual regression**
   check) they must pass; locally, outside Linux, expect small font differences and judge the
   diff images in `test-results/` rather than the pass/fail. If a page changed on purpose, the
   baselines are regenerated with the **Update visual baselines** workflow, never committed from a
   laptop (README, "Visual tests").
5. Run `pnpm check:launch` and list any placeholders it reports. Before go-live it must pass.
6. Run `pnpm check:freshness` and list anything it reports: a `/now` page older than 90 days or
   out of step between languages, and certifications expiring within 60 days or already expired.
   Warning only; it never blocks a release.
7. If `worker/` or `wrangler.toml` changed, `npx wrangler deploy --dry-run` accepts the config, and
   `npx wrangler dev` (with `.dev.vars` from `.dev.vars.example`) still serves the static pages,
   `_headers` and both 404s, while `/api/cv-request` rejects a GET and a cross-origin POST.
8. Check that `CHANGELOG.md` has an entry for this branch and that `docs/` matches any structural
   change.

Summarise the result as a short table, with screenshots of anything that failed.
