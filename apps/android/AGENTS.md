# apps/android

Native Kotlin and Jetpack Compose member app. Read [README.md](README.md) for setup, API overrides and release builds.

- Build and check from this directory: `./gradlew testDebugUnitTest lintDebug assembleDebug`.
- Device journeys need a connected device or emulator: `./gradlew -PtrustrootsApiUrl=http://127.0.0.1:38081 connectedDebugAndroidTest`.
- Code shared with iOS lives in [apps/shared](../shared); change it there, not in a copy.
- Server endpoints the app calls live in their owning module; mobile-only ones in `modules/mobile`.
- CI ratchets coverage against [coverage-baseline.json](coverage-baseline.json); don't lower it without a reason you state in the PR.
- The `Android journeys and coverage` CI check is required on `main` for Android changes.
- Behaviour is specified in `openspec/specs/native-android-member-app/`.
