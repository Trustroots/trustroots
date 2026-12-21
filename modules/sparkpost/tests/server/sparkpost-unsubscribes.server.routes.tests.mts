import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import type { UserServerRecord } from '../../../users/server/models/user.server.types.mts';

import request from 'supertest';
import mongoose from 'mongoose';
import express from '../../../../config/lib/express.mts';
import config from '../../../../config/config.mts';
import webhooks from '../../server/controllers/sparkpost-webhooks.server.controller.mts';
import type { SparkPostBatch } from '../../server/models/sparkpost-batch.server.model.mts';

const User = mongoose.model<UserServerRecord>('User');
const Batch = mongoose.model<SparkPostBatch>('SparkPostBatch');
const batchHeader = 'X-MessageSystems-Batch-ID';

describe('SparkPost newsletter unsubscribe HTTP integration', () => {
  let agent: ReturnType<typeof request.agent>;
  const email = 'newsletter-member@example.test';

  function event(type: string, rcpt_to: unknown = email) {
    return { msys: { unsubscribe_event: { type, rcpt_to } } };
  }

  function post(events: unknown[]) {
    return agent
      .post('/api/sparkpost/webhook')
      .auth(config.sparkpostWebhook.username, config.sparkpostWebhook.password)
      .send(events);
  }

  beforeAll(async () => {
    agent = request.agent(await express.init(mongoose.connection));
  });

  beforeEach(async () => {
    await User.create({
      firstName: 'Example',
      username: 'newslettermember',
      email,
      emailTemporary: 'pending-member@example.test',
      password: 'fictional-test-password',
      newsletter: true,
      public: true,
      locale: 'en',
      roles: ['user'],
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await User.deleteOne({ email });
    await Batch.deleteMany({});
  });

  for (const type of ['list_unsubscribe', 'link_unsubscribe']) {
    it(`persists ${type} and preserves all other member fields on repeated delivery`, async () => {
      const before = await User.findOne({ email }).lean().exec();
      const batch = [event(type, ' NEWSLETTER-MEMBER@example.test ')];
      await post(batch).expect(200);
      await post(batch).expect(200);
      const after = await User.findOne({ email }).lean().exec();
      expect(after).toEqual({ ...before, newsletter: false });
    });
  }

  it('skips completed IDs without reversing a later subscription', async () => {
    const metrics = vi.spyOn(webhooks, 'processAndSendMetrics');
    const batch = [event('list_unsubscribe')];
    await post(batch).set(batchHeader, 'first').expect(200);
    await User.updateOne({ email }, { $set: { newsletter: true } });
    await post(batch).set(batchHeader, 'first').expect(200);
    expect(metrics).toHaveBeenCalledTimes(1);
    expect((await User.findOne({ email }).lean().exec())!.newsletter).toBe(
      true,
    );

    await post(batch).set(batchHeader, 'second').expect(200);
    expect(metrics).toHaveBeenCalledTimes(2);
    expect((await User.findOne({ email }).lean().exec())!.newsletter).toBe(
      false,
    );
  });

  it('sends metrics once when concurrent deliveries both pass the initial check', async () => {
    // Exercise the race even if one request finishes before the other starts.
    stubMethod(Batch, 'exists').mockResolvedValue(null);
    const metrics = vi.spyOn(webhooks, 'processAndSendMetrics');
    const send = () =>
      post([event('link_unsubscribe')]).set(batchHeader, 'concurrent');
    await Promise.all([send().expect(200), send().expect(200)]);
    expect(metrics).toHaveBeenCalledTimes(1);
    expect(await Batch.findById('concurrent').lean()).toEqual({
      _id: 'concurrent',
      completedAt: expect.any(Date),
    });
  });

  it('retries a failed completion write without losing the opt-out', async () => {
    const metrics = vi.spyOn(webhooks, 'processAndSendMetrics');
    const send = () =>
      post([event('list_unsubscribe')]).set(batchHeader, 'write-failure');
    const update = stubMethod(Batch, 'updateOne').mockRejectedValue(
      new Error('database unavailable'),
    );
    await send().expect(503);
    expect(metrics).not.toHaveBeenCalled();
    expect((await User.findOne({ email }).lean().exec())!.newsletter).toBe(
      false,
    );
    update.mockRestore();
    await send().expect(200);
    expect(metrics).toHaveBeenCalledTimes(1);
  });

  it('processes deliveries with missing or empty IDs independently', async () => {
    const metrics = vi.spyOn(webhooks, 'processAndSendMetrics');
    const batch = [event('list_unsubscribe')];
    await post(batch).expect(200);
    await post(batch).expect(200);
    await post(batch).set(batchHeader, '').expect(200);
    await post(batch).set(batchHeader, '').expect(200);
    expect(metrics).toHaveBeenCalledTimes(4);
    expect(await Batch.countDocuments()).toBe(0);
  });

  it('ignores unknown, pending and malformed recipients and unrelated events in a mixed batch', async () => {
    const before = await User.findOne({ email }).lean().exec();
    await post([
      { msys: {} },
      event('list_unsubscribe', 'unknown-member@example.test'),
      event('link_unsubscribe', 'pending-member@example.test'),
      event('list_unsubscribe', { address: email }),
      event('list_unsubscribe', 'invalid'),
      event('list_unsubscribe', null),
      event('delivery'),
      { msys: { message_event: { type: 'list_unsubscribe', rcpt_to: email } } },
    ]).expect(200);
    expect(await User.findOne({ email }).lean().exec()).toEqual(before);
  });

  it('returns 503 on persistence failure and applies the same batch on retry', async () => {
    const metrics = vi.spyOn(webhooks, 'processAndSendMetrics');
    const update = stubMethod(User, 'updateOne').mockReturnValue({
      exec: () => Promise.reject(new Error('database unavailable')),
    } as unknown as ReturnType<typeof User.updateOne>);
    const batch = [
      { msys: { message_event: { type: 'delivery' } } },
      event('list_unsubscribe'),
    ];
    const send = () => post(batch).set(batchHeader, 'retry');
    const failed = await send().expect(503);
    expect(metrics).not.toHaveBeenCalled();
    expect(await Batch.exists({ _id: 'retry' })).toBeNull();
    expect(failed.body).toEqual({
      message: 'Could not process SparkPost unsubscribe events.',
    });
    expect((await User.findOne({ email }).lean().exec())!.newsletter).toBe(
      true,
    );
    update.mockRestore();
    await send().expect(200);
    await send().expect(200);
    expect(metrics).toHaveBeenCalledTimes(2);
    expect((await User.findOne({ email }).lean().exec())!.newsletter).toBe(
      false,
    );
  });
});
