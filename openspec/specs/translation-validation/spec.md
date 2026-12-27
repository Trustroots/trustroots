# translation-validation Specification

## Purpose

Check changes from Weblate and other contributors before merging translations, without blocking them on unrelated legacy text.

## Requirements

### Requirement: Validate changed translations

Pull request CI SHALL check added and edited translation values against English sources and locale plural rules. It SHALL preserve placeholder, formatting tag and nesting checks, skip unchanged legacy values and allow equivalent plural migrations.

#### Scenario: An invalid contribution is submitted

- **WHEN** a translation changes a placeholder or uses an unknown key
- **THEN** the check fails with the affected locale, namespace and key

#### Scenario: Only unrelated legacy errors exist

- **WHEN** the changed translations are valid
- **THEN** unchanged legacy values do not block the contribution
