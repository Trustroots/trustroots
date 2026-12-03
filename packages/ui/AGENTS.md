# packages/ui

Shared UI primitives. Read [README.md](README.md) for intents, variants and `cn`.

- Components take caller-supplied text and know nothing about translations or feature modules; they import only this package and their dependencies.
- No dead variants: every variant, intent, size and flag value must have a use in app code. When a change removes the last use of a value, remove the value too. Add a value only for a real consumer.
- App code picks a look through props, not hand-written class names. Layout (width, margins, shadow) belongs in `className`.
- Style with `tw:`-prefixed Tailwind utilities and the tokens in [globals.css](src/globals.css); components import no CSS.
- Every value appears in the component's Storybook stories (`*.stories.tsx` next to it). Run them with `pnpm --filter @trustroots/ui run test:stories`.
- Export each new component from [package.json](package.json) `exports`; consumers import `@trustroots/ui/<Component>`.
- Tests assert on `data-slot` and `data-*` attributes, not class names. Example: [Badge.tsx](src/components/Badge.tsx).
