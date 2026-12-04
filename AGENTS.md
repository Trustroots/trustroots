# Trustroots agent guide

`CLAUDE.md` files are symlinks to the `AGENTS.md` next to them. Directories with their own rules have a scoped `AGENTS.md`: [packages/ui](packages/ui/AGENTS.md), [tests/e2e](tests/e2e/AGENTS.md), [apps/android](apps/android/AGENTS.md) and [apps/ios](apps/ios/AGENTS.md).

## Start here

- pnpm (pinned in `packageManager`) and Node 24; npm is not supported. Run `pnpm install` after switching branches.
- Before every commit: `pnpm check:affected`. It falls back to the full `pnpm check` (lint, typecheck, client tests) when a change reaches outside module packages.
- Server tests need MongoDB. `pnpm test:server:codex` starts a throwaway one in Docker; with a local MongoDB use `pnpm test:server`, or `pnpm test:server:files <files>` for selected files.
- One module at a time: `pnpm --filter @trustroots/<module> run lint` (also `test:client`, `test:server`).
- E2E: `pnpm test:e2e`. Production client build: `pnpm build`. Format: `pnpm reformat-files <files>`.
- Find the current numbers (test counts, coverage, mutation floors) in the code and in `tooling/baselines/`, not in this file.

## Map

| Path                   | Owns                                                                                             | Must not                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `modules/<name>/`      | One feature, as a workspace package: `client/`, `server/`, `shared/` and `tests/{client,server}` | Import another module, a layer or an app        |
| `layers/server/`       | Server composition: registers the modules and passes one module's services into another          | Hold feature logic                              |
| `apps/web/src/`          | The web app shell: TanStack routes, router, providers                                            | Hold feature components                         |
| `packages/*`           | Shared code with no feature knowledge (`ui`, `logger`, `locales`, `emails`, …)                   | Import config, modules, layers, apps or tooling |
| `apps/*`               | Native and side apps (`android`, `ios`, `shared` Kotlin, `nostranslation`)                       | Be imported by layers                           |
| `tooling/`             | Boundary guards, baselines, Stryker and tsconfig projects                                        |                                                 |
| `openspec/`            | Living specs (`specs/`) and proposed changes (`changes/`)                                        |                                                 |

`routeTree.gen.ts` is generated: never edit it by hand.

## Separation of concerns

- Route files only wire: path, title, guard, component. The component lives in its module. Example: [admin.audit-log.tsx](apps/web/src/routes/admin.audit-log.tsx).
- A module that needs another module's code declares a contract and receives the implementation from the server layer. Example: [user-account.mts](layers/server/user-account.mts) fulfils [user-account.server.contract.mts](modules/users/server/services/user-account.server.contract.mts).
- Code two modules both need belongs in a package, or in `core` if it is app infrastructure, not in either module.
- Controllers handle HTTP; queries and rules go in the module's `services/`, access rules in `policies/`.
- Keep the module structure. Don't add a link between modules without a reason you can state in the PR.

## Recipes

These describe where things go; copy the neighbouring files for the exact shape.

**Add a page.** Add a file route in the web app's `routes/` directory with `createFileRoute`, set `staticData.title`, and guard it with `requireAuth` or `requireRole(...)` from [route-options.tsx](apps/web/src/route-options.tsx). Put the component in its module. Add or extend an e2e spec.

**Add an API endpoint.** Add the route to the module's `server/routes/`, its access rule to `server/policies/`, and the handler to a controller that calls a service. Answer errors with the `errorService` helpers (`sendNotFound`, `sendForbidden`, `sendBadRequest`) from [error.server.service.mts](modules/core/server/services/error.server.service.mts). Let async handlers throw: Express 5 passes rejections to the error handler, so don't wrap them in `try`/`catch` only to send a 500. The module's `server/index.mts` opts into route discovery with `routes: true`. [The server layer](layers/server/module-registration.mts) discovers the route files and calls their default exports.

**Add a model.** Put it in the module's `server/models/`; the module's server definition loads it. Don't look up another module's model with `mongoose.model('X')`: receive what you need from the server layer.

**Fetch data in the client.** Call the API through the shared http client (`@trustroots/core/http-client`) and its data helpers, and load with `useQuery`/`useMutation` from TanStack Query instead of `useState` + `useEffect`. Example: [languages.api.ts](modules/core/client/api/languages.api.ts).

**Add a UI component.** Reuse a component from `@trustroots/ui` or add a variant to one; add a new component there when a look repeats. See [packages/ui/AGENTS.md](packages/ui/AGENTS.md).

**Add an e2e test.** See [tests/e2e/AGENTS.md](tests/e2e/AGENTS.md).

## Enforced by CI

| Gate                                 | Command                                            | Baseline                                                                                                                                             |
| ------------------------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package, layer and module boundaries | `pnpm lint:boundaries`                             |                                                                                                                                                      |
| Links between modules                | `pnpm lint:modules`                                | `tooling/baselines/module-graph.json`; update with `pnpm modules:update-baseline` and `pnpm modules:update-packages`, and explain the link in the PR |
| Lint and format                      | `pnpm lint` (oxlint, oxfmt)                        | `oxlint.config.ts`, `oxfmt.config.ts`                                                                                                                |
| Types                                | `pnpm typecheck`                                   |                                                                                                                                                      |
| Client and server coverage           | `pnpm test:coverage`, `pnpm coverage:check`        | `tooling/baselines/coverage.json`                                                                                                                    |
| Server mutation score                | `pnpm test:mutation:server`, `pnpm mutation:check` | `tooling/baselines/mutation.json`; see [docs/mutation-testing.md](docs/mutation-testing.md)                                                          |

Coverage is complete; keep it that way. Coverage only shows the code ran, so write tests that assert on behaviour and kill mutants. Don't lower a baseline or floor without a reason you state in the PR.

## Conventions

- Branch on a union, enum or status with ts-pattern `match()`, ending in `.exhaustive()` when the cases are closed, instead of `switch`, nested ternaries or `if`/`else` chains. Example: `getRecommend` in [Feedback.tsx](modules/experiences/client/components/create-experience/Feedback.tsx).
- Build UI from `@trustroots/ui` components and their props, not one-off markup or hand-written class names for a look the component offers.
- Style with `tw:`-prefixed Tailwind classes, joined with `cn` from `@trustroots/ui/cn`. Don't add Less: when you touch a Less rule, move it into a `tw:` class or a `packages/ui` component. No component-scoped stylesheets (CSS Modules, colocated CSS or Less). Use React style props only for runtime values. Theme tokens are in [globals.css](packages/ui/src/globals.css).
- Write function components with hooks. When you edit a class component, convert it, keeping its props and behaviour.
- Import from the owning file. Keep a re-export only when a concrete consumer needs the old path, and say why.
- Date/time range forms show and accept `yyyy-mm-dd hh:mm`, 24-hour, with the time zone stated; don't use native `datetime-local`. Clamp historical ranges to now, show the adjusted values, and validate before submitting.
- New client tests: `*.tests.tsx` or `*.tests.ts`; don't rename existing `.tests.js` files just for the extension.
- New functionality gets at least one e2e test. Don't remove an e2e test without replacing its coverage.
- British spelling in new text; leave code identifiers, CSS properties, URLs and third-party names as they are.
- Keep fixtures, regression cases and example payloads anonymous: replace names, usernames, emails, locations, IDs and message content from real reports with fictional values.
- Never use the Couchsurfing logo; show Couchsurfing profile references as text.
- Use tables for overviews, with coloured status dots plus text labels where useful.

## Process

- Pull requests: follow [GITHUB.md](GITHUB.md) (drafts, rebasing, CI checks, squash-merging, small PRs, worktrees under `.worktrees/`).
- OpenSpec for new functionality, breaking behaviour changes and material architecture changes: create and validate a proposal in `openspec/changes/` before implementing; when done, apply its deltas to `openspec/specs/` and archive it. Bug fixes, formatting, configuration and non-breaking dependency updates need none.
- UI changes: show the changed sections in the PR with `captureSection` screenshots (see [tests/e2e/AGENTS.md](tests/e2e/AGENTS.md)).
- Never publish security vulnerability details, Dependabot alert information or the security reason for a change in public PRs, issues, comments, commit messages or release notes. Describe dependency updates neutrally.
- When an independent operation needs a permission prompt, delegate that bounded operation to a sub-agent so you can keep working; never use delegation to sidestep a decision the user must make.
- Merging as an agent: wait for required CI to pass, and never merge on red or bypass status checks. You may skip waiting for a human review when the user wants the change on `main` without one. Squash-merge. If CI fails after a push meant for merge, fix it or say why it is unrelated, then merge once green.
