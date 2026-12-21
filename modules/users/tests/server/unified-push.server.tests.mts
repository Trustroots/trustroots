import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import * as importedDependency0 from '../../server/services/web-push.server.transport.mts';
import mongoose from 'mongoose';
import winston from 'winston';
import request from 'supertest';
import config from '../../../../config/config.mts';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import push from '../../server/services/unified-push.server.service.mts';
import mockModule from '../../../../testutils/server/mock-module.mts';
import { sendNotification, setVapidDetails } from 'web-push';
import controller from './../../server/controllers/users.unified-push.server.controller.mts';
import type { UserDocument } from '../../../../testutils/server/model-contracts.mts';
import type { Response } from 'express';

const webPush: typeof import('../../server/services/web-push.server.transport.mts').webPush =
  importedDependency0.webPush;

const Registration = mongoose.model<{
  user: import('mongoose').Types.ObjectId;
  endpoint: string;
  publicKey: string;
  auth: string;
}>('UnifiedPushRegistration');
const key =
  'BNPRQG83KHuc4ZkSKlmSKQWC3PQm2YD-yOiPdjFbQyB8VM6ZZSLD2caRpXad6G_2qXqb_WUz7V2T7w1KqAXbslQ';
const registration = {
  endpoint: 'https://ntfy.sh/anonymous-test-endpoint',
  publicKey: key,
  auth: 'abcdefghijklmnopqrstuv',
};
describe('UnifiedPush registration and unread-message delivery', function () {
  let app: import('express').Express;
  let agent: ReturnType<typeof request.agent>;
  let user: UserDocument;
  let other: UserDocument;
  let originalConfiguration: typeof config.webPush;
  before(async function () {
    app = await express.init(mongoose.connection);
  });
  beforeEach(async function () {
    originalConfiguration = {
      ...config.webPush,
    };
    const generated = utils.generateUsers(2);
    generated[0].password = 'AnonymousPass123!';
    [user, other] = await utils.saveUsers(generated);
    agent = request.agent(app);
    await utils.signIn(generated[0], agent);
  });
  afterEach(async function () {
    vi.restoreAllMocks();
    config.webPush = originalConfiguration;
    await utils.clearDatabase();
  });
  it('exposes the service and controller from a fresh module load', async function () {
    const freshService = (
      await mockModule<{ default: typeof push }>(
        new URL(
          '../../server/services/unified-push.server.service.mts',
          import.meta.url,
        ),
        {},
      )
    ).default;
    expect(Object.keys(freshService)).toEqual([
      'pushConfiguration',
      'validRegistration',
      'register',
      'unregister',
      'notifyUnread',
      'hasRegistrations',
      'scheduleTest',
    ]);
    const controller = (
      await mockModule<{ default: object }>(
        new URL(
          '../../server/controllers/users.unified-push.server.controller.mts',
          import.meta.url,
        ),
        {},
      )
    ).default;
    expect(Object.keys(controller)).toEqual([
      'configuration',
      'add',
      'remove',
      'test',
    ]);

    const { default: agenda } =
      await import('../../../../config/lib/agenda.mts');
    const schedule = stubMethod(agenda, 'schedule').mockResolvedValue(
      undefined,
    );
    await freshService.register(user._id, registration);
    await freshService.scheduleTest(user._id, registration.endpoint);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule.mock.calls[0][1]).toBe('send Android test notification');
  });
  it('connects the transport to the real web-push delivery functions', async function () {
    const transport = await mockModule<
      typeof import('../../server/services/web-push.server.transport.mts')
    >(
      new URL(
        '../../server/services/web-push.server.transport.mts',
        import.meta.url,
      ),
      {},
    );

    expect(transport.webPush).toEqual({
      sendNotification,
      setVapidDetails,
    });
  });
  it('reports active Android message alerts only for the signed-in member', async function () {
    config.webPush = {
      ...originalConfiguration,
      publicKey: key,
      privateKey: 'key',
      subject: 'mailto:member@example.test',
      allowedHosts: ['ntfy.sh'],
    };
    await push.register(other._id, registration);
    const status = () => agent.get('/api/users/unified-push').expect(200);
    expect((await status()).body.hasRegistration).toBe(false);
    await push.register(user._id, registration);
    expect((await status()).body.hasRegistration).toBe(true);
    config.webPush.privateKey = '';
    expect((await status()).body.hasRegistration).toBe(false);
  });
  it('reports configuration and rejects registration when disabled', async function () {
    config.webPush.privateKey = '';
    const settings = await agent.get('/api/users/unified-push').expect(200);
    expect(settings.body.enabled).toBe(false);
    const { deliverTest } =
      await import('../../server/services/unified-push.server.service.mts');
    const sent = stubMethod(webPush, 'sendNotification');
    await push.register(user._id, registration);
    expect(await push.hasRegistrations(user._id)).toBe(false);
    const registered = await Registration.findOne({ user: user._id }).orFail();
    await deliverTest({
      userId: String(user._id),
      registrationId: String(registered._id),
      expiresAt: Date.now() + 60_000,
    });
    expect(sent).not.toHaveBeenCalled();
    await agent
      .post('/api/users/unified-push')
      .send(registration)
      .expect(503, { message: 'Message alerts are not configured.' });
    await agent
      .post('/api/users/unified-push/test')
      .send({ endpoint: registration.endpoint })
      .expect(503, { message: 'Message alerts are not configured.' });
    config.webPush = {
      ...originalConfiguration,
      publicKey: '',
    };
    const missingKey = await agent.get('/api/users/unified-push').expect(200);
    expect(missingKey.body.enabled).toBe(false);
    expect(missingKey.body.publicKey === null).toBe(true);

    config.webPush = {
      ...originalConfiguration,
      allowedHosts: ['distributor.example.test'],
    };
    await push.notifyUnread(user._id, other._id);
    expect(sent).not.toHaveBeenCalled();
  });
  it('schedules a test for the caller’s device and limits repeated requests', async function () {
    const { default: agenda } =
      await import('../../../../config/lib/agenda.mts');
    const { deliverTest } =
      await import('../../server/services/unified-push.server.service.mts');
    const schedule = stubMethod(agenda, 'schedule').mockResolvedValue(
      undefined,
    );
    const sent = stubMethod(webPush, 'sendNotification').mockResolvedValue(
      undefined,
    );
    const testPath = '/api/users/unified-push/test';
    const body = { endpoint: registration.endpoint };
    await request(app).post(testPath).send(body).expect(403);
    const invalid = { message: 'Invalid push endpoint.' };
    const missing = {
      message: 'Message alerts are not registered on this device.',
    };
    await agent.post(testPath).send({}).expect(400, invalid);
    await agent.post(testPath).send({ endpoint: '' }).expect(400, invalid);
    await agent.post(testPath).send({ endpoint: 42 }).expect(400, invalid);
    await agent
      .post(testPath)
      .send({ endpoint: `https://ntfy.sh/${'x'.repeat(2048 - 16)}` })
      .expect(404, missing);
    await agent
      .post(testPath)
      .send({ endpoint: 'x'.repeat(2049) })
      .expect(400, invalid);
    await push.register(other._id, registration);
    await agent.post(testPath).send(body).expect(404, missing);
    await push.register(user._id, registration);
    const otherDevice = {
      ...registration,
      endpoint: 'https://ntfy.sh/another-anonymous-endpoint',
    };
    await push.register(user._id, otherDevice);
    const before = Date.now();
    await agent.post(testPath).send(body).expect(202);
    const after = Date.now();
    await agent.post(testPath).send(body).expect(429, {
      message: 'Please wait a minute before requesting another test.',
    });

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(sent).not.toHaveBeenCalled();
    const [dueAt, jobName, data] = schedule.mock.calls[0];
    expect((dueAt as Date).getTime()).to.be.within(
      before + 15_000,
      after + 15_000,
    );
    expect(jobName).toBe('send Android test notification');
    const job = data as Parameters<typeof deliverTest>[0];
    const now = Date.now();
    const clock = stubMethod(Date, 'now').mockReturnValue(now);
    await deliverTest({ ...job, expiresAt: now });
    clock.mockRestore();
    expect(sent).not.toHaveBeenCalled();
    await deliverTest(job);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0].endpoint).toBe(registration.endpoint);
    expect(sent.mock.calls[0][1]).toBe('{"test":true}');
    expect(sent.mock.calls[0].slice(2)).toEqual([{ TTL: 60 }]);
    await push.register(other._id, registration);
    await deliverTest(job);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('allows another request when the test job could not be queued', async function () {
    const { default: agenda } =
      await import('../../../../config/lib/agenda.mts');
    const schedule = stubMethod(agenda, 'schedule').mockResolvedValue(
      undefined,
    );
    const otherDevice = {
      ...registration,
      endpoint: 'https://ntfy.sh/anonymous-device-with-a-pending-test',
    };
    await push.register(other._id, otherDevice);
    expect(await push.scheduleTest(other._id, otherDevice.endpoint)).toBe(
      'scheduled',
    );
    schedule.mockRejectedValueOnce(new Error('Agenda unavailable'));
    await push.register(user._id, registration);
    const path = '/api/users/unified-push/test';
    const body = { endpoint: registration.endpoint };
    await agent
      .post(path)
      .send(body)
      .expect(500, { message: 'Could not schedule the test notification.' });
    expect(await push.scheduleTest(other._id, otherDevice.endpoint)).toBe(
      'limited',
    );
    await agent.post(path).send(body).expect(202);
    expect(schedule.mock.calls.length).toBe(3);
  });

  it('rejects unsafe endpoints and invalid keys', async function () {
    for (const endpoint of [
      registration.endpoint,
      `https://ntfy.sh/${'x'.repeat(2048 - 16)}`,
    ]) {
      expect(push.validRegistration({ ...registration, endpoint })).toBe(true);
    }
    for (const changes of [
      {
        endpoint: 'http://ntfy.sh/a',
      },
      {
        endpoint: 'https://ntfy.sh.evil.example/a',
      },
      {
        endpoint: 'https://user@ntfy.sh/a',
      },
      {
        endpoint: 'https://ntfy.sh:444/a',
      },
      {
        endpoint: 'https://ntfy.sh/a#fragment',
      },
      {
        endpoint: 'bad-url',
      },
      {
        endpoint: 42,
      },
      {
        endpoint: `https://ntfy.sh/${'x'.repeat(2050)}`,
      },
      ...[[key], `!${key}`, `${key}!`].map(publicKey => ({ publicKey })),
      ...['bad', [registration.auth], `!${registration.auth}`].map(auth => ({
        auth,
      })),
      { auth: `${registration.auth}!` },
    ]) {
      expect(
        push.validRegistration({
          ...registration,
          ...changes,
        }),
      ).toBe(false);
    }
    await agent
      .post('/api/users/unified-push')
      .send({
        ...registration,
        endpoint: 'http://ntfy.sh/a',
      })
      .expect(400, { message: 'Invalid push endpoint or encryption keys.' });
  });
  it('rejects requests without a parsed body', async function () {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    await controller.add({} as never, response as unknown as Response);
    expect(response.status).toHaveBeenCalledExactlyOnceWith(400);
    expect(response.json).toHaveBeenCalledTimes(1);

    response.status.mockClear();
    response.json.mockClear();
    await controller.test({} as never, response as unknown as Response);
    expect(response.status).toHaveBeenCalledExactlyOnceWith(400);
    expect(response.json).toHaveBeenCalledExactlyOnceWith({
      message: 'Invalid push endpoint.',
    });
  });
  it('attaches an endpoint to the current account and removes it on opt-out', async function () {
    await push.register(other._id, registration);
    await agent.post('/api/users/unified-push').send(registration).expect(204);
    const saved = await Registration.findOne({
      endpoint: registration.endpoint,
    });
    if (!saved) throw new Error('registration should be stored');
    expect(saved.user.toString()).toBe(user._id.toString());
    expect(saved.publicKey).toBe(key);
    await agent
      .delete('/api/users/unified-push')
      .send({
        endpoint: registration.endpoint,
      })
      .expect(204);
    expect(await Registration.countDocuments()).toBe(0);
    for (const body of [{}, { endpoint: 42 }]) {
      await agent
        .delete('/api/users/unified-push')
        .send(body)
        .expect(400, { message: 'Endpoint is required.' });
    }
  });
  it('registers an embedded distributor endpoint for the current member', async function () {
    const endpoint =
      'https://fcm.googleapis.com/fcm/send/anonymous-test-device';
    await agent
      .post('/api/users/unified-push')
      .send({ ...registration, endpoint })
      .expect(204);
    const saved = await Registration.findOne({ endpoint }).orFail();
    expect(saved.user.toString()).toBe(user._id.toString());
    expect(saved.publicKey).toBe(registration.publicKey);
    expect(saved.auth).toBe(registration.auth);
  });
  it('does not remove another member’s endpoint', async function () {
    await push.register(other._id, registration);
    await agent
      .delete('/api/users/unified-push')
      .send({
        endpoint: registration.endpoint,
      })
      .expect(204);
    expect(await Registration.countDocuments()).toBe(1);
  });
  it('reports storage failures without accepting a registration', async function () {
    const save = stubMethod(Registration, 'findOneAndUpdate').mockRejectedValue(
      new Error('database unavailable'),
    );
    await agent
      .post('/api/users/unified-push')
      .send(registration)
      .expect(500, { message: 'Could not register message alerts.' });
    save.mockRestore();
    stubMethod(Registration, 'deleteOne').mockRejectedValue(
      new Error('database unavailable'),
    );
    await agent
      .delete('/api/users/unified-push')
      .send({
        endpoint: registration.endpoint,
      })
      .expect(500, { message: 'Could not remove message alerts.' });
  });
  it('sends an encrypted generic payload and removes a gone endpoint', async function () {
    const othersEndpoint = `${registration.endpoint}-other`;
    await push.register(other._id, {
      ...registration,
      endpoint: othersEndpoint,
    });
    const sent = stubMethod(webPush, 'sendNotification').mockResolvedValue(
      undefined,
    );
    const vapid = stubMethod(webPush, 'setVapidDetails');
    for (const statusCode of [404, 410]) {
      await push.register(user._id, registration);
      sent.mockClear();
      await push.notifyUnread(user._id, other._id);
      expect(sent).toHaveBeenCalledTimes(1);
      expect(sent.mock.calls[0]).toEqual([
        {
          endpoint: registration.endpoint,
          keys: { p256dh: key, auth: registration.auth },
        },
        JSON.stringify({ senderId: other._id.toString() }),
        { TTL: 3600 },
      ]);
      expect(vapid.mock.calls.at(-1)!).toEqual([
        config.webPush.subject,
        config.webPush.publicKey,
        config.webPush.privateKey,
      ]);
      sent.mockRejectedValue({ statusCode });
      await push.notifyUnread(user._id, other._id);
      sent.mockResolvedValue(undefined);
      expect((await Registration.find()).map(r => r.endpoint)).toEqual([
        othersEndpoint,
      ]);
    }
  });
  it('keeps registrations after a temporary push failure', async function () {
    await push.register(user._id, registration);
    const failure = { statusCode: 503 };
    stubMethod(webPush, 'sendNotification').mockRejectedValue(failure);
    stubMethod(webPush, 'setVapidDetails');
    const log = stubMethod(winston.Logger.prototype, 'log');
    await push.notifyUnread(user._id, other._id);
    expect(await Registration.countDocuments()).toBe(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0] as unknown[]).toEqual([
      'error',
      'UnifiedPush delivery failed.',
      { statusCode: 503 },
    ]);
  });
  it('does not send when Web Push is disabled', async function () {
    await push.register(user._id, registration);
    config.webPush.privateKey = '';
    const lookup = vi.spyOn(Registration, 'find');
    const sent = stubMethod(webPush, 'sendNotification');
    await push.notifyUnread(user._id, other._id);
    expect(lookup).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
  });
});
