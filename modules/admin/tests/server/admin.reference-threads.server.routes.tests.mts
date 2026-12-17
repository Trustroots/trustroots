import { expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

const ReferenceThread =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').ReferenceThreadRecord
  >('ReferenceThread');
describe('Admin Reference thread CRUD tests', () => {
  let app: import('../../../../testutils/server/model-contracts.mts').TestExpressApp;
  let agent: import('../../../../testutils/server/model-contracts.mts').TestAgent;
  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  // Get application
  let users: Awaited<ReturnType<typeof utils.saveUsers>>;
  let userRegular1Id: NonNullable<(typeof users)[number]['_id']>;
  let userRegular2Id: NonNullable<(typeof users)[number]['_id']>;
  const _users = utils.generateUsers(3);
  _users[0].roles = ['user', 'admin'];
  beforeEach(async () => {
    users = await utils.saveUsers(_users);
    userRegular1Id = users[1]._id;
    userRegular2Id = users[2]._id;
    const referenceBase = {
      created: new Date(),
      thread: new mongoose.Types.ObjectId().toString(),
    };
    const reference1 = new ReferenceThread({
      ...referenceBase,
      reference: 'yes',
      userFrom: userRegular1Id,
      userTo: userRegular2Id,
    });
    const reference2 = new ReferenceThread({
      ...referenceBase,
      reference: 'no',
      userFrom: userRegular2Id,
      userTo: userRegular1Id,
    });
    const oldReference = new ReferenceThread({
      ...referenceBase,
      created: new Date('2020-01-01T00:00:00.000Z'),
      reference: 'no',
      userFrom: userRegular2Id,
      userTo: userRegular1Id,
    });
    await reference1.save();
    await reference2.save();
    await oldReference.save();
  });
  afterEach(utils.clearDatabase);
  describe('Read reference threads', () => {
    it('non-authenticated users should not be allowed to read reference threads', async () => {
      const { body } = await agent
        .get('/api/admin/reference-threads')
        .expect(403);
      expect(body.message).toBe('Forbidden.');
    });
    describe('As authenticated user...', () => {
      afterEach(async () => {
        await utils.signOut(agent);
      });
      it('non-admin users should not be allowed to read reference threads', async () => {
        await utils.signIn(_users[1], agent);
        const { body } = await agent
          .get('/api/admin/reference-threads')
          .expect(403);
        expect(body.message).toBe('Forbidden.');
      });
      it('admin users should be allowed to read reference threads', async () => {
        await utils.signIn(_users[0], agent);
        const { body } = await agent
          .get('/api/admin/reference-threads')
          .expect(200);

        // Should contain only "no" references
        expect(body.items.length).toBe(2);
        expect(body.items[0].reference).toBe('no');
        expect(body.topNegativeRecipients.length).toBe(1);
        expect(body.topNegativeRecipients[0].count).toBe(1);
      });
    });
  });
});
