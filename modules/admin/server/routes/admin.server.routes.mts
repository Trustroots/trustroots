import { getChatActivity } from '../controllers/admin.chat-activity.server.controller.mts';
import { queueHealth } from '../controllers/admin.email.server.controller.mts';
import unsuspension from '../controllers/admin.unsuspend.server.controller.mts';
import gravatar from '../controllers/admin.gravatar.server.controller.mts';
import {
  getPhotoCheck,
  startPhotoCheck,
} from '../controllers/admin.gravatar-photo-check.server.controller.mts';
import { diagnostics as mongoDiagnostics } from '../controllers/admin.mongo.server.controller.mts';
import {
  diagnostics,
  recover,
} from '../controllers/admin.sparkpost.server.controller.mts';
import adminCircles from '../controllers/admin.circles.server.controller.mts';
import adminAcquisitionStories from './../controllers/admin.acquisition-stories.server.controller.mts';
import adminAuditLog from './../controllers/admin.audit-log.server.controller.mts';
import adminMessages from './../controllers/admin.messages.server.controller.mts';
import adminNewsletter from './../controllers/admin.newsletter.server.controller.mts';
import type { Express } from 'express';
import adminPolicy from './../policies/admin.server.policy.mts';
import {
  featureNote,
  reviseFeaturedNote,
  type FindPublicNip05Usernames,
  recordFeaturedNoteDeletion,
  removeFeaturedNote,
} from '../../../core/server/controllers/featured-nostr-notes.server.controller.mts';
import adminThreads from './../controllers/admin.threads.server.controller.mts';
import adminUsernameChanges from './../controllers/admin.username-changes.server.controller.mts';
import adminUsers from './../controllers/admin.users.server.controller.mts';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';
import { deleteMember } from '../controllers/admin.user-deletion.server.controller.mts';
import * as signupReviewRules from '../controllers/admin.signup-review-rules.server.controller.mts';
import adminDashboard from './../controllers/admin.dashboard.server.controller.mts';
import support from '../controllers/admin.support.server.controller.mts';
import networkConnections from '../controllers/admin.network-connections.server.controller.mts';
import adminNotes from './../controllers/admin.notes.server.controller.mts';
import adminReferenceThreads from './../controllers/admin.reference-threads.server.controller.mts';
import adminHackerspaces from './../controllers/admin.hackerspaces.server.controller.mts';
import adminLocationCorrections from '../controllers/admin.location-corrections.server.controller.mts';
import adminExperienceChanges from '../controllers/admin.experience-changes.server.controller.mts';
import {
  getServiceProfileStatus,
  publishServiceProfile,
} from '../controllers/admin.nostr-service.server.controller.mts';
import passkeyController from '../../../users/server/controllers/users.passkeys.server.controller.mts';
import targetedRequestLimit from '../../../core/server/middleware/targeted-request-limit.server.middleware.mts';
import {
  confirmAdminPasskey,
  confirmAdminPassword,
  elevateAdminSession,
  requireAdminElevation,
} from '../services/admin-elevation.server.service.mts';

type RouteHandler = (...args: never[]) => unknown;

interface RouteChain {
  all(...handlers: RouteHandler[]): RouteChain;
  delete(...handlers: RouteHandler[]): RouteChain;
  get(...handlers: RouteHandler[]): RouteChain;
  patch(...handlers: RouteHandler[]): RouteChain;
  post(...handlers: RouteHandler[]): RouteChain;
  put(...handlers: RouteHandler[]): RouteChain;
}

interface RouteApp {
  route(path: string): RouteChain;
}

/**
 * Module dependencies.
 */

const privileged = [adminPolicy.isAllowed, requireAdminElevation];

const registerRoutes = (
  expressApp: Express,
  memberData: readonly MemberDataProvider[],
  findPublicNip05Usernames: FindPublicNip05Usernames,
): void => {
  const app = expressApp as unknown as RouteApp;
  app
    .route('/api/admin/nostr/chat-activity')
    .all(adminPolicy.isAllowed)
    .get(getChatActivity);
  app
    .route('/api/admin/nostr/service-profile')
    .all(adminPolicy.isAllowed)
    .get(getServiceProfileStatus)
    .post(publishServiceProfile);
  app
    .route('/api/admin/nostr/featured-notes')
    .all(adminPolicy.isAllowed)
    .post(featureNote.bind(null, findPublicNip05Usernames));
  app
    .route('/api/admin/nostr/featured-notes/:id')
    .all(adminPolicy.isAllowed)
    .delete(removeFeaturedNote)
    .put(reviseFeaturedNote.bind(null, findPublicNip05Usernames));
  app
    .route('/api/admin/nostr/featured-notes/:id/deletion')
    .all(adminPolicy.isAllowed)
    .post(recordFeaturedNoteDeletion);
  app
    .route('/api/admin/user/unsuspend')
    .all(adminPolicy.isAllowed)
    .post(unsuspension.unsuspendMember);
  app
    .route('/api/admin/gravatar')
    .all(adminPolicy.isAllowed)
    .get(gravatar.list);
  app
    .route('/api/admin/gravatar/photo-check')
    .all(adminPolicy.isAllowed)
    .get(getPhotoCheck)
    .post(startPhotoCheck);
  app
    .route('/api/admin/support-flagged-members')
    .all(adminPolicy.isAllowed)
    .get(support.flaggedMembers);
  app
    .route('/api/admin/support-members/:memberId/flag')
    .all(adminPolicy.isAllowed)
    .patch(support.setFlag);
  app
    .route('/api/admin/signup-review-rules')
    .all(adminPolicy.isAllowed)
    .get(signupReviewRules.list)
    .put(signupReviewRules.save);
  app
    .route('/api/admin/email/queue-health')
    .all(adminPolicy.isAllowed)
    .get(queueHealth);
  app
    .route('/api/admin/sparkpost/recovery')
    .all(adminPolicy.isAllowed)
    .post(recover);
  app
    .route('/api/admin/sparkpost/:action')
    .all(adminPolicy.isAllowed)
    .get(diagnostics);
  app
    .route('/api/admin/mongo')
    .all(adminPolicy.isAllowed)
    .get(mongoDiagnostics);
  app
    .route('/api/admin/network-connections')
    .all(adminPolicy.isAllowed)
    .post(networkConnections.search);
  app
    .route('/api/admin/network-connections/:memberId')
    .all(adminPolicy.isAllowed)
    .get(networkConnections.history);
  app.route('/api/admin/support').all(adminPolicy.isAllowed).get(support.list);
  app
    .route('/api/admin/support/:requestId')
    .all(adminPolicy.isAllowed)
    .get(support.detail)
    .patch(support.setStatus);
  app
    .route('/api/admin/support/:requestId/conversation')
    .all(adminPolicy.isAllowed)
    .get(support.conversation);
  app
    .route('/api/admin/support/:requestId/replies')
    .all(adminPolicy.isAllowed)
    .post(support.reply);
  app
    .route('/api/admin/support/:requestId/replies/:messageId/retry')
    .all(adminPolicy.isAllowed)
    .post(support.retry);
  app
    .route('/api/admin/support/:requestId/repeated-messages')
    .all(...privileged)
    .get(support.reportRepeatedMessages);
  app
    .route('/api/admin/support/:requestId/:kind')
    .all(adminPolicy.isAllowed)
    .get(support.investigation);
  app
    .route('/api/admin/support-message-reviews/:reviewId')
    .all(adminPolicy.isAllowed)
    .get(support.messageThrottleReview);
  app
    .route('/api/admin/support-message-reviews/:reviewId/repeated-messages')
    .all(...privileged)
    .get(support.throttleRepeatedMessages);
  app
    .route('/api/admin/support-members')
    .all(adminPolicy.isAllowed)
    .get(support.searchMembers);
  app
    .route('/api/admin/support-members/:memberId/resend-confirmation')
    .all(adminPolicy.isAllowed)
    .post(
      adminAuditLog.record,
      adminAcquisitionStories.resendSupportConfirmation,
    );
  app
    .route('/api/admin/support-members/:memberId')
    .all(adminPolicy.isAllowed)
    .get(support.member);
  app
    .route('/api/admin/hackerspaces/signer')
    .all(adminPolicy.isAllowed)
    .get(adminHackerspaces.signerIdentity);
  app
    .route('/api/admin/hackerspaces/preview')
    .all(...privileged)
    .get(adminAuditLog.record, adminHackerspaces.preview);
  // Confirmation unlocks protected admin routes for a short window.
  app
    .route('/api/admin/elevate')
    .all(adminPolicy.isAllowed)
    .post(confirmAdminPassword, elevateAdminSession);
  app
    .route('/api/admin/elevate/passkey/options')
    .all(adminPolicy.isAllowed)
    .post(
      targetedRequestLimit.mfaManage,
      passkeyController.adminConfirmationOptions,
    );
  app
    .route('/api/admin/elevate/passkey/verify')
    .all(adminPolicy.isAllowed)
    .post(
      targetedRequestLimit.mfaManage,
      confirmAdminPasskey,
      elevateAdminSession,
    );

  app
    .route('/api/admin/circles')
    .all(adminPolicy.isAllowed)
    .get(adminAuditLog.record, adminCircles.list)
    .post(
      adminCircles.processImageUpload,
      adminAuditLog.record,
      adminCircles.create,
    );

  app
    .route('/api/admin/circles/:circle')
    .all(adminPolicy.isAllowed)
    .get(adminAuditLog.record, adminCircles.get)
    .put(
      adminCircles.processImageUpload,
      adminAuditLog.record,
      adminCircles.update,
    );

  app
    .route('/api/admin/acquisition-stories')
    .all(...privileged)
    .post(adminAuditLog.record, adminAcquisitionStories.list);
  app
    .route('/api/admin/acquisition-stories/:memberId/resend-confirmation')
    .all(adminPolicy.isAllowed)
    .post(adminAuditLog.record, adminAcquisitionStories.resendConfirmation);
  app
    .route('/api/admin/acquisition-stories/:memberId/flag')
    .all(adminPolicy.isAllowed)
    .post(support.flagAcquisitionMember);
  app
    .route('/api/admin/location-corrections')
    .all(adminPolicy.isAllowed)
    .get(adminAuditLog.record, adminLocationCorrections.list);

  app
    .route('/api/admin/location-corrections/send')
    .all(adminPolicy.isAllowed)
    .post(adminAuditLog.record, adminLocationCorrections.send);
  app
    .route('/api/admin/audit-log')
    .all(...privileged)
    .get(adminAuditLog.list);
  app
    .route('/api/admin/audit-log/actors')
    .all(...privileged)
    .get(adminAuditLog.actors);
  app
    .route('/api/admin/username-changes')
    .all(adminPolicy.isAllowed)
    .get(adminAuditLog.record, adminUsernameChanges.list);

  app
    .route('/api/admin/dashboard')
    .all(...privileged)
    .get(adminAuditLog.record, adminDashboard.getDashboard);
  app
    .route('/api/admin/messages')
    .all(...privileged)
    .post(adminAuditLog.recordThreadInspection, adminMessages.getMessages);
  app
    .route('/api/admin/messages/scammer-recipients')
    .all(...privileged)
    .post(adminAuditLog.record, adminMessages.getScammerRecipients);
  app
    .route('/api/admin/messages/scammer-warning')
    .all(...privileged)
    .post(adminAuditLog.record, adminMessages.sendScammerWarning);
  app
    .route('/api/admin/threads')
    .all(...privileged)
    .post(
      adminUsers.usernameToUserId,
      adminAuditLog.recordThreadInspection,
      adminThreads.getThreads,
    );
  app
    .route('/api/admin/notes')
    .all(...privileged)
    .get(adminAuditLog.record, adminNotes.getNotes)
    .post(adminAuditLog.record, adminNotes.addNote);
  app
    .route('/api/admin/users')
    .all(...privileged)
    .post(adminAuditLog.record, adminUsers.searchUsers);
  app
    .route('/api/admin/users/by-role')
    .all(...privileged)
    .post(adminAuditLog.record, adminUsers.listUsersByRole);
  app
    .route('/api/admin/users/by-last-ip-hash')
    .all(...privileged)
    .post(adminAuditLog.record, adminUsers.listUsersByLastIpHash);
  app
    .route('/api/admin/user')
    .all(...privileged)
    .post(
      adminAuditLog.record,
      adminUsers.usernameToUserId,
      adminUsers.getUser,
    );

  app
    .route('/api/admin/staff-blockers')
    .all(...privileged)
    .get(adminAuditLog.record, adminUsers.listStaffBlockers);
  app
    .route('/api/admin/user/delete')
    .all(adminPolicy.isAllowed)
    .post(deleteMember.bind(null, memberData));
  app
    .route('/api/admin/user/change-role')
    .all(...privileged)
    .post(adminAuditLog.record, adminUsers.changeRole);
  app
    .route('/api/admin/reference-threads')
    .all(...privileged)
    .get(adminAuditLog.record, adminReferenceThreads.list);
  app
    .route('/api/admin/experiences')
    .all(adminPolicy.isAllowed)
    .get(adminAuditLog.record, adminExperienceChanges.findExperiences);

  app
    .route('/api/admin/experiences/:id/change-links')
    .all(adminPolicy.isAllowed)
    .post(adminAuditLog.record, adminExperienceChanges.issueLink);

  app
    .route('/api/admin/experience-change-requests')
    .all(adminPolicy.isAllowed)
    .get(adminAuditLog.record, adminExperienceChanges.listRequests);

  app
    .route('/api/admin/experience-change-requests/:id/decision')
    .all(adminPolicy.isAllowed)
    .post(adminAuditLog.record, adminExperienceChanges.decide);

  app
    .route('/api/admin/newsletter-subscribers/split')
    .all(...privileged)
    .post(
      adminAuditLog.record,
      adminNewsletter.uploadSubscribersCsv,
      adminNewsletter.splitSubscribers,
    );
  app
    .route('/api/admin/newsletter-subscribers')
    .all(...privileged)
    .get(adminAuditLog.record, adminNewsletter.list);
  app
    .route('/api/admin/newsletter-subscribers/audience')
    .all(...privileged)
    .post(adminAuditLog.record, adminNewsletter.audience);
  app
    .route('/api/admin/newsletter-subscribers/circle')
    .all(...privileged)
    .get(adminAuditLog.record, adminNewsletter.listCircleMembers);
};
export { registerRoutes };
export default registerRoutes;
