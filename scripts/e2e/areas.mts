import type { AreaResult } from './report-types.mts';
import path from 'path';

const AREA_BY_SPEC: Record<string, string> = {
  'integrated-account-access.spec.js': 'Authentication',
  'hashed-action-tokens.spec.js': 'Authentication',
  'csp.spec.js': 'Public pages',
  'signin-challenge.spec.js': 'Authentication',
  'react-recovery-pages.spec.js': 'Public pages',
  'react-member-connections.spec.js': 'Public pages',
  'react-contact-confirmation.spec.js': 'Public pages',
  'react-home-safety.spec.js': 'Public pages',
  'circles-react.spec.js': 'Member flows',
  'hitchhiking-circle-map.spec.js': 'Public pages',
  'webp-images.spec.js': 'Public pages',
  'member-entry-react.spec.js': 'Member flows',
  'auth-smoke.spec.js': 'Authentication',
  'signin-session.spec.js': 'Authentication',
  'route-permissions.spec.js': 'Authentication',
  'account-lifecycle.spec.js': 'Authentication',
  'account-email-tokens.spec.js': 'Authentication',
  'account-request-timeouts.spec.js': 'Authentication',
  'account-input-validation.spec.js': 'Authentication',
  'signup-and-support-limits.spec.js': 'Authentication',
  'account-settings.spec.js': 'Authentication',
  'staff-passkeys.spec.js': 'Authentication',
  'authenticated.spec.js': 'Member flows',
  'desktop-navigation.spec.js': 'Member flows',
  'profile-react.spec.js': 'Member flows',
  'member.spec.js': 'Member flows',
  'contacts-and-blocks.spec.js': 'Member flows',
  'offers-and-circles.spec.js': 'Member flows',
  'search-map-rendered.spec.js': 'Member flows',
  'public-pages.spec.js': 'Public pages',
  'faq-filter.spec.js': 'Public pages',
  'bootstrap-ui-regressions.spec.js': 'Public pages',
  'core-gaps.spec.js': 'Public pages',
  'support-categories.spec.js': 'Public pages',
  'statistics-availability.spec.js': 'Public pages',
  'footer.spec.js': 'Public pages',
  'nostr.spec.js': 'Nostr',
  'seeded-content.spec.js': 'Seeded content',
  'messages-api.spec.js': 'Messages',
  'reply-statistics.spec.js': 'Messages',
  'greeter-recognition.spec.js': 'Messages',
  'messages.spec.js': 'Messages',
  'message-actions.spec.js': 'Messages',
  'message-templates.spec.js': 'Messages',
  'messages-layout.spec.js': 'Messages',
  'experiences.spec.js': 'Experiences',
  'experience-actions.spec.js': 'Experiences',
  'experience-changes.spec.js': 'Experiences',
  'admin.spec.js': 'Admin',
  'admin-circles.spec.js': 'Admin',
  'admin-actions.spec.js': 'Admin',
  'admin-acquisition.spec.js': 'Admin',
  'support-team.spec.js': 'Admin',
  'admin-inspection.spec.js': 'Admin',
  'admin-location-corrections.spec.js': 'Admin',
  'admin-newsletter-api.spec.js': 'Admin',
  'admin-notes.spec.js': 'Admin',
  'admin-pages.spec.js': 'Admin',
  'admin-profile-navigation.spec.js': 'Admin',
  'admin-audit-filters.spec.js': 'Admin',
  'admin-reference-errors.spec.js': 'Admin',
  'admin-role-audit.spec.js': 'Admin',
  'admin-search.spec.js': 'Admin',
  'admin-role-links.spec.js': 'Admin',
  'auth.setup.js': 'Setup',
};

const DEFINED_AREAS = Array.from(
  new Set(Object.values(AREA_BY_SPEC).filter(area => area !== 'Setup')),
).sort();

function areaForSpec(specFile: string | undefined) {
  if (!specFile) {
    return 'Other';
  }

  const fileName = path
    .basename(specFile)
    .replace(/\.spec\.ts$/, '.spec.js')
    .replace(/auth\.setup\.mts$/, 'auth.setup.js');
  return AREA_BY_SPEC[fileName] || 'Other';
}

function computeAreaCoverage(byArea: Record<string, AreaResult> = {}) {
  const exercisedAreas = DEFINED_AREAS.filter(
    area => byArea[area] && byArea[area].total > 0,
  );
  const greenAreas = DEFINED_AREAS.filter(area => {
    const results = byArea[area];
    return (
      results && results.total > 0 && results.failed === 0 && results.passed > 0
    );
  });
  const defined = DEFINED_AREAS.length;

  return {
    defined,
    exercised: exercisedAreas.length,
    green: greenAreas.length,
    areaCoverage:
      defined > 0
        ? Number(((exercisedAreas.length / defined) * 100).toFixed(2))
        : 0,
    areaPassCoverage:
      defined > 0
        ? Number(((greenAreas.length / defined) * 100).toFixed(2))
        : 0,
  };
}

export { AREA_BY_SPEC, DEFINED_AREAS, areaForSpec, computeAreaCoverage };
