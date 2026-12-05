# database-platform Specification

## Purpose

TBD - created by archiving change upgrade-mongoose-6. Update Purpose after archive.

## Requirements

### Requirement: Mongoose and direct MongoDB client alignment

The application SHALL use Mongoose 6 with the MongoDB 4 driver used by its
direct database integrations while continuing to support the deployed MongoDB
4.4 server.

#### Scenario: Application and worker start

- **WHEN** the application and worker connect to MongoDB 4.4
- **THEN** models, sessions and background jobs use compatible client interfaces

### Requirement: Existing document behaviour

The ORM migration SHALL preserve existing document queries, validation,
indexing and persistence behaviour for member and messaging flows.

#### Scenario: Existing member completes a database-backed flow

- **WHEN** a member uses an existing database-backed feature after deployment
- **THEN** the feature reads and writes the same documents without data migration

### Requirement: Shared storage for targeted request limits

The system SHALL record targeted request counters in MongoDB using atomic increments that remain consistent across application instances. Counter documents SHALL contain only keyed digests for identities, expire at the end of a bounded window, and be cleaned up by a TTL index. Production deployment SHALL create the TTL index before enabling request limits. Test policies SHALL permit existing localhost test suites to run without exhausting limits.

#### Scenario: Concurrent instances update one counter

- **WHEN** concurrent application instances record requests for the same key and window
- **THEN** each request contributes exactly once to the shared count

#### Scenario: A counter window ends

- **WHEN** a counter reaches its expiry time
- **THEN** later requests use a new window and MongoDB can remove the expired document

#### Scenario: Counter storage fails

- **WHEN** MongoDB cannot record a targeted request
- **THEN** the request fails closed with HTTP 503
- **AND** the response does not expose the raw limiting identity or database error

### Requirement: Agenda delivery job retention

The worker SHALL periodically delete at most 5,000 eligible documents per run from the live Agenda queue. Eligible documents SHALL be unlocked, enabled, unscheduled, non-recurring `send email`, `deliver signup reminder` or legacy `send push message` jobs with a recorded finish or terminal failure older than 90 days. Eligibility SHALL be rechecked when deleting each batch.

#### Scenario: Old terminal delivery jobs accumulate

- **WHEN** the worker runs scheduled retention
- **THEN** it deletes eligible terminal job records in bounded batches, including legacy failures that only have a failure timestamp
- **AND** it preserves delivery history within the last 90 days

#### Scenario: A job is still actionable

- **WHEN** a delivery job is queued, scheduled for retry, locked, disabled, recurring or lacks a terminal timestamp
- **THEN** the worker preserves it

### Requirement: Oldest Agenda delivery jobs are pruned first

The worker SHALL fill each retention batch from the oldest eligible records across delivery job types, ordering each job by its most recent completion or terminal failure.

#### Scenario: An eligible backlog exceeds one batch

- **WHEN** old terminal deliveries exceed the batch limit
- **THEN** the worker selects the oldest eligible terminal records before newer ones

### Requirement: Guarded feature compatibility advancement

FCV advancement SHALL be explicitly invoked with a valid sequential source and
target. The operator tool SHALL verify that the live binary is at the requested
target version and the live FCV equals the requested source before applying an
FCV change, then verify the resulting value. Binary upgrades and FCV changes
SHALL NOT run automatically during application startup.

The FCV command SHALL be restricted to a standalone endpoint unless the tool
can verify all members of another topology before mutation.

#### Scenario: FCV differs from the requested source

- **WHEN** an operator requests an FCV transition whose source differs from the
  live FCV
- **THEN** the tool reports a sanitized failed precondition
- **AND** the database FCV remains unchanged
