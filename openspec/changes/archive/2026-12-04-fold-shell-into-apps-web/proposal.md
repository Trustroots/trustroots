# Fold the client shell into apps/web

## Why

`layers/shell` composes feature modules for exactly one client, the web app,
whose TanStack Start build is configured at the repository root and points
into the layer (`srcDirectory: 'layers/shell/client'`, client entry
`../../../config/vite/react-main.tsx`). The modular workspace design kept the
shell as a layer and deferred `apps/web` until deploy paths could be checked.
With one consumer, the layer is an extra tier between the Start app and its
own build config, and 13 module tests import it only to get providers.

## What Changes

- Module component tests render through a `renderWithProviders` test helper
  in `testutils/client` instead of importing the shell's `AppProviders`.
- The shell's own tests move from `modules/core/tests/client` to `apps/web/tests`.
- `layers/shell/client` moves to `apps/web/src`: routes, router, providers,
  layout and the generated route tree.
- The web build config moves with it: `vite.config.mts`, `config/vite/*` and
  the client entry `react-main.tsx` go to `apps/web`. The Vite root, `/assets/`
  base and the build output (`public/assets`, `build/start-server`) are
  unchanged, so Express, nginx and Passenger serve the same files.
- The production image copies `apps/web` instead of the root `vite.config.mts`
  and `layers/shell`.

## Affected modules

- `layers/shell` (removed), `apps/web` (new)
- `modules/core`, `modules/pages`, `modules/users`, `modules/experiences` tests
- Build and CI tooling: `production.Dockerfile`, `package.json`, `turbo.json`,
  `scripts/e2e/build-web.sh`, `scripts/vite/smoke-shell.cts`, Storybook,
  Vitest, oxlint, oxfmt, Knip and TypeScript configs

## Compatibility and deployment

No member-facing, API or data changes. Production image paths change:
`/home/app/trustroots/vite.config.mts` and `layers/shell` are gone, and
`apps/web` holds the client source and build config. Built assets and the
Start server bundle stay where they were.
