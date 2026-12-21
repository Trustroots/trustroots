import { vi } from 'vitest';
import assert from 'node:assert/strict';
import mockModule from './../../../../../testutils/server/mock-module.mts';

type CreateSendEmailJob =
  typeof import('../../../server/jobs/send-email.server.job.mts').default;

async function loadJob(
  sendError: Error | null,
  allow: boolean | Error = true,
  mailMode = 'live',
  accepted: boolean | string[] = true,
  serverMessageId?: unknown,
  deliverReminder: 'send' | 'skip' | Error = 'send',
) {
  const events: unknown[][] = [];
  const reminders: unknown[] = [];
  const transport = {
    sent: [] as unknown[],
    closed: 0,
    async sendMail(data: unknown) {
      transport.sent.push(data);
      if (sendError) throw sendError;
      if (!accepted) return undefined;
      return {
        accepted: Array.isArray(accepted) ? accepted : ['member@example.test'],
        serverMessageId,
      };
    },
    close() {
      transport.closed++;
    },
  };
  const { default: createSendEmailJob } = await mockModule<{
    default: CreateSendEmailJob;
  }>(
    new URL('../../../server/jobs/send-email.server.job.mts', import.meta.url),
    {
      nodemailer: {
        createTransport(options: unknown) {
          assert.deepEqual(options, { fictional: 'transport' });
          return transport;
        },
      },
      '../../../../config/config.mts': {
        domain: 'example.test',
        mailMode,
        mailer: { options: { fictional: 'transport' } },
      },
      '@trustroots/logger': (...args: unknown[]) => {
        events.push(args);
      },
    },
  );
  const job = createSendEmailJob({
    async canDeliverNotificationEmail() {
      if (allow instanceof Error) throw allow;
      return allow;
    },
    async deliverSignupReminder(reminder, email, send) {
      reminders.push({ reminder, email });
      if (deliverReminder instanceof Error) throw deliverReminder;
      if (deliverReminder === 'send') await send();
    },
  });
  return { job, events, transport, reminders };
}

const messageId = '<agenda-fictional-job-id@example.test>';
const email = {
  to: { name: 'Fictional Member', address: 'member@example.test' },
  from: 'trustroots@example.test',
  subject: 'Fictional subject',
  html: '<p>Hello</p>',
  text: 'Hello',
};

describe('job: send email (delivery and logging)', function () {
  const modes = [
    ['live', 'Queued email accepted by SMTP', true],
    ['allowlist', 'Queued email accepted by SMTP', true],
    ['allowlist', 'Queued email finished in allowlist mode', false],
    ['capture', 'Queued email captured', false],
  ] as const;
  for (const [mailMode, outcome, accepted] of modes) {
    it(`records ${mailMode} mail as ${outcome}`, async function () {
      const { job, events, transport } = await loadJob(
        null,
        true,
        mailMode,
        accepted,
      );
      const clock = vi.useFakeTimers({ now: 1000, toFake: ['Date'] });
      try {
        const error = await new Promise<Error | null | undefined>(resolve =>
          job(
            {
              attrs: { _id: 'fictional-job-id', data: email, failCount: 1 },
            } as never,
            resolve,
          ),
        );
        assert.equal(error, undefined);
        assert.deepEqual(transport.sent, [{ ...email, messageId }]);
        assert.equal(transport.closed, 1);
        assert.deepEqual(events, [
          [
            'info',
            outcome,
            {
              jobId: 'fictional-job-id',
              attempt: 2,
              mailMode,
              messageId,
              processingMs: 0,
            },
          ],
        ]);
      } finally {
        clock.useRealTimers();
      }
    });
  }

  it('logs a well-formed provider Message-ID without raw transport details', async function () {
    const valid = '<server-123@smtp1.example.test>';
    for (const [mode, id, expected] of [
      ['live', valid, valid],
      ['live', '<bad\nid@smtp.example.test>', undefined],
      ['live', 'prefix' + valid, undefined],
      ['live', valid + 'suffix', undefined],
      ['live', [valid], undefined],
      ['capture', valid, undefined],
      ['live', { toString: () => valid }, undefined],
      ['live', 'prefix' + valid, undefined],
      ['live', valid + 'suffix', undefined],
      ['live', '<bad\nid@smtp.example.test>', undefined],
    ] as const) {
      const { job, events } = await loadJob(null, true, mode, true, id);
      const error = await new Promise<Error | null | undefined>(resolve =>
        job(
          { attrs: { _id: 'fictional-job-id', data: email } } as never,
          resolve,
        ),
      );
      assert.equal(error, undefined);
      const metadata = events[0][2] as { providerMessageId?: string };
      assert.equal(metadata.providerMessageId, expected);
      assert.equal(JSON.stringify(metadata).includes(email.to.address), false);
    }
  });

  it('requires recipient acceptance for live mail', async function () {
    const { job, events, transport } = await loadJob(null, true, 'live', []);
    const error = await new Promise<Error | null | undefined>(resolve =>
      job(
        { attrs: { _id: 'fictional-job-id', data: email } } as never,
        resolve,
      ),
    );
    assert.equal(
      error?.message,
      'Mail authentication or configuration failure',
    );
    assert.equal(transport.closed, 1);
    assert.deepEqual(events, []);
  });

  it('uses the exact deadline and records elapsed processing time', async function () {
    const { job, events, transport } = await loadJob(null);
    const clock = vi.useFakeTimers({ now: 1000, toFake: ['Date'] });
    try {
      for (const deadline of [1000, 1001]) {
        const error = await new Promise<Error | null | undefined>(resolve =>
          job(
            {
              attrs: {
                data: { ...email, deliveryDeadline: new Date(deadline) },
              },
            } as never,
            resolve,
          ),
        );
        assert.equal(error, undefined);
      }
      assert.equal(transport.sent.length, 1);
      assert.equal(events[0][1], 'Queued email expired');
      assert.equal(events[1][1], 'Queued email accepted by SMTP');
      assert.equal((events[1][2] as { processingMs: number }).processingMs, 0);
    } finally {
      clock.useRealTimers();
    }
  });

  it('skips past-deadline mail', async function () {
    const { job, events, transport } = await loadJob(null);
    const error = await new Promise<Error | null | undefined>(resolve =>
      job(
        {
          attrs: {
            _id: 'fictional-job-id',
            data: { ...email, deliveryDeadline: new Date(0) },
          },
        } as never,
        resolve,
      ),
    );
    assert.equal(error, undefined);
    assert.deepEqual(transport.sent, []);
    assert.deepEqual(events, [
      [
        'info',
        'Queued email expired',
        { jobId: 'fictional-job-id', attempt: 1, mailMode: 'live' },
      ],
    ]);
  });

  it('expires mail at the deadline and delivers it before the deadline', async function () {
    const clock = vi.useFakeTimers({ now: 1000, toFake: ['Date'] });
    try {
      for (const deadline of [1000, 1001]) {
        const { job, transport } = await loadJob(null);
        const error = await new Promise<Error | null | undefined>(resolve =>
          job(
            {
              attrs: {
                data: { ...email, deliveryDeadline: new Date(deadline) },
              },
            },
            resolve,
          ),
        );
        assert.equal(error, undefined);
        assert.equal(transport.sent.length, deadline === 1000 ? 0 : 1);
      }
    } finally {
      clock.useRealTimers();
    }
  });

  it('delivers signup reminders through the signup reminder gate', async function () {
    const reminder = {
      userId: 'fictional-member',
      emailToken: 'fictional-token',
    };
    for (const deliverReminder of ['send', 'skip'] as const) {
      const { job, transport, reminders } = await loadJob(
        null,
        true,
        'live',
        true,
        undefined,
        deliverReminder,
      );
      const error = await new Promise<Error | null | undefined>(resolve =>
        job(
          {
            attrs: {
              _id: 'fictional-job-id',
              data: { ...email, signupReminder: reminder },
            },
          } as never,
          resolve,
        ),
      );
      assert.equal(error, undefined);
      assert.deepEqual(reminders, [{ reminder, email: 'member@example.test' }]);
      assert.deepEqual(
        transport.sent,
        deliverReminder === 'send' ? [{ ...email, messageId }] : [],
      );
    }
  });

  it('checks optional mail before delivering it', async function () {
    const optionalEmail = {
      ...email,
      notificationEmail: { userId: 'fictional-member', category: 'hosting' },
    };
    const failure = new Error('database failed');
    for (const allow of [true, false, failure]) {
      const { job, transport, events } = await loadJob(null, allow);
      const error = await new Promise<Error | null | undefined>(resolve =>
        job(
          { attrs: { _id: 'fictional-job-id', data: optionalEmail } } as never,
          resolve,
        ),
      );
      if (allow === false) {
        assert.deepEqual(events, [
          [
            'info',
            'Queued email skipped by notification policy',
            { jobId: 'fictional-job-id', attempt: 1, mailMode: 'live' },
          ],
        ]);
      }
      assert.equal(
        error?.message,
        allow === failure ? 'Mail processing failed' : undefined,
      );
      assert.deepEqual(
        transport.sent,
        allow === true ? [{ ...email, messageId }] : [],
      );
      if (allow === false) {
        assert.deepEqual(events, [
          [
            'info',
            'Queued email skipped by notification policy',
            {
              jobId: 'fictional-job-id',
              attempt: 1,
              mailMode: 'live',
            },
          ],
        ]);
      }
    }
  });

  it('closes the transport and passes a sanitised error to Agenda', async function () {
    const failure = Object.assign(
      new Error('SMTP reply with a fictional secret'),
      {
        code: 'EENVELOPE',
        command: 'RCPT TO',
        responseCode: 550,
        response: '550 member@example.test',
      },
    );
    const { job, events, transport } = await loadJob(failure);
    const error = await new Promise<Error | null | undefined>(resolve =>
      job(
        { attrs: { _id: 'fictional-job-id', data: email } } as never,
        resolve,
      ),
    );
    assert.equal(error?.message, 'Mail recipient permanently rejected');
    assert.deepEqual(Object.entries(error!), [
      ['retryable', false],
      ['responseCode', 550],
    ]);
    assert.equal(transport.closed, 1);
    assert.deepEqual(events, []);
  });
});
