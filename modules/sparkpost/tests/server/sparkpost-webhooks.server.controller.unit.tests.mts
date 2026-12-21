import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  matchesCalls,
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import config from './../../../../config/config.mts';
import winston from 'winston';
import statService from './../../../stats/server/services/stats.server.service.mts';
import controller from './../../server/controllers/sparkpost-webhooks.server.controller.mts';
import mongoose from 'mongoose';
type WebhookEvent = { msys?: Record<string, Record<string, unknown>> };
type StatPoint =
  import('../../../stats/server/services/stats.server.service.mts').StatObject;
type WebhookController =
  typeof import('../../server/controllers/sparkpost-webhooks.server.controller.mts').default;
type MockResponse = {
  body: unknown;
  headers: Record<string, string>;
  statusCode: number;
  status(code: number): MockResponse;
  send(body?: unknown): MockResponse;
  end(): MockResponse;
  set(key: string, value: string): MockResponse;
  waitForResponse(): Promise<MockResponse>;
};

function mockResponse(): MockResponse {
  let resolveResponse!: (response: MockResponse) => void;
  const promise = new Promise<MockResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: MockResponse = {
    body: null,
    headers: {},
    statusCode: 200,
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(body) {
      res.body = body;
      resolveResponse(res);
      return res;
    },
    end() {
      resolveResponse(res);
      return res;
    },
    set(key, value) {
      res.headers[key] = value;
      return res;
    },
    waitForResponse: () => promise,
  };
  return res;
}

function authHeader(username: string, password: string) {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

function receiveBatch(
  webhookController: WebhookController,
  body: unknown,
  res: MockResponse,
  batchId?: string,
) {
  webhookController.receiveBatch(
    { body, get: () => batchId } as unknown as Parameters<
      typeof webhookController.receiveBatch
    >[0],
    res as unknown as Parameters<typeof webhookController.receiveBatch>[1],
  );
}

function authenticate(
  webhookController: WebhookController,
  headers: Record<string, string>,
  res: MockResponse,
  next: () => void = () => {},
) {
  webhookController.basicAuthenticate(
    { headers } as unknown as Parameters<
      typeof webhookController.basicAuthenticate
    >[0],
    res as unknown as Parameters<typeof webhookController.basicAuthenticate>[1],
    next,
  );
}

function loadController(
  options: { statError?: Error; enabled?: boolean } = {},
) {
  const stat = stubMethod(statService, 'stat') as unknown as Mock<
    (
      ...args: [point: StatPoint, callback: (error?: Error | null) => void]
    ) => void
  >;
  stat.mockImplementation((_statsObject, callback) => {
    callback(options.statError || null);
  });
  const log = stubMethod(winston.Logger.prototype, 'log');
  overrideProperty(config, 'sparkpostWebhook', {
    enabled: options.enabled !== false,
    password: 'secret',
    username: 'sparkpost',
  });

  return { controller, log, stat };
}

function processEvent(controller: WebhookController, event: WebhookEvent) {
  return new Promise<Error | null | undefined>(resolve => {
    controller.processAndSendMetrics(event, err => resolve(err));
  });
}

describe('SparkPost webhook controller unit tests', () => {
  afterEach(restoreMocks);

  function stubPreferenceUpdate(error?: Error) {
    const exec = vi.fn();
    if (error) exec.mockRejectedValue(error);
    else exec.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
    const updateOne = vi.fn().mockReturnValue({ exec });
    stubMethod(mongoose, 'model').mockReturnValue({
      updateOne,
    } as unknown as ReturnType<typeof mongoose.model>);
    return { updateOne, exec };
  }

  it('treats a whitespace-only batch ID as missing', async () => {
    const { controller, stat } = loadController();
    const model = stubMethod(mongoose, 'model');
    const res = mockResponse();
    const batch = [{ msys: { message_event: { type: 'delivery' } } }];
    receiveBatch(controller, batch, res, '  ');
    await res.waitForResponse();
    expect(res.statusCode).toBe(200);
    expect(model).not.toHaveBeenCalled();
    expect(stat).toHaveBeenCalledTimes(1);
  });

  for (const type of ['list_unsubscribe', 'link_unsubscribe']) {
    it(`persists ${type} opt-outs before acknowledging a batch`, async () => {
      const { controller, stat } = loadController();
      const { updateOne, exec } = stubPreferenceUpdate();
      let finish!: () => void;
      exec.mockReturnValue(new Promise<void>(resolve => (finish = resolve)));
      const res = mockResponse();

      receiveBatch(
        controller,
        [
          {
            msys: {
              unsubscribe_event: {
                type,
                rcpt_to: ' MEMBER@example.test ',
              },
            },
          },
        ],
        res,
      );

      expect(stat).not.toHaveBeenCalled();
      finish();
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(updateOne).toHaveBeenCalledWith(
        { email: 'member@example.test', newsletter: true },
        { $set: { newsletter: false } },
      );
      expect(stat).toHaveBeenCalledTimes(1);
    });
  }

  it('ignores malformed recipients and unrelated events without querying users', async () => {
    const { controller } = loadController();
    const { updateOne } = stubPreferenceUpdate();
    const events: WebhookEvent[] = [
      {},
      { msys: {} },
      {
        msys: {
          message_event: {
            type: 'list_unsubscribe',
            rcpt_to: 'member@example.test',
          },
        },
      },
      {
        msys: {
          unsubscribe_event: {
            type: 'delivery',
            rcpt_to: 'member@example.test',
          },
        },
      },
      ...[undefined, null, '', ' ', 'invalid', 42, { $ne: null }].map(
        rcpt_to => ({
          msys: { unsubscribe_event: { type: 'list_unsubscribe', rcpt_to } },
        }),
      ),
    ];
    for (const event of events) {
      await new Promise<void>(resolve =>
        controller.processUnsubscribe(event, () => resolve()),
      );
    }
    expect(updateOne).not.toHaveBeenCalled();
  });

  it('returns a retryable response when an opt-out cannot be persisted', async () => {
    const { controller, stat } = loadController();
    stubPreferenceUpdate(new Error('database unavailable'));
    const res = mockResponse();

    receiveBatch(
      controller,
      [
        {
          msys: {
            unsubscribe_event: {
              type: 'list_unsubscribe',
              rcpt_to: 'member@example.test',
            },
          },
        },
      ],
      res,
    );
    await res.waitForResponse();

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({
      message: 'Could not process SparkPost unsubscribe events.',
    });
    expect(stat).not.toHaveBeenCalled();
  });

  it('keeps a persisted opt-out when metrics fail', async () => {
    const { controller } = loadController({
      statError: new Error('metrics unavailable'),
    });
    const { updateOne } = stubPreferenceUpdate();
    const res = mockResponse();
    receiveBatch(
      controller,
      [
        {
          msys: {
            unsubscribe_event: {
              type: 'link_unsubscribe',
              rcpt_to: 'member@example.test',
            },
          },
        },
      ],
      res,
    );
    await res.waitForResponse();
    expect(res.statusCode).toBe(200);
    expect(updateOne).toHaveBeenCalledTimes(1);
  });

  it('logs and ignores events with invalid category or type', async () => {
    const { controller, log, stat } = loadController();

    const err = await processEvent(controller, {
      msys: {
        unknown_event: {
          type: 'unknown-type',
        },
      },
    });

    expect(err).not.to.exist;
    expect(stat).not.toHaveBeenCalled();
    expect(
      matchesCalls(log, 'calledWith', [
        'error',
        'Could not validate SparkPost event webhook.',
      ]),
    ).toBe(true);
  });

  it('normalizes valid webhook metrics with campaign, country and timestamp', async () => {
    const { controller, stat } = loadController();

    const err = await processEvent(controller, {
      msys: {
        message_event: {
          campaign_id: 'My Campaign! 2026',
          geo_ip: { country: 'n$l' },
          timestamp: '1454442600',
          type: 'delivery',
        },
      },
    });

    expect(err).not.to.exist;
    expect(stat).toHaveBeenCalledTimes(1);
    const statsObject = stat.mock.calls[0][0];
    expect(statsObject.namespace).toBe('transactionalEmailEvent');
    expect(statsObject.tags!).toEqual({
      category: 'message_event',
      type: 'delivery',
    });
    expect(statsObject.meta!).toEqual({
      campaignId: 'my-campaign-2026',
      country: 'NL',
    });
    expect(statsObject.time!.toISOString()).toBe('2016-02-02T19:50:00.000Z');
  });

  it('leaves optional metadata empty when campaign and country are invalid', async () => {
    const { controller, stat } = loadController();

    const err = await processEvent(controller, {
      msys: {
        track_event: {
          campaign_id: '',
          geo_ip: { country: 'Finland' },
          type: 'open',
        },
      },
    });

    expect(err).not.to.exist;
    expect(stat).toHaveBeenCalledTimes(1);
    expect(stat.mock.calls[0][0].meta!).toEqual({
      campaignId: '',
      country: '',
    });
    expect(stat.mock.calls[0][0].time).not.to.exist;
  });

  it('rejects batches that are not a non-empty array', async () => {
    const { controller } = loadController();
    for (const body of [undefined, {}, [], 'events']) {
      const res = mockResponse();
      receiveBatch(controller, body, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ message: 'Bad request.' });
    }
  });

  it('ignores events without a msys payload without logging or sending metrics', async () => {
    const { controller, log, stat } = loadController();

    for (const event of [{}, { msys: {} }]) {
      expect(await processEvent(controller, event)).not.to.exist;
    }

    expect(stat).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  const eventCategories = [
    'message_event',
    'relay_event',
    'track_event',
    'gen_event',
    'unsubscribe_event',
  ];
  const eventTypes = [
    'injection',
    'delivery',
    'policy_Rejection',
    'delay',
    'bounce',
    'out_of_band',
    'spam_complaint',
    'generation_failure',
    'generation_rejection',
    'policy_rejection',
    'sms_status',
    'link_unsubscribe',
    'list_unsubscribe',
    'relay_delivery',
    'relay_injection',
    'relay_rejection',
    'relay_tempfail',
    'relay_permfail',
    'open',
    'click',
  ];

  for (const category of eventCategories) {
    it(`sends metrics for the ${category} category`, async () => {
      const { controller, stat } = loadController();

      expect(
        await processEvent(controller, {
          msys: { [category]: { type: 'open' } },
        }),
      ).not.to.exist;

      expect(stat).toHaveBeenCalledTimes(1);
      expect(stat.mock.calls[0][0].tags!).toEqual({
        category,
        type: 'open',
      });
    });
  }

  for (const type of eventTypes) {
    it(`sends metrics for the ${type} type`, async () => {
      const { controller, stat } = loadController();

      expect(
        await processEvent(controller, {
          msys: { message_event: { type } },
        }),
      ).not.to.exist;

      expect(stat).toHaveBeenCalledTimes(1);
      expect(stat.mock.calls[0][0].tags!).toEqual({
        category: 'message_event',
        type,
      });
    });
  }

  it('logs the category and type of events it cannot validate', async () => {
    const { controller, log } = loadController();

    await processEvent(controller, {
      msys: { unknown_event: { type: 'unknown-type' } },
    });

    expect((log.mock.calls[0] as unknown[]).slice(0, 3)).toEqual([
      'error',
      'Could not validate SparkPost event webhook.',
      { type: 'unknown-type', category: 'unknown_event' },
    ]);
  });

  it('ignores a valid category with an unknown type and the reverse', async () => {
    const { controller, stat } = loadController();

    await processEvent(controller, {
      msys: { message_event: { type: 'unknown-type' } },
    });
    await processEvent(controller, {
      msys: { unknown_event: { type: 'open' } },
    });
    // JSON payloads can carry null where the types expect an event object
    await processEvent(controller, {
      msys: { message_event: null },
    } as unknown as WebhookEvent);

    expect(stat).not.toHaveBeenCalled();
  });

  it('truncates long campaign ids at a word boundary within 255 characters', async () => {
    const { controller, stat } = loadController();

    await processEvent(controller, {
      msys: {
        message_event: { campaign_id: 'abcd '.repeat(100), type: 'delivery' },
      },
    });

    expect(stat.mock.calls[0][0].meta!.campaignId).toBe(
      `${'abcd-'.repeat(50)}abcd`,
    );
  });

  it('leaves the campaign id empty when it is not a string', async () => {
    const { controller, stat } = loadController();

    await processEvent(controller, {
      msys: { message_event: { campaign_id: 12345, type: 'delivery' } },
    });
    await processEvent(controller, {
      msys: { message_event: { type: 'open' } },
    });

    expect(stat.mock.calls.length).toBe(2);
    for (const call of stat.mock.calls.map(args => ({ args }))) {
      expect(call.args[0].meta!.campaignId).toBe('');
    }
  });

  it('accepts three-letter country codes but not longer ones', async () => {
    const { controller, stat } = loadController();

    for (const country of ['usa', 'usaa']) {
      await processEvent(controller, {
        msys: { message_event: { geo_ip: { country }, type: 'delivery' } },
      });
    }

    expect(stat.mock.calls[0][0].meta!.country).toBe('USA');
    expect(stat.mock.calls[1][0].meta!.country).toBe('');
  });

  it('denies webhook auth when credentials are missing', () => {
    const { controller } = loadController();
    const res = mockResponse();

    authenticate(controller, {}, res);

    expect(res.statusCode).toBe(401);
    expect(res.headers['WWW-Authenticate']).toBe('Basic realm="Knock Knock"');
  });

  it('denies webhook auth when username is wrong', () => {
    const { controller } = loadController();
    const res = mockResponse();

    authenticate(
      controller,
      { authorization: authHeader('wrong', 'secret') },
      res,
    );

    expect(res.statusCode).toBe(401);
  });
});
