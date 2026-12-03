## MODIFIED Requirements

### Requirement: Tiered workspace layout

The repository SHALL use pnpm workspaces for feature modules and shared packages. Production imports across the `apps/*`, `layers/*`, `modules/*` and `packages/*` tiers SHALL follow the existing boundary rules. The server layer SHALL compose feature modules for the server, and `apps/web` SHALL compose them for the web client: its TanStack Start routes, router, providers and layout live in `apps/web/src`, next to the web build config. Shared packages SHALL declare dependencies on other shared workspace packages. The web server and worker entry points may stay at the repository root.

#### Scenario: Package imports a higher tier

- **WHEN** a change makes a package import a module, layer or app
- **THEN** the shared package boundary guard fails in CI

#### Scenario: Module imports another module without declaring it

- **WHEN** a module imports another module that is not listed as a `workspace:*` dependency in its `package.json`
- **THEN** the module graph or manifest check fails in CI

#### Scenario: Module test needs the app's providers

- **WHEN** a module component test needs bootstrap, analytics, query or auth context
- **THEN** it renders through `renderWithProviders` from `testutils/client` without importing `apps/web`

### Requirement: Client route table sits outside feature modules

The client route table SHALL live outside `modules/*`. Composing a feature page into that table SHALL NOT add a module-graph link from `core` to that feature. Repository callers SHALL import route helpers directly from the shell owner; the obsolete core route-table re-export SHALL be removed once its callers have been migrated.

Feature modules that own a stateful `client/route-views.tsx` file SHALL expose it through the named `@trustroots/<module>/route-views` workspace export. The shell SHALL compose those feature-owned views while retaining ownership of URL parameters, guards and loaders. The manifest generator SHALL declare the route-view export only for modules that contain the file; no intermediate re-export file is required.

#### Scenario: Feature page is added to the route table

- **WHEN** the shell route table imports a page from a feature module
- **THEN** the module-graph baseline does not gain a link from `core` to that feature

#### Scenario: Existing caller imports the previous path

- **WHEN** an existing repository caller of the previous core route-helper path is migrated
- **THEN** they reference `apps/web/src/routes` directly
- **AND** no production module needs to import the web app

#### Scenario: Shell composes a feature route view

- **WHEN** a shell file route renders a stateful view owned by a feature module
- **THEN** it imports the module's named `route-views` workspace export
- **AND** the module manifest exposes that export only when the module owns the route-view file
- **AND** route parameters, guards and loaders remain composed by the shell
