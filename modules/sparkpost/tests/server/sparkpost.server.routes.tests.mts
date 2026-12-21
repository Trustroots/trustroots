import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import config from './../../../../config/config.mts';

describe('Sparkpost CRUD tests', () => {
  describe('Webhook endpoint', () => {
    let agent: ReturnType<typeof request.agent>;

    beforeAll(async () => {
      agent = request.agent(await express.init(mongoose.connection));
    });

    it('Should not be allowed to access endpoint without credentials', async () => {
      const res = await agent.post('/api/sparkpost/webhook').expect(401);

      expect(res.headers['www-authenticate']).toBe('Basic realm="Knock Knock"');
      expect(res.body.message).toBe('Access denied');
    });

    it('Should be allowed to access endpoint with credentials', async () => {
      const events = [
        {
          msys: {
            message_event: {
              type: 'delivery',
              campaign_id: 'example',
              timestamp: '1454442600',
            },
          },
        },
      ];

      await agent
        .post('/api/sparkpost/webhook')
        .auth(
          config.sparkpostWebhook.username,
          config.sparkpostWebhook.password,
        )
        .send(events)
        .expect(200);
    });
  });
});
