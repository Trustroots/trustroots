import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Application } from 'express';
import type { UserDocument } from '../../../../testutils/server/model-contracts.mts';
import type { CapturedJob } from '../../../../testutils/server/server.testutil.mts';

import mongoose from 'mongoose';
import request from 'supertest';
import config from './../../../../config/config.mts';
import express from './../../../../config/lib/express.mts';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

interface EmailJob extends CapturedJob {
  type: 'send email';
  data: {
    to: { address: string };
    subject: string;
    text: string;
  };
}

function isEmailJob(job: CapturedJob): job is EmailJob {
  if (job.type !== 'send email' || typeof job.data !== 'object' || !job.data) {
    return false;
  }
  const data = job.data as Partial<EmailJob['data']>;
  return (
    typeof data.to?.address === 'string' &&
    typeof data.subject === 'string' &&
    typeof data.text === 'string'
  );
}

/**
 * Support routes tests
 */
describe('Support CRUD tests', () => {
  let app: Application;
  let agent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });

  // We'll catch emails
  const jobs = testutils.catchJobs();
  const _usersPublic = utils.generateUsers(1, {
    public: true,
  });
  const _usersNonPublic = utils.generateUsers(1, {
    public: false,
  });
  const _users = [..._usersPublic, ..._usersNonPublic];
  let users: UserDocument[];
  const assertSendingSupportMessage = async (
    supportRequest: Record<string, unknown> = {},
  ): Promise<EmailJob> => {
    const { body } = await agent
      .post('/api/support')
      .send({
        username: 'demousername',
        email: 'user@example.org',
        message: 'Trustroots rocks!',
        ...supportRequest, // Overrides
      })
      .expect(200);
    expect(body.message).toBe('Support request sent.');
    const emailJobs = jobs.filter(isEmailJob);
    const [job] = emailJobs;
    if (!job) throw new Error('Expected a captured support message email job');
    expect(emailJobs.length).toBe(1);
    expect(job.data.to.address).toBe(config.supportEmail);
    expect(job.data.text).toContain('Trustroots rocks!');
    return job;
  };
  beforeEach(async () => {
    users = await utils.saveUsers(_users);
  });
  afterEach(utils.clearDatabase);
  describe('not logged in', () => {
    it('stores and emails a volunteer enquiry', async () => {
      const job = await assertSendingSupportMessage({
        category: 'volunteering',
      });
      expect(job.data.subject).toContain('[Volunteering]');
      expect(job.data.text).toContain('Category: Volunteering');
      const stored = await mongoose.model('SupportRequest').findOne({
        username: 'demousername',
      });
      expect(stored.category).toBe('volunteering');
    });
    it('rejects an invalid category without storing or emailing it', async () => {
      await agent
        .post('/api/support')
        .send({
          category: 'unknown',
          message: 'Please help.',
        })
        .expect(400);
      expect(await mongoose.model('SupportRequest').countDocuments()).toBe(0);
      expect(jobs.filter(isEmailJob).length).toBe(0);
    });
    it('should be able to send support message', async () => {
      const job = await assertSendingSupportMessage();
      expect(job.data.subject).toBe(
        `Support request [Other] from demousername (-)`,
      );
      expect(job.data.text).toContain('Authenticated: no');
      expect(job.data.text).toContain('Signup confirmed: no');
    });
    it('should be able to send support message without email and username', async () => {
      const job = await assertSendingSupportMessage({
        username: '',
        email: '',
      });
      expect(job.data.subject).toBe(`Support request [Other] (-)`);
      expect(job.data.text).toContain('Authenticated: no');
      expect(job.data.text).toContain('Signup confirmed: no');
    });
  });
  describe('logged in as public user', () => {
    beforeEach(() => utils.signIn(_usersPublic[0], agent));
    afterEach(() => utils.signOut(agent));
    it('stores and emails a signed-in volunteer enquiry using member details', async () => {
      const job = await assertSendingSupportMessage({
        category: 'volunteering',
      });
      expect(job.data.subject).toContain('[Volunteering]');
      expect(job.data.text).toContain('Category: Volunteering');
      const stored = await mongoose.model('SupportRequest').findOne({
        user: users[0]._id,
      });
      expect(stored.category).toBe('volunteering');
      expect(stored.email).toBe(users[0].email);
    });
    it('should be able to send support message', async () => {
      const job = await assertSendingSupportMessage();
      expect(job.data.subject).toBe(
        `Support request [Other] from ${users[0].username} (${users[0].displayName})`,
      );
      expect(job.data.text).toContain('Authenticated: yes');
      expect(job.data.text).toContain('Signup confirmed: yes');
    });
    it('sends a report to support without contacting or unblocking the reported member', async () => {
      const [viewer, peer] = users;
      const User = mongoose.model('User');
      await User.updateOne({ _id: viewer._id }, { blocked: [peer._id] });
      await mongoose.model('Message').create({
        userFrom: viewer._id,
        userTo: peer._id,
        content: 'Welcome!',
      });
      const history = await agent
        .get(`/api/messages/${peer._id}?includeHostingReplyStatus=true`)
        .expect(200);
      expect(history.body.readOnly).toBe(true);
      const SupportRequest = mongoose.model('SupportRequest');
      expect(await SupportRequest.countDocuments()).toBe(0);
      await assertSendingSupportMessage({
        reportMember: history.body.messages[0].userTo.username,
      });
      expect(
        await SupportRequest.countDocuments({
          user: viewer._id,
          reportedUser: peer._id,
        }),
      ).toBe(1);
      expect(
        await User.exists({ _id: viewer._id, blocked: peer._id }),
      ).toBeTruthy();
      expect(await mongoose.model('Message').countDocuments()).toBe(1);
    });
    it('should be able to report user in support message', async () => {
      const job = await assertSendingSupportMessage({
        reportMember: users[1].username,
      });
      expect(job.data.text).toContain(users[1].username);
      const stored = await mongoose
        .model('SupportRequest')
        .findOne({ user: users[0]._id });
      expect(stored.reportedUser.toString()).toBe(users[1]._id.toString());
    });
  });
  describe('logged in as non-public user', () => {
    beforeEach(() => utils.signIn(_usersNonPublic[0], agent));
    afterEach(() => utils.signOut(agent));
    it('should be able to send support message', async () => {
      const job = await assertSendingSupportMessage();
      expect(job.data.subject).toBe(
        `Support request [Other] from ${users[1].username} (${users[1].displayName})`,
      );
      expect(job.data.text).toContain('Authenticated: yes');
      expect(job.data.text).toContain('Signup confirmed: no');
    });
  });
});
