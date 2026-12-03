## Implementation

- [x] Add `renderWithProviders` to `testutils/client` and use it in module tests.
- [x] Move the shell tests out of `modules/core`.
- [x] Move `layers/shell/client` to `apps/web/src` and update tooling paths.
- [x] Move `vite.config.mts`, `config/vite/*` and the client entry to `apps/web`,
      and update the production image, scripts, Turborepo and Storybook.

## Verification

- [x] Client unit tests for the moved shell and the changed module tests.
- [x] Production build emits the same files under `public/assets`.
- [x] Production image starts (`scripts/ci/check-production-startup.sh`).
- [ ] Existing end-to-end suite passes in CI.
