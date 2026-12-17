import { expect, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import express from 'express';
import config from '../../../../config/config.mts';
import policy from '../../server/policies/experiences.server.policy.mts';
import controller from '../../server/controllers/experiences.server.controller.mts';
import changes from '../../server/controllers/experience-changes.server.controller.mts';
import registerRoutes from '../../server/routes/experiences.server.routes.mts';
import request from 'supertest';

describe('Experiences routes unit tests', () => {
  afterEach(() => restoreMocks());
  function buildApp(referenceEnabled: boolean) {
    const app = express();
    overrideProperty(config.featureFlags, 'reference', referenceEnabled);
    stubMethod(policy, 'isAllowed').mockImplementation(
      async (req, res, next) => {
        next();
      },
    );
    stubMethod(policy, 'isAllowedChange').mockImplementation(
      async (req, res, next) => {
        next();
      },
    );
    for (const name of [
      'create',
      'readMany',
      'getCount',
      'getSuggestion',
      'readReplyRecipient',
      'readMine',
      'readOne',
    ] as const) {
      stubMethod(controller, name).mockImplementation(async (req, res) => {
        res.status(200).json({ action: name } as never);
      });
    }
    stubMethod(controller, 'experienceById').mockImplementation(
      (req, res, next) => next(),
    );
    for (const name of ['readAccess', 'submit', 'readMine'] as const) {
      stubMethod(changes, name).mockImplementation(async (req, res) => {
        res.status(200).json({ action: name } as never);
      });
    }
    registerRoutes(app);
    return app;
  }

  it('does not register experience routes when reference is disabled', async () => {
    const app = buildApp(false);
    const res = await request(app).get('/api/experiences');
    expect(res.status).toBe(404);
  });

  it('registers experience routes when reference is enabled', async () => {
    const client = request(buildApp(true));
    for (const [method, path, action] of [
      ['post', '/api/experiences', 'create'],
      ['get', '/api/experiences', 'readMany'],
      ['get', '/api/experiences/count', 'getCount'],
      ['get', '/api/experiences/suggestion', 'getSuggestion'],
      ['get', '/api/experiences/reply-recipient/member', 'readReplyRecipient'],
      ['get', '/api/my-experience', 'readMine'],
      ['get', '/api/experiences/000000000000000000000001', 'readOne'],
      [
        'get',
        '/api/experiences/000000000000000000000001/change-access',
        'readAccess',
      ],
      [
        'post',
        '/api/experiences/000000000000000000000001/change-requests',
        'submit',
      ],
      [
        'get',
        '/api/experiences/000000000000000000000001/change-requests/mine',
        'readMine',
      ],
    ] as const) {
      await client[method](path).expect(200, { action });
    }
  });

  it('shares a client limit across routes before loading experiences', async () => {
    overrideProperty(config, 'experienceApiRequestsPerMinute', 120);
    const app = buildApp(true);
    const client = request(app);
    const first = await client
      .get('/api/experiences/count')
      .expect(200)
      .expect('RateLimit-Policy', /q=120; w=60;/);
    expect(first.headers['x-ratelimit-limit'] === undefined).toBe(true);

    for (let count = 1; count < 120; count++) {
      await client.get('/api/experiences/count').expect(200);
    }

    await client
      .get('/api/experiences/000000000000000000000001')
      .expect(429, {
        message: 'Too many experience requests. Please try again later.',
      })
      .expect('Retry-After', /^\d+$/);
    expect(controller.experienceById as Mock).not.toHaveBeenCalled();

    Object.defineProperty(app.request, 'ip', { value: undefined });
    await client.get('/api/experiences/count').expect(200);
  });
});
