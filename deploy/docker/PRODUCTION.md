# Production Docker operations

After an upgrade or database restore, run the circle discovery index maintenance
command from the production Compose directory.

```bash
docker compose exec -T webapp node ./bin/db-maintenance/ensure-circle-discovery-indexes.mts
```

Production disables automatic index creation, and circle member discovery can
exceed its query time limit when the indexes are missing. The command is
idempotent and only creates the two required indexes.

The retired database migrations remain in Git history at
`5ec71e146e7de5ed3a0b47b22a014a4ef9aebd9d` under `migrations/archived/`.
List the archived files with `git ls-tree -r --name-only 5ec71e146 -- migrations/archived`.

GitHub Actions validates production image builds on pull requests and publishes
`linux/amd64` images tagged `latest` and `git-<short-commit>` to GHCR after
code-bearing pushes to `main`.

Production publishing requires the Actions variable `GHCR_PRODUCTION_USERNAME`
and secret `GHCR_PRODUCTION_TOKEN`. The token must be a classic personal access
token with `write:packages` and write access to `trustrootsops/trustroots`.

To build and push manually from a clean `main` checkout:

```bash
./deploy/docker/dockerBuild.sh
```

The script builds and pushes both tags, with a ten-second cancellation window
before pushing. You need write access to the registry.

Alternatively, to build the production image directly from the repo root:

```bash
docker build \
  --build-arg "TRUSTROOTS_BUILD_COMMIT=$(git rev-parse HEAD)" \
  --build-arg "TRUSTROOTS_BUILD_COMMITTED_AT=$(git log -1 --format=%cI)" \
  --build-arg "TRUSTROOTS_BUILD_BRANCH=$(git rev-parse --abbrev-ref HEAD)" \
  -f ./production.Dockerfile . \
  -t ghcr.io/trustrootsops/trustroots:latest
```

## Conversation meeting confirmations

Build the unique member-pair index from the production Compose directory before
serving traffic on a new deployment.

```bash
docker compose exec -T webapp node ./bin/db-maintenance/ensure-indexes.mts Relationship
```

The web app also ensures the index before the first confirmation write.

## Nostr service identity

The Nostr service identity uses `TRUSTROOTS_NOSTR_SERVICE_NSEC` in the webapp
container. `TRUSTROOTS_NOSTR_EXPORT_NSEC` remains a fallback during rollout.
Keep the secret in the deployment environment. The production image forwards
both variable names through Nginx to Passenger.

Once the webapp is deployed, open `/admin/nostr` as an administrator and select
**Publish Trustroots profile**. The public NIP-05 lookup at
`/.well-known/nostr.json?name=_` should return the signer's public key in hex.
Circle chat also needs a relay release that accepts the domain identity.

## Production resilience

Before upgrading, confirm that both services share the same
[session configuration](../../docs/Server.md#production-session-configuration).
The repository Compose file passes `TRUSTROOTS_SESSION_SECRET` to both services.
If using a separate Compose file, set it for both services or keep the existing
`sessionSecret` in their shared `local.js`. Preflight compares the Compose
values. Each service validates its effective setting at startup.

Before deploying administrator MFA, provide the same dedicated
`MFA_ENCRYPTION_KEY` to both `webapp` and `worker`. It must be the canonical
base64 encoding of a random 32-byte key; the generation and backup procedure
is documented in [Server.md](../../docs/Server.md#authenticator-mfa-encryption-key).
The shared Compose environment passes it to both services, including the worker
when it sets `NODE_ENV`. Production hosts with a separate Compose file must add
the variable to each application service's environment there as well. Keep the
value in the deployment secret store or protected Compose environment file.
Deployment preflight validates the desired key configuration without printing
it, before pulling or replacing images. Rollback retains the existing storage
and logging checks and can restore a previous image without requiring this new
configuration.

Application telemetry is best effort: statistics callbacks acknowledge local
validation, not InfluxDB persistence. Outstanding writes are capped at 32;
InfluxDB requests use a two-second timeout without retries. Daily statistics
jobs use the delivery-aware API. Lost telemetry is not replayed.

MongoDB, webapp and worker explicitly use Docker's rotated `local` logging driver
(three files of 10 MB per container). Read logs with `docker compose logs`.
Production hosts using a separate Compose file, such as
`/var/local/tr-deploy/compose.yml`, must apply this configuration there too,
replacing each service's existing logging block rather than inheriting a host
Loki driver:

```yaml
logging:
  driver: local
  options:
    max-size: '10m'
    max-file: '3'
```

Apply local logging to other services that inherit Loki logging too. Recreate
existing containers to apply the change; recreating MongoDB interrupts database
access and should be scheduled appropriately. This does not unblock containers
already stuck in the old driver. Recover Docker before recreating them. Logs
remain local and are not sent to Loki; no application image rebuild is needed. A separate Grafana Alloy collector
can ship Docker logs to Loki without coupling remote delivery to shutdown.

For HTTPS behind a trusted frontend proxy, the deployment-owned `local.js`
must specify `https: true`, the canonical `domain` (without a scheme), and
`sessionProxy: true`. The frontend must overwrite `X-Forwarded-Proto` and prevent
untrusted direct access to the app. Keep CSRF protection enabled.

### Require media storage at boot

Ensure `/etc/fstab` specifies the filesystem type, for example:

```text
/dev/disk/by-id/YOUR_MEDIA_VOLUME /mnt/media ext4 defaults 0 2
```

On a dedicated production Docker host, run `sudo systemctl edit docker.service`
and add:

```ini
[Unit]
RequiresMountsFor=/mnt/media
BindsTo=mnt-media.mount
After=mnt-media.mount
```

Then run `sudo systemctl daemon-reload`. This deliberately makes **all Docker
services on that host** depend on the media mount and stops Docker if systemd
observes the mount disappearing. Apply it during a maintenance window. Do not
restart Docker until the correct volume is mounted. Verify with
`findmnt /mnt/media`; never format an existing media volume to repair a mount.

### Checked deployments and rollback

Install Python 3.9 or newer and copy `production-deploy.py` to the deployment
host. Run as an operator with Docker access (or through `sudo`). The script
expects the existing `webapp`, `worker`, and `mongodb` services, the photo
bind mount at `/home/app/trustroots/public/uploads-profile`, and the circle
image bind mount at `/home/app/trustroots/public/uploads-circle`. Circle images
committed with the application are copied into that mount on container start
when the files are missing. Files already in the mount, including administrator
uploads, are left in place, so a new deploy does not discard them. Create the
directory on the media mount before the first deploy that includes this check.

```bash
sudo python3 production-deploy.py preflight \
  --compose /var/local/tr-deploy/compose.yml \
  --media-mount /mnt/media --url https://www.trustroots.org
sudo python3 production-deploy.py deploy \
  --compose /var/local/tr-deploy/compose.yml \
  --media-mount /mnt/media --url https://www.trustroots.org
```

Deployment checks Compose configuration, required media storage, local logging,
HTTPS session settings and MongoDB connectivity before pulling. Use a dedicated
non-admin verification account with no personal data: the script prompts for
its username and password, checks readiness and a real login/session round trip,
signs out and confirms the same client now sees an anonymous session.
For automation supply `TRUSTROOTS_DEPLOY_USERNAME` and
`TRUSTROOTS_DEPLOY_PASSWORD` through the runner's secret environment; never put
the password in command-line arguments. Account rate limits still apply.

Local logging must include explicit positive `max-size` (an integer followed by
`k`, `m` or `g`) and `max-file` (an integer) options. Preflight also inspects all
existing webapp, worker and MongoDB containers, including stopped containers,
with a 15-second timeout per Docker inspection. Editing Compose does not change
existing containers' logging. If one still uses Loki or lacks explicit rotation
limits, deployment and rollback stop before pulling or replacing anything.
Migrate those containers separately during an agreed maintenance window, then
rerun preflight. A successful check does not migrate logging for you.

The script tags both previous image IDs with `<project>-<service>-rollback:previous`,
saves them in `.trustroots-previous-images.json` beside Compose, and uses immutable
IDs during replacement. It serialises invocations with a file lock and restores
previous images if replacement or verification fails. Rollback itself can fail
if Docker, storage, or the previous image is broken; inspect the result rather
than assuming recovery. Container replacement interrupts active work and does
not undo database migrations. Worker verification checks running state only.

Explicit rollback uses saved image IDs without pulling or needing a healthy
current application:

```bash
sudo python3 production-deploy.py rollback \
  --compose /var/local/tr-deploy/compose.yml \
  --media-mount /mnt/media --url https://www.trustroots.org
```

Do not run the old update script concurrently. These safeguards require adopting
the script and configuration on the production host; an image update alone does
not change mounts, logging, proxy configuration or systemd dependencies.

### Deployment success receipts

The helper stores one JSON receipt per deployment attempt in
`.trustroots-deployment-events/` beside Compose. Keep this directory on durable
storage with the Compose file and restrict access to deployment operators.
The existing lock serialises invocations using that Compose directory. All
operators must use the same directory; this is not a lock across deployment
hosts or independent Compose copies.

An attempt is saved with a UUID, action, public origin, intended immutable image
IDs and UTC start time **before** containers are replaced. After readiness and
login verification, the helper records `status: succeeded`, the running webapp's
full `TRUSTROOTS_BUILD_COMMIT` as `buildCommit`, and `readinessSucceededAt`.
That timestamp is the verification time, separate from the commit timestamp.
It confirms the checks described above, including only running-state checks for
the worker. It does not confirm SMTP acceptance or inbox delivery.

Adopting this helper creates no historical receipts. The first checked deployment
creates the first event. Every subsequent `deploy` and explicit `rollback`
creates a new event, including redeploying the same images. Ordinary app/worker
restarts create no event. Failed attempts are marked `failed`; automatic
restoration of previous images does not announce a successful deployment of the
failed version. Interrupted attempts remain `pending`.

If the initial receipt cannot be persisted, replacement stops. A completion
failure (including missing/invalid build metadata) prints a warning with the
event UUID and leaves the verified containers running. Monitor deployment output
for these warnings. Preserve the pending receipt, repair storage or metadata,
and recheck it using:

```bash
sudo python3 production-deploy.py record-success \
  --event-id 11111111-2222-4333-8444-555555555555 \
  --compose /var/local/tr-deploy/compose.yml \
  --media-mount /mnt/media --url https://www.trustroots.org
```

Use the UUID printed for the actual attempt. Recovery acquires the same lock,
requires the saved origin and both intended image IDs to match, and repeats
readiness/login checks before completing the existing receipt. Its timestamp
reflects this new verification. Repeating recovery of a completed event leaves
it unchanged. Failed events cannot be recovered; perform a new checked deployment
instead. If recording failure itself warned, investigate the deployment outcome
before attempting recovery. Do not edit failed receipts into successes.

#### Preview deployment notification recipients

From the deployment's Compose directory, run this against an updated production
webapp image with its usual database and mail configuration:

```sh
docker compose exec -T webapp node bin/preview-deployment-notification-recipients.mts
```

The command requires `TRUSTROOTS_DEPLOYMENT_TIER=production`, a production Node
runtime, the configured domain `trustroots.org` or `www.trustroots.org`, and
effective live mail. It exits unsuccessfully if a gate fails or the preview
cannot complete.

The count includes public accounts (the application's email confirmation flag)
with either `welcome-team` or `admin`. Suspended accounts and removed accounts
are excluded. Only the current email field is used. The preview trims and
lowercases it, excludes syntactically invalid addresses and counts each
destination once. It prints no addresses and does not verify inbox delivery.

#### Queue and verify deployment notifications

Install this version of the host helper and deploy compatible app and worker
images. Set the explicit production tier and live mail mode on both services.
Before the first rollout, run the recipient preview above from the production
Compose directory and verify that its output gives a count without listing
addresses. The first successful deployment using the updated helper starts
notifications. Previous receipts are left alone unless an operator explicitly
selects one for recovery.

After the helper saves a successful receipt for the canonical production origin,
it runs the handoff in the worker container. The worker's production and live
mail gates apply both to queueing and to delivery. The handoff records the
destination snapshot and queueing progress in MongoDB under the receipt UUID.
Agenda processes one job per destination using the regular SMTP handler. A
same-version redeploy or a verified explicit rollback gets a new UUID and
notification. Automatic restoration after a failed deployment creates no
notification. Ordinary container restarts create no receipts or notifications.

Check deployment output for `Deployment notification queueing complete` and
the destination count. A count of zero means there were no eligible destinations
in the snapshot. To verify the first send, check worker logs for the
`send deployment notification email` job outcome and ask an eligible team member
to confirm receipt and the commit link, readiness time and live mode in the
message. Queueing confirms MongoDB accepted the job. A successful worker job
indicates SMTP acceptance. Inbox receipt is a separate check. Keep the independent
failure monitoring and the inbox canary tracked in
[#3500](https://github.com/Trustroots/trustroots/issues/3500).

#### Recover deployment notifications

A handoff warning contains the receipt UUID. The deployment remains verified.
Check the worker image and its live mail mode, and confirm MongoDB is reachable.
After resolving the failure, resume that same receipt from the Compose directory:

```bash
sudo python3 production-deploy.py notify-success \
  --event-id 11111111-2222-4333-8444-555555555555 \
  --compose /var/local/tr-deploy/compose.yml \
  --url https://www.trustroots.org
```

This command uses the current worker and requires a completed receipt with the
matching origin. It needs no verification-account credentials. If the receipt is
pending, use `record-success` first to repeat readiness checks. If a rollback
uses an older image without the handoff command, preserve the receipt and resume
after a compatible worker is available. Let operators know if that notification
will arrive late. Preserve Agenda jobs and their progress records during handoff
recovery, including jobs that already ran. Keep database access restricted,
since the saved destination snapshot and Agenda jobs contain addresses.

For delivery failures after queueing completes, inspect the worker log and the
Agenda job by ID. Resolve the cause and retry the existing failed job through
the private jobs dashboard if another attempt is appropriate. Running
`notify-success` resumes queueing only. Check provider events before retrying
an ambiguous SMTP failure. If the SMTP provider accepted a message before a
connection failure or worker interruption, a retry can produce a duplicate.

### Adopt independent log shipping

Keep the optional collector in its own Compose project or systemd service. Do
not add it to `depends_on` for the application, worker or database. Each of those
containers must retain rotated local logging even when the collector is stopped.
Read through the Docker API; do not tail Docker's internal local-driver files.
See [Docker's local logging documentation](https://docs.docker.com/engine/logging/drivers/local/).

Before enabling a collector, configure finite HTTP connection/request timeouts,
retry limits, queue/disk limits, CPU and memory limits, and rotation for its own
logs. Dropping telemetry when those limits are reached is preferable to filling
the host disk. Use a service allowlist and exclude secrets from labels. Treat
Docker socket access as privileged even with a read-only bind mount; isolate the
collector and use a restricted API proxy where available. Keep endpoint
credentials in deployment-owned secret files, outside this repository.

### Rehearse telemetry outages

Use a staging deployment and a verification account with fictional data. Record
the Compose revision and image IDs, plus the observed duration and outcome of
each check. Keep host addresses, credentials and incident records private.

1. Inspect the desired Compose logging and existing containers with `preflight`.
   Deliberately leave a staging container on the remote driver while Compose
   specifies local logging; verify preflight rejects it before an image pull or
   replacement. Restore rotated local logging before continuing.
2. Stop the separate collector and make its telemetry endpoints unavailable in
   the staging environment. Check its retry/queue/resource limits when restarted.
   Do not block the application's database or frontend proxy.
3. With remote telemetry still unavailable, start and stop the application and
   worker, then run the checked deployment and login/session verification. Confirm
   their logs remain readable through `docker compose logs`, new containers retain
   local logging, and replacement finishes without waiting for remote delivery.
   Test a MongoDB restart only during a planned staging database interruption.
4. Make InfluxDB unavailable and verify login and another member action complete.
   Check that background statistics jobs report delivery failure without delaying
   member requests. Lost best-effort statistics are not replayed.
5. Stall or block the analytics host in a browser and verify document readiness,
   login and session persistence. Repeat with `umami: { enabled: false }` and a
   fresh page load.
6. Restore telemetry and confirm the collector resumes within its configured
   bounds. Inspect local disk usage and collector errors. If the collector remains
   unhealthy, leave it stopped while the application continues using local logs.

If Docker commands already hang in an old logging driver, stop the deployment
attempt and recover Docker during a maintenance window. Do not repeatedly run
replacement, remove database storage, or delete Docker's internal log files.
After recovery, recreate affected containers with local logging and rerun
preflight. Verify rollback separately using the saved immutable image IDs.

The repository tests simulate stale remote logging, invalid rotation limits,
Docker timeouts and failed deployment recovery without touching containers:

```bash
python3 deploy/docker/test-production-deploy.py
```

These checks do not certify a production host. Track collector adoption and the
staging outage rehearsal against issue #3038 before marking the operational work
complete.

### Analytics outages

Umami loads asynchronously and does not gate document readiness or login.
Operators can disable script loading during an outage by adding
`umami: { enabled: false }` to deployment-owned `local.js` and restarting the
webapp. Failed external requests may still appear in browser network diagnostics;
they are not application failures. Existing trackers already loaded in an open
browser tab are removed only when the page reloads.

### Outgoing email mode

Existing deployments with `NODE_ENV=production` and `domain` set to
`trustroots.org` or `www.trustroots.org` retain live SMTP delivery when
`TRUSTROOTS_DEPLOYMENT_TIER` is unset. An explicit non-production tier disables
live mail even if the production domain was copied into the configuration.
Set `TRUSTROOTS_DEPLOYMENT_TIER=staging` on staging deployments.
`TRUSTROOTS_MAIL_MODE=capture` always selects the non-sending JSON transport.

For production, explicitly setting `TRUSTROOTS_DEPLOYMENT_TIER=production` and
`TRUSTROOTS_MAIL_MODE=live` makes the deployment intent clear. Apply these settings
to both webapp and worker. Captured email jobs may already be marked completed;
after restoring delivery, request a fresh confirmation email rather than
replaying all completed jobs.

#### Validate and observe the production mail transport

The deployment-owned Compose file must pass these settings to **both** webapp
and worker (merge them into each service's existing environment block):

```yaml
services:
  webapp:
    environment:
      TRUSTROOTS_DEPLOYMENT_TIER: production
      TRUSTROOTS_MAIL_MODE: live
  worker:
    environment:
      NODE_ENV: production
      TRUSTROOTS_DEPLOYMENT_TIER: production
      TRUSTROOTS_MAIL_MODE: live
```

The repository's `prod` Compose profile is for local image testing and does not
set live mail defaults. Recreate the production app containers after changing
host Compose settings; editing the file alone does not update running processes.

Live mode requires an explicit SMTP `host`, provider `service`, or `smtp://` /
`smtps://` connection `url` in `mailer.options`. JSON, stream, sendmail, SES and
custom transports are rejected before startup can process jobs. If development
configuration was copied, remove its `jsonTransport: true` setting or explicitly
set it to `false`. Configuration errors never include the connection URL.

Both processes report `[Mail] mode=live`, `mode=allowlist`, or
`mode=capture; outgoing delivery disabled` at configuration startup. Check both
with `docker compose logs webapp worker`. These lines describe local transport
selection; they do not verify SMTP credentials, provider acceptance, or inbox
receipt. Use the SMTP and inbox probes below after deployment.

For intentional maintenance capture, explicitly set
`TRUSTROOTS_MAIL_MODE=capture` on both services and recreate them. This remains
permitted even on production and reports disabled delivery. Captured jobs may
complete and are not replayed automatically. Restore `live`, recreate the
services and check their startup mode when maintenance ends.

### SparkPost admin diagnostics

`/admin/sparkpost` is an administrator diagnostics page adapted from ROmongous's
email metrics overview. Set `SPARKPOST_API_KEY` in the webapp environment with
read-only Metrics and Message Events API access. It is never returned to the
browser. `SPARKPOST_API_BASE` defaults to `https://api.eu.sparkpost.com`; the
US endpoint `https://api.sparkpost.com` is also supported. SMTP settings are
independent and are not used as an API key fallback.

Daily UTC application counts use the current database, not a dump. Provider
metrics cover the configured account. Event detail is limited to the last
10 days, with 100 events per page and an option to load every available page.
Administrators can inspect subjects, recipient addresses and account matches;
email bodies are not returned.

The interruption preview uses `yyyy-mm-dd hh:mm` (24-hour UTC). It defaults
to the reported October 2026 incident window, with both bounds editable. Future
bounds are clamped to now and the adjusted values are shown. The resulting
inclusive/exclusive window must have its start before its end and span at most
31 days. It inspects up to 1,000 successfully completed `send email` jobs and
counts accounts created in that window that still await confirmation, excluding
suspended and shadowbanned accounts. These are unverified candidates: completion
can mean either delivery submission or capture, provider records are not matched
to jobs, and deleted jobs cannot be recovered by this view. It does not send,
replay, update tokens or reset reminder counters.

### Selected email recovery

The daily inspector now pages through all available provider event types. Subject,
recipient and event history identify provider email activity; matching a current
email address to an account does not identify a particular private message.
Delivery/injection concern sending; opens/clicks may concern older messages.
Provider retention remains 10 days.

Use the daily application-event list or **Review unconfirmed accounts** in an
interruption preview to select recovery candidates. Select-all covers only the
displayed page. Review recipients before queueing fresh confirmation links or
current unread-message reminders. Sending requires live production mail and
rechecks confirmation, read, reply, role and blocking state. Reminders are limited
to unreplied unread conversations aged between 10 minutes and 30 days, with no
more than 50 unread messages. Queued is not proof of delivery.

`emailRecovery` retains actor, candidate key and outcome using MongoDB's unique
`_id` to prevent repeated/concurrent submissions. A queued or uncertain claim
cannot be retried from this UI. Investigate the queue/provider outcome before any
manual correction. Normal account resend remains available to members. Email
bodies are generated from current application state, never replayed from provider
records. Previewing or opening a list does not send mail.

### Queued email reliability

Run the worker checks from the directory containing the production Compose
project.

```bash
docker compose exec -T worker node bin/check-production-mail.mts verify
docker compose exec -T worker node bin/check-production-mail.mts queue
```

The deployment helper runs `verify` after application readiness on successful
production deployments and explicit rollbacks. A failed SMTP probe is printed
as a warning after the deployment receipt and leaves the webapp running and
the queue intact. Nodemailer checks SMTP connectivity, negotiation of configured
TLS and authentication when configured. Message acceptance and inbox receipt
are separate checks.

Configure the production monitoring runner to execute `queue` every minute and
send failures to the **production on-call** destination. Run the check from
outside the worker process so a stopped container also alerts. Use a 30-second
command timeout and alert if no result arrives for three minutes. Record the
JSON result, including pending mail count, retrying job count, oldest due age,
and the maximum completed attempt duration across the last 15 minutes.

| Alert | Trigger |
| --- | --- |
| Worker stalled | The worker's recovery job failed or last completed more than three minutes ago |
| Processing stalled | A send started over three minutes ago and has yet to finish or be rescheduled |
| Queue overdue | The oldest due email is at least two minutes late |
| Retry exhausted | At least one email exhausted retries in the last 15 minutes |
| SMTP authentication or configuration | At least one classified failure in the last 15 minutes |
| Unexpected capture | The production worker reports a mail mode other than `live` |

The command exits 1 for alert conditions. Deduplicate repeated alerts by
production service and alert name. During scheduled maintenance, route expected
capture alerts through the monitoring system's maintenance window.

#### Inbox canary

Create a dedicated, access-controlled mailbox with IMAPS on port 993. Do not
use a member account, the support inbox, an alias to a member, or an address
that automatically forwards to members. Set these variables in the worker's
deployment environment. Store the password in the deployment's secret store.

- `TRUSTROOTS_MAIL_CANARY_ADDRESS`
- `TRUSTROOTS_MAIL_CANARY_IMAP_HOST`
- `TRUSTROOTS_MAIL_CANARY_IMAP_USER`
- `TRUSTROOTS_MAIL_CANARY_IMAP_PASSWORD`

Have the production monitoring runner execute the following every 15 minutes
with a six-minute command timeout. Route command failures and missing scheduled
executions to the same production on-call destination.

```bash
docker compose exec -T worker node bin/check-production-mail.mts canary
```

Pass `--mail-canary` to `production-deploy.py deploy` or `rollback` for the
post-deployment check. Both triggers enqueue through the usual `send email` job.
The probe polls the dedicated `INBOX` for the unique subject and requires
receipt within five minutes. A shared MongoDB rate limit allows one enqueue
per ten minutes. If a scheduled check just ran, the deployment reports
`canary_rate_limited`; run another check after the limit expires if a
post-deployment receipt is needed. Purge old canaries with the mailbox's
retention policy.

#### Outage and recovery

1. Check the effective mail mode and queue status. Run the SMTP probe from the
   worker and compare the sanitised failure category and numeric SMTP reply
   with the provider's logs. Check the controlled inbox before declaring
   delivery restored.
2. Temporary SMTP replies and transient network failures get up to ten
   completed attempts. After the first failure, the next attempt is due in
   5–10 seconds. The delay range doubles after each failure up to 7.5–15
   minutes. Agenda persists the retry date with its failure count. Permanent
   recipient errors and permanent authentication or configuration failures
   stay terminal for inspection.
3. Leave scheduled retries in place after resolving the provider or worker
   outage. The worker reclaims an interrupted send when its ten-minute lock
   window has passed and the periodic recovery job runs. An interrupted
   attempt may already have been accepted by SMTP. The next send keeps the
   same Message-ID for correlation, and the provider or recipient may still
   receive a duplicate.
4. For a terminal failure, inspect the specific job's outcome and use the
   normal application flow for any replacement account-action email. Request
   a fresh signup confirmation, email change, password reset, or removal
   request. Newly queued account-action emails with known expiry and canaries
   are skipped after their deadlines. Older jobs may lack an expiry field.
   Avoid bulk replay of completed, captured, exhausted or legacy jobs.

The job log includes attempt number, job ID, mail mode, elapsed send time
on success, and a stable Message-ID for provider correlation. The log also
includes a provider-assigned Message-ID when Nodemailer reports one. The
canary reports inbox receipt using its own identifier.
