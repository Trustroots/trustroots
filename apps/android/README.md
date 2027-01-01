# Trustroots for Android

This is the native Kotlin and Jetpack Compose sibling of the Trustroots iOS
member app. It intentionally shares the existing policy-protected Trustroots
JSON routes with iOS while keeping its UI and lifecycle Android-native.

See the [shared Kotlin and Compose UI assessment](../compose-assessment.md)
for the proposed incremental migration within the existing mobile apps.

## Open in Android Studio

Open `apps/android`, select a JDK 17 runtime and install Android SDK 37 when
prompted. The debug build uses `https://www.trustroots.org` by default.

To use another API server:

```sh
./gradlew installDebug -PtrustrootsApiUrl=https://www.trustroots.org
```

For an API running on the development Mac, use the Android emulator host alias:

```sh
./gradlew installDebug -PtrustrootsApiUrl=http://10.0.2.2:13001
```

## Server settings

Release builds default to `https://www.trustroots.org` and OpenStreetMap tiles
at `https://tile.openstreetmap.org/`. Sign out and tap the server address above
the username field. Read the warning and turn on **Use custom servers** to
edit either address. Turn the switch off and choose **Save servers** to restore
the defaults, even if a custom address has stopped working.

Only use a trusted HTTPS origin running a compatible Trustroots installation.
Accounts, members and messages belong to that installation. Changing servers
does not transfer them. A custom installation must serve the matching city
index for fallback searches. Verified email and browser callback links still
belong to the official domain. Public Trustroots information links and optional
analytics retain their existing destinations.

Use an HTTPS OpenStreetMap raster tile mirror that permits this use and requires
the same attribution. The app appends `z/x/y.png` to the base path. The provider
receives requests for the areas you view. Neither URL accepts embedded
credentials, queries or fragments.

## Passkey sign-in

The app uses the system Credential Manager on Android 14 and newer for
registered passkeys. Earlier Android versions can use an authenticator or
recovery code for two-factor sign-in. All builds use the same credentials
library without the Google Play Services adapter.

## Place search

If the device geocoder fails or returns no matches, the app downloads a
compressed [GeoNames](https://www.geonames.org/) city index from the configured
Trustroots server. The first fallback needs a connection. The app verifies the
file against the release checksum and saves it in private storage for offline
searches. The download sends no search terms or session credentials. The APK
contains no city list. Street addresses still require a device geocoder.

Deploy `public/places/cities-20261228.tsv.gz` with the web server before
releasing the app. Keep this version available for older clients. See the
[data attribution](../../public/places/LICENSE.txt) for the source and licence.

## Usage analytics

Usage analytics is off by default in every build, including F-Droid. Enable or
disable it on the sign-in screen or under Account. The choice is stored on the
device and is independent of the signed-in account.

When enabled, the app sends foreground app-open counts and fixed native
top-level screen views to `https://1p.trustroots.org/api/send`, using the existing
Android Umami website identifier `95c86802-44fe-4bff-ab54-dbe9dff27e42`. Filter by
`android.trustroots.org` or `/android/` paths to separate Android usage from
website traffic. Opens are
custom `app-open` events; screen views are pageviews. Profile names, conversation
details, search inputs, map coordinates and browser URLs are never sent. These
counts cover participating installations only.

Requests carry no account credentials, cookies or persistent device identifiers.
The service receives the connecting IP address. Delivery runs independently of
the member API, times out after three seconds, and does not retry, follow
redirects or save events for later delivery. Disabling analytics cancels pending
requests and discards subsequent events. Embedded website pages retain their
own website analytics behaviour; this setting controls native analytics only.

## APK update alerts

The signed GitHub preview and F-Droid builds both leave in-app APK update
alerts off so they can use the same build configuration. Members can follow
GitHub prereleases with [Obtainium](https://obtainium.imranr.dev/).

For local testing, a release build with `-PtrustrootsPreviewUpdateAlerts=true`
offers opt-in alerts under Account → APK updates and links to newer GitHub
releases. The app does not download or install updates.

## Message alerts

Signed-in members can opt in from Messages or under Account → Message alerts.
The app requests Android notification permission when required. Release builds
can deliver alerts through Google Play Services without a separate app. They
use an existing or default external [UnifiedPush distributor](https://unifiedpush.org/users/distributors/)
when available. Phones without Play Services and debug builds can use an
external distributor such as ntfy. The app calls these “notification apps”.
If one cannot set up secure message alerts, update it or select another
UnifiedPush distributor that supports Web Push encryption keys, then retry
under Account → Message alerts. You can cancel setup while a provider is
registering. The inbox offers a retry after 30 seconds without a response. For registration
errors, first check the internet connection and that the notification app is
connected; ntfy users can also try its default server.

Email reminders continue independently. Trustroots queues a generic encrypted
alert when an eligible new message arrives. Tapping it opens the conversation.
Once the device is registered, choose **Test on locked screen** under Account
and lock the phone. The test alert is due in about 15 seconds.

The server requires `TRUSTROOTS_WEB_PUSH_VAPID_PUBLIC_KEY`,
`TRUSTROOTS_WEB_PUSH_VAPID_PRIVATE_KEY`, and
`TRUSTROOTS_WEB_PUSH_VAPID_SUBJECT` (a `mailto:` or HTTPS contact URL).
Generate one VAPID pair with `pnpm dlx web-push generate-vapid-keys` and keep its
private key in the server's secret configuration. Set
`TRUSTROOTS_WEB_PUSH_ALLOWED_HOSTS` to a comma-separated list of trusted HTTPS
push endpoint hosts. It defaults to `ntfy.sh,fcm.googleapis.com`. If you set
an explicit list, include `fcm.googleapis.com` to support the bundled
distributor and add any self-hosted distributor hosts you trust.
The server rejects other hosts so registered endpoints
cannot be used to contact arbitrary addresses. Without VAPID configuration,
the Account control reports that message alerts are unavailable.

The bundled open-source distributor uses the server's VAPID key to register
with Play Services and returns a standard Web Push endpoint. Release builds
do not require a Firebase project or any Firebase build credentials.

To verify a release against production, install it fresh on a physical phone
with Play Services and no external distributor. Enable notifications from
Messages, grant the Android permission, and lock the phone. Send a message
from a second account. Check that the alert arrives and opens the correct
conversation. Repeat with an external distributor on a Google-free phone.

## Android preview distribution

The [Android distribution guide](../../distribution/android/README.md) covers
channel status, signing credentials and the release checklist. The signed
GitHub preview APKs are also available through the
[Obtainium import link](../../README.md#android-preview).

See the [Zapstore publishing guide](../../distribution/android/zapstore.md) for
first publication, certificate linking and automated updates, and the
[F-Droid submission instructions](../../distribution/fdroid/README.md) for the
validated source-build recipe, submitted merge request and remaining maintainer
CI and review steps.

### Google Play requirements

See [Google Play release preparation](../../distribution/android/google-play.md)
for account setup, signing, AAB builds, listing requirements and testing.

## Pull request APKs

For a pull request, add the `build-apk` label to request a downloadable debug
APK. The **Android debug APK** workflow runs unit tests and lint before building,
then links the APK artifact in its job summary and a PR comment for branches in
this repository. Download and extract the artifact
to obtain `app-debug.apk` and its SHA-256 checksum. New commits to a labelled PR
trigger a fresh build. Without the label, Android PRs still run tests, lint,
the release size check and device coverage. Only the emulator jobs need a debug
APK on those PRs. Pushes to main and manual runs still publish debug APKs.

CI measures the shrunk release APK against a 5 MB (5,000,000 byte) download
budget. For labelled PRs, the comment shows the debug APK size and the unsigned
release APK size and change from `main`. CI builds both release APKs with the
same update alert setting as the signed preview. The preview release workflow
checks the final signed APK before publishing.

## Member screen source layout

Member feature screens have dedicated packages below
`app/src/main/java/org/trustroots/android/ui`, including `account`, `circles`,
`contacts`, `conversation`, `editprofile`, `experience`, `hostdetail`,
`hostmap`, `hostoffer`, `inbox`, `membersearch`, `menu`, `profile`, `search`
and `signin`. Feature-specific actions, sections and supporting UI live beside
their screen; shared artwork, form navigation, inset and failure helpers,
language labels and message timestamps live in `ui/common`. The root
`TrustrootsApp` hosts shell and destination navigation, while the embedded
browser remains a shared platform component.

Further native Android screen and navigation work is tracked in
[issue #3234](https://github.com/Trustroots/trustroots/issues/3234); this source
layout description does not imply that the issue or its verification is
complete.

## Search controls

Circle and conversation filters update as you type; their Clear buttons restore
the loaded list immediately. Member and place searches use the keyboard Search
action or the green search button. Clear removes member results and errors, or
dismisses place suggestions while keeping the current map and filters. Results
from an old query cannot repopulate a cleared member search or move the map.

## Blocked conversations

If another member blocks you, the conversation stays in Messages. When you
block a member, their thread moves out of your inbox. To reopen it, choose
**Menu → Account → Blocked members → View past messages**. This option only
appears if the conversation contains at least one message.

While a block is in effect, either member can read older messages and use
**Report** to contact Trustroots support. The conversation shows a neutral
notice and hides the profile link, composer, hosting controls and quick replies.

## Build and verify locally

The app follows the device appearance setting and uses the matching Trustroots
light or dark colour scheme. With Android Studio's bundled JDK selected, run:

```sh
./gradlew testDebugUnitTest lintDebug assembleDebug
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. The
sign-in screen shows its build date; the signed-in menu also shows the exact API
server in use.

The native Android app currently supports sign-in, circle browsing and
membership with artwork, map-based host search, username search and profile
viewing and editing with pictures and hosting details, inbox and conversation
messaging, and account sign-out. Experiences and the remaining account features
are still being built. The host map uses
OpenStreetMap tiles with visible attribution and a local tile cache. To use
Mapbox Streets tiles in a build, provide a public token authorised for this
Android app without committing it:

```sh
TRUSTROOTS_MAPBOX_TOKEN=pk.your-token ./gradlew assembleDebug
```

The same token can be set with `-PtrustrootsMapboxToken=...`. Without a token,
the app uses OpenStreetMap tiles. The app also keeps a small encrypted,
account-scoped offline cache of recent map results, up to three inbox pages and
the latest 100 messages in up to twelve recently opened conversations,
the member's own profile and eight recently viewed profiles. It labels saved
data when a network failure triggers the offline fallback. Circle images have
a separate, limited disk cache. Signing out clears the private response cache.
To run
the native UI tests on a connected Android device:

```sh
./gradlew -PtrustrootsApiUrl=http://127.0.0.1:38081 connectedDebugAndroidTest
```

The localhost override lets public API wrappers use the device-test fixtures.
The relay integration tests use MockWebServer to exercise real WebSocket
connections locally; this dependency is only included in JVM tests. The Android
geocoder adapter is tested offline with Robolectric, also confined to JVM tests.
Its runtime is pinned to API 35 so these tests continue to run with JDK 17.

The Android debug APK workflow builds coverage APKs and runs JVM tests once,
then runs the full API 36 suite in four shards on separate runners alongside the
API 32 compatibility journeys. All five device jobs install the same APKs; the
final report uses the original compiled classes and JVM probes without rebuilding.
Missing or empty shard results fail the final coverage check. The workflow publishes
combined line and branch coverage tables
in its job summary. The report includes every production package and source file,
including untested files; only generated R and BuildConfig classes are excluded.
JaCoCo applies its standard Kotlin bytecode filters. The report tool additionally
recognises narrow compiler-generated instruction patterns, including exhaustive
Compose switch fallbacks, implicit coroutine completion and straight-line
callable-reference forwarding. It keeps application instructions and branches
measured. The pinned JaCoCo filter factory is extended before source aggregation;
regression tests verify positive matches and similar application code that must
remain counted. Compiler-owned captured-state mask decisions inside Compose
remember regions are corrected only after validating the hidden mask parameters,
derived locals and cache structure. Branch differences must reconcile with the
audited decisions; application conditions remain measured. Missing class/probe
matches or unexplained counter differences fail the report. Coverage instrumentation is
opt-in and does not affect ordinary debug or release builds. To generate the
API 36 report locally, with localhost configured for the offline adapter journeys:

```sh
./gradlew -PtrustrootsCoverage=true -PtrustrootsApiUrl=http://127.0.0.1:38081 debugCoverageTable
python3 scripts/coverage-ratchet.py app/build/reports/coverage/debug/coverage.xml coverage-baseline.json
python3 -m unittest discover -s scripts
```

CI also runs seven selected notification, preview-update, offline cache, session
store and WebView compatibility journeys on API 32, using the same already-built
APKs, then merges those probes into the report. The collector removes the
`org.trustroots.android.debug` app package when it is installed so these journeys
start with clean app data, including on an AVD that has been used before. It
does not reset the emulator or remove other packages. To reproduce that combined
report, stop the API 36 emulator and connect a dedicated API 32 debug emulator
after the full run above, then run:

```sh
bash scripts/collect-legacy-coverage.sh
./gradlew -PtrustrootsCoverage=true -PtrustrootsApiUrl=http://127.0.0.1:38081 debugCoverageTable -x testDebugUnitTest -x connectedDebugAndroidTest -x compileDebugKotlin -x compileDebugJavaWithJavac
python3 scripts/coverage-ratchet.py app/build/reports/coverage/debug/coverage.xml coverage-baseline.json
```

The compatibility pass reuses the compiled classes and APKs because rebuilding
between Android versions can change class identities. The localhost API and
UnifiedPush distributor fixture belong to device tests; the fake distributor is
disabled outside its journey and is absent from the application APK.

The generated table is `app/build/reports/coverage/debug/coverage.md`; the corrected
XML is `coverage.xml`, the original XML is `coverage-raw.xml`, and
`generated-code-audit.txt` identifies each corrected bytecode sequence. The HTML
report under `html/index.html` shows the raw JaCoCo measurement. CI uploads
these reports with the test results. The debug-only shared Compose pilot runs
its own device journey outside the native app coverage calculation. The global line and branch coverage ratios
must not fall below `coverage-baseline.json`; comparisons use exact counters, not
the table's rounded percentages. Per-file figures are informational. The baseline
is measured with all unit and device tests, so do not use a filtered test run to
update it.

Both saved floors require 100% coverage. The saved `branchMargin` is zero, so
baseline updates retain complete line and branch coverage without an allowance.
Use complete unit and device execution data from matching application bytecode
when updating the baseline; unchanged classes may reuse their verified CI probes.
The report generator rejects mismatched class identities, and baseline updates
cannot lower an existing floor.

When coverage improves, raise the baseline and commit it with the change:

```sh
python3 scripts/coverage-ratchet.py app/build/reports/coverage/debug/coverage.xml coverage-baseline.json --update
```

The update refuses regressions. CI also compares the checked-in floor with the
base commit's baseline, preventing a baseline edit from silently lowering it.

For only the design regression journeys, without collecting full-suite coverage:

```sh
./gradlew connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=org.trustroots.android.ui.DesignFixesJourneyTest,org.trustroots.android.ui.CirclesJourneyTest,org.trustroots.android.ui.MemberNavigationBarJourneyTest
```

When a phone and emulator are both connected, build the test APK and target the
emulator explicitly:

```sh
./gradlew assembleDebug assembleDebugAndroidTest
adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5554 install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb -s emulator-5554 shell am instrument -w org.trustroots.android.debug.test/androidx.test.runner.AndroidJUnitRunner
```

## Nostr keys

Use **Account → Nostr key** to generate a local identity or import a private key
as an `nsec` or 64 hexadecimal characters. The public key (`npub`) can be copied.
Backing up the private key requires the phone's screen-lock credential. The app
hides the backup when it goes into the background.

The local key is encrypted using Android Keystore and belongs to the current
Trustroots server and account. Signing out retains it for the next sign-in.
Removing the local key requires confirmation and keeps the profile link.
The profile key is shown when the server includes it in the mobile profile
response. Choose **Link local key to profile** to sign the server's ownership
challenge. Replacing or unlinking the profile key requires confirmation.

To link a key held by an external signer, paste its `bunker://` connection into
**Signer connection** in Account, select **Link profile with an external signer**,
then confirm the public key returned by the signer. The app uses the first secure
relay in the connection and closes the session after receiving the proof.

To use the phone as the signer, open **Account → Nostr signing** with a local
key, then scan or paste the Trustroots profile editor’s Nostr Connect link.
Review the client and approve the profile-link request on the phone.

Open **Profile → Radio** to use the local key in the embedded browser. Link
the same public key to your Trustroots profile and sign in on the Radio page
if the website asks. NIP-07 public-key lookup and event signing are available
to top-level Trustroots and Hitchwiki HTTPS pages on port 443 while the native
session is active. This requires an Android System WebView that supports
origin-aware messages and document-start scripts. See
[#3633](https://github.com/Trustroots/trustroots/issues/3633) for live Radio
verification and remote signing.
