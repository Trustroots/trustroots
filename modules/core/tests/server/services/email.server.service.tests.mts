import { expect } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import imported2 from './../../../../../config/lib/agenda.mts';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import imported6 from './../../../../../config/config.mts';
import imported7 from './../../../server/services/email.server.service.mts';

interface AgendaAdapter {
  now(type: string, data: EmailPayload): Promise<unknown>;
}
const agenda = imported2 as AgendaAdapter;

const config =
  imported6 as typeof import('../../../../../config/config.mts').default;

interface EmailAddress {
  name?: string;
  address: string;
}
interface EmailPayload {
  deliveryDeadline?: Date | string;
  to: EmailAddress;
  from?: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: { name?: string; email: string };
  headers?: Record<string, string>;
}
interface EmailJob {
  type: string;
  data: EmailPayload;
}
interface BaseParams extends Record<string, unknown> {
  footerUrlPlainText?: string;
  urlSupportPlainText?: string;
  urlConfirmPlainText?: string;
}
type Done = (error?: Error | null) => void;
interface EmailService {
  addEmailBaseTemplateParams(params: Record<string, unknown>): BaseParams;
  addEmailBaseTemplateParams(params: null): Record<string, never>;
  renderEmail(
    template: string,
    params: BaseParams,
    callback: (error: Error | null, email?: EmailPayload) => void,
  ): void;
  renderEmailAndSend(
    template: string,
    params: BaseParams,
    callback: (error?: Error | null, job?: unknown) => void,
  ): void;
  sendSignupEmailConfirmation(user: object, callback: Done): void;
  sendFlaggedSignupAlert(
    user: object,
    keywords: string[],
    callback: Done,
  ): void;
  sendChangeEmailConfirmation(user: object, callback: Done): void;
  sendResetPassword(user: object, callback: Done): void;
  sendResetPasswordConfirm(user: object, callback: Done): void;
  sendReactivateHosts(user: object, callback: Done): void;
  sendMessagesUnread(
    from: object,
    to: object,
    notification: object,
    callback: Done,
  ): void;
  sendSupportRequest(replyTo: object, request: object, callback: Done): void;
  sendSignupEmailReminder(user: object, callback: Done): void;
  sendRemoveProfile(user: object, callback: Done): void;
  sendRemoveProfileConfirmed(user: object, callback: Done): void;
  sendWelcomeSequenceFirst(user: object, callback: Done): void;
  sendWelcomeSequenceSecond(user: object, callback: Done): void;
  sendWelcomeSequenceThird(user: object, callback: Done): void;
  sendExperienceNotificationFirst(
    from: object,
    to: object,
    callback: Done,
  ): void;
  sendExperienceNotificationSecond(
    from: object,
    to: object,
    experience: object,
    callback: Done,
  ): void;
  sendConfirmContact(
    user: object,
    friend: object,
    contact: object,
    html: string,
    callback: Done,
  ): void;
}
type DependencyStubs = {
  '../../../../config/lib/agenda'?: { now: typeof agenda.now };
  '../../../../config/config'?: Partial<typeof config>;
};

let emailService: EmailService;

describe('Service: email', function () {
  let jobs: EmailJob[];

  function job(index: number): EmailJob {
    const savedJob = jobs[index];
    if (!savedJob) throw new Error(`Expected email job at index ${index}`);
    return savedJob;
  }

  function loadEmailService(stubs: DependencyStubs = {}): EmailService {
    restoreMocks();
    jobs = [];
    const enqueue = stubs['../../../../config/lib/agenda'];
    stubMethod(agenda, 'now').mockImplementation(
      enqueue
        ? enqueue.now
        : (type, data) => {
            jobs.push(JSON.parse(JSON.stringify({ type, data })));
            return Promise.resolve({ attrs: { name: type } });
          },
    );
    const overrides = stubs['../../../../config/config'];
    if (overrides) {
      for (const key of Object.keys(overrides) as Array<keyof typeof config>) {
        if (overrides[key] !== config[key])
          overrideProperty(config, key, overrides[key]);
      }
    }
    return imported7 as EmailService;
  }

  afterEach(function () {
    restoreMocks();
  });

  beforeEach(function () {
    emailService = loadEmailService();
  });

  it('can send signup email confirmation', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      emailTemporary: 'test@test.com',
      emailToken: 'emailtoken',
    };
    emailService.sendSignupEmailConfirmation(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe('Confirm Email');
      expect(job(0).data.to.name!).toBe(user.displayName);
      expect(job(0).data.to.address).toBe(user.emailTemporary);
      (['html', 'text'] as const).forEach(function (format) {
        expect(job(0).data[format]!).toContain(
          'Thank you very much for signing up with us.',
        );
        expect(job(0).data[format]!).toContain(
          'Confirm your email address (' +
            user.emailTemporary +
            ') to complete your Trustroots account.',
        );
        expect(job(0).data[format]!).toContain(
          '/confirm-email/' + user.emailToken,
        );
      });
      done();
    });
  });

  it('falls back to primary email for signup confirmation without a temporary email', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      emailToken: 'emailtoken',
    };

    emailService.sendSignupEmailConfirmation(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.to.address).toBe(user.email);
      expect(job(0).data.text).toContain(user.email);
      done();
    });
  });

  it('can send a flagged signup alert to support', function (done) {
    const user = {
      _id: 'member-id',
      displayName: 'Example Member',
      username: 'example-member',
    };

    emailService.sendFlaggedSignupAlert(
      user,
      ['support', 'trustroots'],
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).type).toBe('send email');
        expect(job(0).data.to.address).toBe(config.supportEmail);
        expect(job(0).data.subject).toBe(
          'Signup matched safety-review keywords',
        );
        expect(job(0).data.text).toContain('support, trustroots');
        expect(job(0).data.text).toContain(user.displayName);
        expect(job(0).data.text).toContain('@' + user.username);
        expect(job(0).data.text).toContain('/admin/user?id=' + user._id);
        expect(job(0).data.html).toBe(undefined);
        done();
      },
    );
  });

  it('can send change email confirmation', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      emailTemporary: 'test-change@test.com',
      emailToken: 'emailtoken',
    };
    emailService.sendChangeEmailConfirmation(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe('Confirm email change');
      expect(job(0).data.to.name!).toBe(user.displayName);
      expect(job(0).data.to.address).toBe(user.emailTemporary);
      (['html', 'text'] as const).forEach(function (format) {
        expect(job(0).data[format]!).toContain(
          'You initiated an email change at Trustroots.',
        );
        expect(job(0).data[format]!).toContain(
          'Please click the confirmation link below to confirm your new email address: ' +
            user.emailTemporary,
        );
      });
      done();
    });
  });

  it('can send password reset email', function (done) {
    const expires = new Date(Date.now() + 3600_000);
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      resetPasswordToken: 'SOMETOKEN',
      resetPasswordExpires: expires,
    };
    emailService.sendResetPassword(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe('Password Reset');
      expect(job(0).data.deliveryDeadline!).toBe(expires.toISOString());
      (['html', 'text'] as const).forEach(function (format) {
        expect(job(0).data[format]!).toContain(user.resetPasswordToken);
        expect(job(0).data[format]!).toContain(
          '/api/auth/reset/' + user.resetPasswordToken,
        );
      });
      expect(job(0).data.to.name!).toBe(user.displayName);
      expect(job(0).data.to.address).toBe(user.email);
      done();
    });
  });

  it('omits a delivery deadline when the reset token has no expiry', function (done) {
    emailService.sendResetPassword(
      {
        displayName: 'test user',
        email: 'test@test.com',
        resetPasswordToken: 'SOMETOKEN',
      },
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).data.deliveryDeadline).toBeUndefined();
        done();
      },
    );
  });

  it('can send password reset confirm email', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      emailToken: 'emailtoken',
    };
    emailService.sendResetPasswordConfirm(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe('Your password has been changed');
      expect(job(0).data.to.name!).toBe(user.displayName);
      expect(job(0).data.to.address).toBe(user.email);
      done();
    });
  });

  it('can send host reactivation email', function (done) {
    const urlOffer =
      (config.https ? 'https' : 'http') + '://' + config.domain + '/offer';
    const user = {
      firstName: 'first',
      lastName: 'last',
      displayName: 'first last',
      email: 'test@test.com',
    };
    emailService.sendReactivateHosts(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe(
        user.firstName + ', start hosting on Trustroots again?',
      );
      expect(job(0).data.to.name!).toBe(user.displayName);
      expect(job(0).data.to.address).toBe(user.email);
      expect(job(0).data.html!).toContain('Hi ' + user.firstName + ',');
      expect(job(0).data.text).toContain('Hi ' + user.firstName + ',');
      expect(job(0).data.html!).toContain(urlOffer);
      expect(job(0).data.text).toContain(urlOffer);
      done();
    });
  });

  it('includes the reactivation survey link when configured', function (done) {
    const originalSurveyUrl = config.surveyReactivateHosts;
    config.surveyReactivateHosts = 'https://survey.trustroots.test/reactivate';
    const user = {
      firstName: 'first',
      lastName: 'last',
      displayName: 'first last',
      email: 'test@test.com',
    };

    emailService.sendReactivateHosts(user, function (err) {
      const surveyUrl = config.surveyReactivateHosts;
      config.surveyReactivateHosts = originalSurveyUrl;
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.html!).toContain(surveyUrl);
      expect(job(0).data.text).toContain(surveyUrl);
      done();
    });
  });

  it('omits the reactivation survey link when disabled', function (done) {
    const service = loadEmailService({
      '../../../../config/config': {
        ...config,
        surveyReactivateHosts: false,
      },
    });
    const user = {
      firstName: 'first',
      lastName: 'last',
      displayName: 'first last',
      email: 'test@test.com',
    };

    service.sendReactivateHosts(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.html!).not.toContain('ideas.trustroots.org');
      expect(job(0).data.text).not.toContain('ideas.trustroots.org');
      done();
    });
  });

  it('can send messages unread email', function (done) {
    const userFrom = {
      _id: 'from-user-id',
      username: 'userfrom',
      displayName: 'from name',
      email: 'from@test.com',
    };
    const userTo = {
      _id: 'to-user-id',
      username: 'userto',
      displayName: 'to name',
      email: 'to@test.com',
    };
    const notification = {
      messages: [
        {
          id: 'message-id-1',
          content: 'message content 1',
        },
      ],
    };
    emailService.sendMessagesUnread(
      userFrom,
      userTo,
      notification,
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).type).toBe('send email');
        expect(job(0).data.subject).toBe(
          userFrom.displayName + ' wrote you from Trustroots',
        );
        expect(job(0).data.text).toContain(
          'You have one unread message from ' + userFrom.displayName + ' http',
        );
        notification.messages.forEach(function (notification) {
          expect(job(0).data.text).toContain(notification.content);
        });
        expect(job(0).data.text).toContain(
          'Trustroots will never ask you for your ID, credit card details, or payment of any kind.',
        );
        expect(job(0).data.html!).toContain(
          'Trustroots will never ask you for your ID, credit card details, or payment of any kind.',
        );
        const guidance =
          'Asking for payment breaks our community rules. Never share credit card details with other members. We discourage hosts and guests from requesting ID or passports. If you agree to a check, do it in person and avoid making or keeping digital copies.';
        expect(job(0).data.text).toContain(guidance);
        expect(job(0).data.html!).toContain(guidance);
        expect(job(0).data.text).toContain('/messages/' + userFrom.username);
        expect(job(0).data.text).toContain('/profile/' + userFrom.username);
        expect(job(0).data.html!).toContain('/messages/' + userFrom.username);
        expect(job(0).data.to.name!).toBe(userTo.displayName);
        expect(job(0).data.to.address).toBe(userTo.email);
        done();
      },
    );
  });

  it('sends administrator message notifications from Trustroots Support', function (done) {
    const userFrom = {
      _id: 'admin-user-id',
      username: 'adminuser',
      displayName: 'Admin User',
      email: 'admin@example.com',
      roles: ['user', 'admin'],
    };
    const userTo = {
      _id: 'recipient-user-id',
      username: 'recipientuser',
      displayName: 'Recipient User',
      email: 'recipient@example.com',
      roles: ['user'],
    };
    const notification = {
      messages: [{ id: 'message-id-1', content: 'Safety warning' }],
    };

    emailService.sendMessagesUnread(
      userFrom,
      userTo,
      notification,
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).data.from!).toBe(
          'Trustroots Support <' + config.supportEmail + '>',
        );
        done();
      },
    );
  });

  it('uses the follow-up subject for repeated unread message notifications', function (done) {
    const userFrom = {
      _id: 'from-user-id',
      username: 'userfrom',
      displayName: 'from name',
      email: 'from@test.com',
    };
    const userTo = {
      _id: 'to-user-id',
      username: 'userto',
      displayName: 'to name',
      email: 'to@test.com',
    };
    const notification = {
      notificationCount: 1,
      messages: [
        {
          id: 'message-id-1',
          content: 'message content 1',
        },
      ],
    };

    emailService.sendMessagesUnread(
      userFrom,
      userTo,
      notification,
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).data.subject).toBe(
          userFrom.displayName + ' is still waiting for a reply on Trustroots',
        );
        done();
      },
    );
  });

  it('defangs links in unread message previews', function (done) {
    const userFrom = {
      _id: 'from-user-id',
      username: 'userfrom',
      displayName: 'from name',
      email: 'from@test.com',
    };
    const userTo = {
      _id: 'to-user-id',
      username: 'userto',
      displayName: 'to name',
      email: 'to@test.com',
    };
    const notification = {
      messages: [
        {
          id: 'message-id-1',
          content:
            'Visit <a href="https://example.invalid/payment">example.invalid/payment</a>.',
        },
        {
          id: 'message-id-2',
          content: 'Or visit https://scammetyscammetyscam.example.com/.',
        },
        {
          id: 'message-id-3',
          content: 'The domain is scammetyscammetyscam.example.com.',
        },
      ],
    };

    emailService.sendMessagesUnread(
      userFrom,
      userTo,
      notification,
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).data.html!).toContain(
          'Visit https[:]//example[.]invalid/payment.',
        );
        expect(job(0).data.text).toContain(
          'Visit https[:]//example[.]invalid/payment.',
        );
        expect(job(0).data.html!).not.toContain('https://example.invalid');
        expect(job(0).data.text).not.toContain('https://example.invalid');
        expect(job(0).data.html!).toContain(
          'Or visit https[:]//scammetyscammetyscam[.]example[.]com/.',
        );
        expect(job(0).data.text).toContain(
          'Or visit https[:]//scammetyscammetyscam[.]example[.]com/.',
        );
        expect(job(0).data.html!).toContain(
          'The domain is scammetyscammetyscam[.]example[.]com.',
        );
        expect(job(0).data.text).toContain(
          'The domain is scammetyscammetyscam[.]example[.]com.',
        );
        expect(job(0).data.html!).not.toContain(
          'scammetyscammetyscam.example.com',
        );
        expect(job(0).data.text).not.toContain(
          'scammetyscammetyscam.example.com',
        );
        done();
      },
    );
  });

  it('suppresses messages unread email for banned participants', function (done) {
    const userFrom = {
      _id: 'from-user-id',
      username: 'userfrom',
      displayName: 'from name',
      email: 'from@test.com',
      roles: ['user', 'shadowban'],
    };
    const userTo = {
      _id: 'to-user-id',
      username: 'userto',
      displayName: 'to name',
      email: 'to@test.com',
      roles: ['user'],
    };
    const notification = {
      messages: [
        {
          id: 'message-id-1',
          content: 'message content 1',
        },
      ],
    };

    emailService.sendMessagesUnread(
      userFrom,
      userTo,
      notification,
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(0);
        done();
      },
    );
  });

  it('can send support request email', function (done) {
    const supportRequest = {
      category: 'reportMember',
      categoryLabel: 'Report a member',
      message: 'test-support-message',
      username: 'joedoe',
      email: 'test@test.com',
      emailTemp: false,
      displayName: 'Joe Doe',
      userId: '123',
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64; rv:10.0) Gecko/20100101 Firefox/10.0',
      authenticated: 'yes',
      profilePublic: 'yes',
      signupDate: new Date().toString(),
      reportMember: 'baduser',
      build: {
        branch: 'codex/footer-polish',
        committedAt: '2026-06-21 18:06',
        commitUrl:
          'https://github.com/Trustroots/trustroots/commit/7a1d63965692fdb3361d3fd9ad1a6a17fb391b92',
        shortCommit: '7a1d639',
      },
    };
    const replyTo = {
      email: 'replyto@test.com',
    };
    emailService.sendSupportRequest(replyTo, supportRequest, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe(
        'Support request [Report a member] from ' +
          supportRequest.username +
          ' (' +
          supportRequest.displayName +
          ')',
      );
      expect(job(0).data.replyTo!.email).toBe(replyTo.email);
      expect(job(0).data.replyTo!.name!).not.to.exist;
      expect(job(0).data.to.address).toBe(config.supportEmail);
      expect(job(0).data.to.name!).toBe('Trustroots Support');
      expect(job(0).data.from!).toBe(
        'Trustroots Support <' + config.supportEmail + '>',
      );
      expect(job(0).data.html).not.to.exist;
      expect(job(0).data.text).to.exist;
      expect(job(0).data.text).toContain('test-support-message');
      expect(job(0).data.text).toContain('Category: Report a member');
      expect(job(0).data.text).toContain(
        'Reported member: ' + supportRequest.reportMember,
      );
      expect(job(0).data.text).toContain(
        'From username: ' + supportRequest.username,
      );
      expect(job(0).data.text).toContain('Email: ' + supportRequest.email);
      expect(job(0).data.text).toContain(
        'Authenticated: ' + supportRequest.authenticated,
      );
      expect(job(0).data.text).toContain(
        'Browser: ' + supportRequest.userAgent,
      );
      expect(job(0).data.text).toContain(
        'Code version: ' +
          supportRequest.build.committedAt +
          ' UTC (' +
          supportRequest.build.shortCommit +
          ')',
      );
      expect(job(0).data.text).toContain(
        'Branch: ' + supportRequest.build.branch,
      );
      expect(job(0).data.text).toContain(
        'Commit: <' + supportRequest.build.commitUrl + '>',
      );
      expect(job(0).data.text).toContain('ID: ' + supportRequest.userId);
      expect(job(0).data.text).toContain(
        'Signup confirmed: ' + supportRequest.profilePublic,
      );
      expect(job(0).data.text).toContain(
        'Signup date: ' + supportRequest.signupDate,
      );
      done();
    });
  });

  it('uses a generic support request subject without member identity', function (done) {
    const supportRequest = {
      categoryLabel: 'Other',
      message: 'test-support-message',
      username: '',
      displayName: '',
    };
    const replyTo = {
      email: 'replyto@test.com',
    };

    emailService.sendSupportRequest(replyTo, supportRequest, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.subject).toBe('Support request [Other]');
      done();
    });
  });

  it('can send signup reminder email', function (done) {
    const user = {
      _id: 'user-id',
      username: 'username',
      displayName: 'Firstname Lastname',
      email: 'email@test.com',
      emailTemporary: 'email@test.com',
      emailToken: 'email-token',
    };
    emailService.sendSignupEmailReminder(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe('Complete your signup to Trustroots');
      expect(job(0).data.text).toContain(
        "Your profile will not be visible to others if you don't confirm your email address (" +
          user.emailTemporary +
          ').',
      );
      expect(job(0).data.text).toContain(
        '/confirm-email/' + user.emailToken + '?signup=true',
      );
      expect(job(0).data.to.name!).toBe(user.displayName);
      expect(job(0).data.to.address).toBe(user.email);
      done();
    });
  });

  it('uses a final warning subject for the last signup reminder', function (done) {
    const user = {
      _id: 'user-id',
      username: 'username',
      displayName: 'Firstname Lastname',
      email: 'email@test.com',
      emailTemporary: 'email@test.com',
      emailToken: 'email-token',
      publicReminderCount: config.limits.maxSignupReminders - 1,
    };

    emailService.sendSignupEmailReminder(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).type).toBe('send email');
      expect(job(0).data.subject).toBe(
        'Last chance to complete your signup to Trustroots!',
      );
      done();
    });
  });

  it('falls back to primary email for signup reminders without a temporary email', function (done) {
    const user = {
      _id: 'user-id',
      username: 'username',
      displayName: 'Firstname Lastname',
      email: 'email@test.com',
      emailToken: 'email-token',
    };

    emailService.sendSignupEmailReminder(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.to.address).toBe(user.email);
      expect(job(0).data.text).toContain(user.email);
      done();
    });
  });

  it('returns an empty object when base template params are invalid', function () {
    expect(emailService.addEmailBaseTemplateParams(null)).toEqual({});
  });

  it('builds HTTPS account links when loaded with production proxy settings', async function () {
    overrideProperty(config, 'https', true);
    overrideProperty(config, 'domain', 'secure.example.test');
    const secureModule = (await import(
      `${pathToFileURL(path.resolve(import.meta.dirname, '../../../server/services/email.server.service.mts')).href}?production-https`
    )) as { default: EmailService };
    const { default: secureService } = secureModule;
    const send = stubMethod(secureService, 'renderEmailAndSend');
    secureService.sendResetPassword(
      {
        displayName: 'Example Member',
        email: 'member@example.test',
        resetPasswordToken: 'fictional-token',
      },
      function () {},
    );
    expect(send.mock.calls[0][1].urlConfirmPlainText!).toBe(
      'https://secure.example.test/api/auth/reset/fictional-token',
    );
  });

  it('can send remove profile emails', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      removeProfileToken: 'remove-token',
    };
    emailService.sendRemoveProfile(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.subject).toBe(
        'Confirm removing your Trustroots profile',
      );
      expect(job(0).data.html!).toContain('Review account deletion');
      expect(job(0).data.html!).toContain('Cancel account deletion');
      expect(job(0).data.html!).toContain('/profile/edit/account#remove');
      expect(job(0).data.text).toContain('Cancel account deletion');
      expect(job(0).data.text).toContain('/profile/edit/account#remove');
      expect(job(0).data.html!).toContain('Deletion is permanent');
      expect(job(0).data.text).toContain('Deletion is permanent');
      expect(job(0).data.html!).toContain(
        'Your account will not be deleted unless you confirm there.',
      );
      expect(job(0).data.text).toContain(
        'Your account will not be deleted unless you confirm there.',
      );
      expect(job(0).data.text).toContain('/remove/remove-token');
      done();
    });
  });

  it('can send remove profile confirmed email', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
    };
    emailService.sendRemoveProfileConfirmed(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.subject).toBe(
        'Your Trustroots profile has been removed',
      );
      done();
    });
  });

  it('can send welcome sequence emails', function (done) {
    const user = {
      firstName: 'Test',
      displayName: 'Test User',
      email: 'test@test.com',
      username: 'testuser',
      description: '',
    };

    emailService.sendWelcomeSequenceFirst(user, function (err) {
      if (err) return done(err);
      expect(jobs.length).toBe(1);
      expect(job(0).data.subject).toContain('Welcome to Trustroots');

      emailService.sendWelcomeSequenceSecond(user, function (err2) {
        if (err2) return done(err2);
        expect(jobs.length).toBe(2);
        expect(job(1).data.subject).toContain('Meet new people');

        emailService.sendWelcomeSequenceThird(user, function (err3) {
          if (err3) return done(err3);
          expect(jobs.length).toBe(3);
          expect(job(2).data.subject).toContain('How is it going');
          done();
        });
      });
    });
  });

  it('uses the fill-profile topic for short welcome sequence third emails', function (done) {
    const user = {
      firstName: 'Test',
      displayName: 'Test User',
      email: 'test@test.com',
      username: 'testuser',
      description: 'Too short',
    };

    emailService.sendWelcomeSequenceThird(user, function (err) {
      if (err) return done(err);
      const sparkpostHeader = JSON.parse(job(0).data.headers!['X-MSYS-API']);
      expect(sparkpostHeader.campaign_id).toContain('fill-profile');
      done();
    });
  });

  it('uses the feedback topic for complete welcome sequence third emails', function (done) {
    const user = {
      firstName: 'Test',
      displayName: 'Test User',
      email: 'test@test.com',
      username: 'testuser',
      description: 'Complete profile. '.repeat(config.profileMinimumLength),
    };

    emailService.sendWelcomeSequenceThird(user, function (err) {
      if (err) return done(err);
      const sparkpostHeader = JSON.parse(job(0).data.headers!['X-MSYS-API']);
      expect(sparkpostHeader.campaign_id).toContain('feedback');
      done();
    });
  });

  for (const role of ['suspended', 'shadowban']) {
    for (const restrictedParty of ['sender', 'recipient']) {
      it(`does not send experience notifications with a ${role} ${restrictedParty}`, async function () {
        const sender = {
          roles: restrictedParty === 'sender' ? [role] : ['user'],
        };
        const recipient = {
          roles: restrictedParty === 'recipient' ? [role] : ['user'],
        };
        await new Promise(resolve =>
          emailService.sendExperienceNotificationFirst(
            sender,
            recipient,
            resolve,
          ),
        );
        await new Promise(resolve =>
          emailService.sendExperienceNotificationSecond(
            sender,
            recipient,
            {},
            resolve,
          ),
        );
        expect(jobs).toHaveLength(0);
      });
    }
  }

  it('can send experience notification emails', function (done) {
    const userFrom = {
      username: 'sender',
      displayName: 'Sender Name',
      email: 'sender@test.com',
    };
    const userTo = {
      username: 'receiver',
      displayName: 'Receiver Name',
      email: 'receiver@test.com',
    };
    const experience = { _id: 'experience-id' };

    emailService.sendExperienceNotificationFirst(
      userFrom,
      userTo,
      function (err) {
        if (err) return done(err);
        expect(jobs.length).toBe(1);
        expect(job(0).data.subject).toContain('shared their experience');

        emailService.sendExperienceNotificationSecond(
          userFrom,
          userTo,
          experience,
          function (err2) {
            if (err2) return done(err2);
            expect(jobs.length).toBe(2);
            expect(job(1).data.subject).toContain(
              'shared also their experience',
            );
            expect(job(1).data.text).toContain('experience-id');
            done();
          },
        );
      },
    );
  });

  it('emails should have Sparkpost transactional and campaign_id headers', function (done) {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
      emailToken: 'emailtoken',
    };
    emailService.sendResetPasswordConfirm(user, function (err) {
      if (err) return done(err);
      expect(job(0).data.headers!).toEqual({
        'X-MSYS-API': JSON.stringify({
          options: { transactional: true },
          campaign_id: 'reset-password-confirm',
        }),
      });
      done();
    });
  });

  it('passes render failures to renderEmail callbacks', function (done) {
    const service = loadEmailService();

    service.renderEmail(
      'no-such-email',
      { subject: 'test', name: 'test', email: 'test@test.com' },
      function (err) {
        expect(err!.message).toBe('Unknown email: no-such-email');
        done();
      },
    );
  });

  it('passes render failures to renderEmailAndSend callbacks without scheduling jobs', function (done) {
    const service = loadEmailService();

    service.renderEmailAndSend(
      'no-such-email',
      { subject: 'test', name: 'test', email: 'test@test.com' },
      function (err) {
        expect(err!.message).toBe('Unknown email: no-such-email');
        expect(jobs.length).toBe(0);
        done();
      },
    );
  });

  it('returns an error without queueing when the renderer supplies no message', function (done) {
    const service = loadEmailService();
    stubMethod(service, 'renderEmail').mockImplementation(
      (_template, _params, callback) => callback(null),
    );

    service.renderEmailAndSend('signup-reminder', {}, function (err) {
      expect(err!.message).toBe('Email renderer returned no message');
      expect(jobs.length).toBe(0);
      done();
    });
  });

  context('Confirm contact email', function () {
    const user = {
      displayName: 'test user',
      email: 'test@test.com',
    };
    const friend = {
      displayName: 'friend user',
      email: 'friend@test.com',
    };
    const contact = {
      _id: 'somecontactid',
    };
    const messageHTML = '<span>nice custom message</span>';

    beforeEach(function (done) {
      emailService.sendConfirmContact(user, friend, contact, messageHTML, done);
    });

    it('contains the contact confirm url', function () {
      expect(job(0).data.html!).toContain('/contact-confirm/' + contact._id);
      expect(job(0).data.text).toContain('/contact-confirm/' + contact._id);
    });

    it('suppresses confirm contact email for banned sender', function (done) {
      jobs.length = 0;
      const bannedUser = {
        ...user,
        roles: ['user', 'shadowban'],
      };
      emailService.sendConfirmContact(
        bannedUser,
        friend,
        contact,
        messageHTML,
        function (err) {
          if (err) return done(err);
          expect(jobs.length).toBe(0);
          done();
        },
      );
    });
  });
});
