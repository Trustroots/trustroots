# tests/e2e

Playwright end-to-end suite; run it with `pnpm test:e2e` or `pnpm test:e2e <spec>`.

- Specs live in `features/<area>/`. Extend the spec that covers the area before adding a new one. Example: [admin-audit-filters.spec.ts](features/admin-moderation/admin-audit-filters.spec.ts).
- Import `test` and `expect` from [support/fixtures.mts](support/fixtures.mts), and seed data through the helpers in `support/` rather than through the UI.
- Tag each test with `annotateFeature(testInfo, '<feature id>', [scenarios])`. Feature ids and their required scenarios are in [feature-coverage.mts](feature-coverage.mts); add the feature there when you add one.
- New functionality gets at least one e2e test. Don't remove a test without replacing its coverage.
- Keep data fictional: no real names, usernames, emails, locations or message content.

## Screenshots for UI changes

1. In the spec that covers the change, call `captureSection(locator, name)` on the changed component or area, not the whole page, once per state worth seeing (for example desktop and mobile).
2. Run the spec with `TRUSTROOTS_E2E_SCREENSHOTS=true pnpm test:e2e <spec>` and check the images in `tmp/screenshots/`.
3. Add the `screenshots` label to the PR (`gh pr edit <number> --add-label screenshots`). The E2E screenshots workflow then posts before/after/diff tables in a PR comment that each push updates. It runs only for branches in this repository, not forks.
