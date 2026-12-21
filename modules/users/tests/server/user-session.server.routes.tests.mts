import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import influxService from '../../../stats/server/services/influx.server.service.mts';
import request from 'supertest';
import mongoose from 'mongoose';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

const User = mongoose.model<UserRecord, UserModel>('User');

describe('Sign-in session confirmation', function () {
  let app: Awaited<ReturnType<typeof express.init>>;

  before(async function () {
    app = await express.init(mongoose.connection);
  });

  afterEach(() => vi.restoreAllMocks());
  afterEach(utils.clearDatabase);

  it('returns an anonymous identity without creating a cookie or allowing caching', async function () {
    const response = await request(app).get('/api/auth/session').expect(200);
    expect(response.body).toEqual({ userId: null });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.vary).toMatch(/Cookie/);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('recognises the signed-in account only when its session cookie is returned', async function () {
    const credentials = {
      username: 'sessiontestmember',
      password: 'ExamplePassword123!',
    };
    const user = await new User({
      ...credentials,
      firstName: 'Example',
      lastName: 'Member',
      displayName: 'Example Member',
      email: 'session-member@example.test',
      provider: 'local',
      roles: ['user'],
    }).save();
    const backend = stubMethod(influxService, 'stat');
    const agent = request.agent(app);
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    expect(backend).toHaveBeenCalled();
    backend.mock.calls
      .map(args => ({ args }))
      .forEach(call => call.args[1](new Error('unavailable')));
    const response = await agent.get('/api/auth/session').expect(200);
    expect(response.body).toEqual({ userId: String(user._id) });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.vary).toMatch(/Cookie/);

    const withoutCookie = await request(app)
      .get('/api/auth/session')
      .expect(200);
    expect(withoutCookie.body).toEqual({ userId: null });
    await agent
      .post('/api/auth/signout')
      .set('X-Trustroots-Request', '1')
      .expect(302);
    const signedOut = await agent.get('/api/auth/session').expect(200);
    expect(signedOut.body).toEqual({ userId: null });
  });
});
