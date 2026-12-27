# Working on GitHub

How we work with branches and pull requests in this repository. For setup and tests see [CONTRIBUTING.md](CONTRIBUTING.md); for the guidelines coding assistants follow see [AGENTS.md](AGENTS.md).

## Pull request flow

1. Branch from `main` and push your branch.
2. Open the pull request as a **draft**. Fill in the template (`.github/PULL_REQUEST_TEMPLATE.md`): proposed changes, testing instructions, and `Fixes #` for the issue it closes.
3. Check it yourself while it is a draft: read the diff on GitHub, wait for CI, and try the change.
4. When it looks right, mark it **ready for review** and request a reviewer.
5. Once approved and green, **squash-merge** it.

## Keeping a branch up to date

Update a pull request branch by rebasing it onto `main` and pushing with `--force-with-lease`:

```sh
git fetch origin
git rebase origin/main
git push --force-with-lease origin <branch>
```

Do not merge `main` into a pull request branch (including the "Update branch" merge button). Merges of `main` have thrown away changes before. `--force-with-lease` refuses to overwrite commits you have not seen, so use it instead of a plain `--force`.

## CI checks

Pull requests targeting `main` run the workflows in `.github/workflows/`:

- **Semgrep** (`semgrep.yml`): Community Edition Node.js, Express and React rules plus a tested local database-filter rule. PRs fail on new findings relative to their target commit; pushes to `main`, weekly and manual scans report the full codebase. See [Semgrep checks](tooling/semgrep/README.md) for scope, limitations and maintenance.
- **CodeQL** (`codeql.yml`): JavaScript and TypeScript analysis using the `security-extended` query suite. It also runs on pushes to `main`, every Monday at 06:23 UTC, and manually. Results appear in GitHub code scanning; the scan needs no dependency installation or application build. To block merging on findings, configure a code scanning merge protection ruleset with the desired alert severity thresholds; a successful analysis job alone does not mean there are no findings.
- **Linter** (`lint.yml`): one oxlint scan that annotates the pull request and enforces lint, the oxfmt format check, the API input boundary tests, and the module-graph check. Links between `modules/*` are recorded in `tooling/baselines/module-graph.json` and CI fails when they differ; see [AGENTS.md](AGENTS.md) for when to update the baseline.
- **Tests** (`test.yml`): production and dev Docker image builds, client and server checks directly on Node 24 (server tests use MongoDB 4.4 and 7.0 services), and the end-to-end tests. All three end-to-end groups run against each MongoDB version and download one shared asset build from the same checkout. The stable `server` and `e2e` checks require both versions to pass, with server and feature coverage enforced separately for each version. Production startup is also checked on both versions using one image build. Version-specific artifacts retain the MongoDB 7 reports; the combined coverage overview uses the MongoDB 4.4 baseline. Database-independent jobs run once. Docs-only changes retain the existing skip behaviour. The final coverage step runs `pnpm run coverage:check --require-full` and fails the run if client or server coverage is below 100%.
- **Mutation** (`mutation.yml`): Stryker mutation testing of the server suite, in addition to the coverage gates. Pull requests mutate the server source they change and, for every changed or deleted server test, the whole server module of that test plus the server source it imports; shared test infrastructure changes mutate the whole server. Each module runs as its own shard against its floor in `tooling/baselines/mutation.json` (100%), reusing cached incremental results. A weekly and manual run mutates the whole server, including the logger and analytics packages, which pull requests skip. See `docs/mutation-testing.md`.
- **Android debug APK** (`android-debug-apk.yml`): `Android journeys and coverage` is required on `main`. For Android changes, it waits for tests, lint, the release APK size check, the coverage build, device journeys and the coverage ratchet. Add the `build-apk` label for a downloadable PR APK and a size comparison against `main`. Failed or cancelled prerequisites fail the gate. Unrelated pull requests skip the Android jobs.
- **iOS** (`ios.yml`): path-filtered simulator tests for `apps/ios` and shared mobile sources. The job enables Xcode code coverage, publishes an application line-coverage table to the workflow summary, uploads `ios-coverage` / `ios-test-results` artefacts, and surfaces a separate **iOS coverage** check that requires the summary artefact. Mobile screenshots remain opt-in via the `screenshots` label (`mobile-screenshots.yml`); that gate is unchanged.
- Docs-only changes skip the application builds and tests (`ci-changes.yml`).

Wait for the checks to be green before you mark a pull request ready for review, and before merging. If a check fails, fix it or say in the pull request why the failure is unrelated; do not merge on red.

## Checking for unused code

Open **Actions → Knip report → Run workflow**, select a branch and start the run.
Open the **Report unused code and dependencies** step to read the findings.
The workflow runs on demand. A successful run can still contain findings.
Check runtime entry points and scripts before removing anything.
Run `pnpm knip` locally to check a proposed cleanup.

## Keep pull requests small

Small pull requests are reviewed faster and are easier to revert. CI reports on size rather than blocking it: the "Tests" workflow posts and updates a single summary comment on each pull request (`pnpm run coverage:pr-summary`) that includes

- line changes in the pull request,
- CI job and step timing snapshots, including log links and the slowest completed step, and
- changes to direct runtime dependencies and to the resolved packages in `pnpm-lock.yaml`, plus an inventory of the production dependencies installed in the production image.

These reports do not fail the build, so keep an eye on the numbers yourself: split unrelated changes into separate pull requests, and add a dependency only when you can say why it is needed. Dependabot opens weekly update pull requests (`.github/dependabot.yml`).

## What stays out of the repository

Tooling for coding assistants and local agent harnesses (session state, plans, scratch notes, local worktrees, per-user settings) does not belong in pull requests. Keep it in your own checkout or global configuration, not in the repository. The shared guidance files (the root and scoped `AGENTS.md` files, their `CLAUDE.md` symlinks and the short pointer files that refer to them) are the exception; change guidance there rather than adding new assistant-specific files. Worktrees go under `.worktrees/`, which is gitignored.
