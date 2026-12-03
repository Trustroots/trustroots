# Let server modules define their own registration

## Why

`layers/server/module-registration.mts` decides how each module's routes are
registered through an `if`/`else` chain keyed on resolved route file paths.
Every module that needs a service from another module adds a path constant and
a branch, and the registrars are loaded as `any`, so a missing or wrong
dependency compiles.

## What changes

- Each module's `server/index.mts` default-exports `defineServerModule({ … })`
  from `modules/core/server/server-module.mts`. Its `registerRoutes(app,
  services)` imports its own route files with literal specifiers, in order, and
  its type parameter declares the services it needs from other modules.
- `layers/server/member-services.mts` replaces the three adapters
  (`user-account.mts`, `user-messaging.mts`, `core-user.mts`) with one typed
  services object. The registry passes it to every module and the typecheck
  rejects a module whose declared needs it does not satisfy.
- The registry iterates the module definitions: models from each module's
  `models/` directory, `configure` where a module defines it, and routes with
  `catchAll` modules last. It has no per-module branches or file paths.
- Each module's server tests check that its definition registers every route
  file once, in file order. The registry test checks that every module is
  listed and that core registers last.

## Scope

Route, model and configuration order and the HTTP API are unchanged. The links
between modules in `tooling/baselines/module-graph.json` are unchanged.
