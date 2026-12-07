# apps/ios

Native iOS member app. Read [README.md](README.md) for setup and the UI test server, and [DESIGN.md](DESIGN.md) for its design.

- Regenerate the project after adding or moving files: `ruby scripts/generate_xcodeproj.rb`.
- Build: `xcodebuild -project Trustroots.xcodeproj -scheme Trustroots -sdk iphonesimulator build`.
- Unit tests: `xcodebuild -project Trustroots.xcodeproj -scheme TrustrootsTests -sdk iphonesimulator -only-testing:TrustrootsTests test`.
- Code shared with Android lives in [apps/shared](../shared); change it there, not in a copy.
- Server endpoints the app calls live in their owning module; mobile-only ones in `modules/mobile`.
- CI (`.github/workflows/ios.yml`) runs simulator tests with coverage and reports it as the **iOS coverage** check.
