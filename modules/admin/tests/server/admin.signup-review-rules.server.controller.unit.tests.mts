import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import * as controller from '../../server/controllers/admin.signup-review-rules.server.controller.mts';
import { strict as assert } from 'node:assert';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

interface TestResponse {
  statusCode: number;
  body: unknown;
  status(code: number): this;
  send(body: unknown): this;
}

function response(): TestResponse {
  const result: TestResponse = {
    statusCode: 200,
    body: null,
    status(code) {
      result.statusCode = code;
      return result;
    },
    send(body) {
      result.body = body;
      return result;
    },
  };
  return result;
}

const SignupReviewRules = mongoose.model('SignupReviewRules');

describe('Admin signup review rules controller unit tests', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects direct unauthorised requests to list and save rules', async () => {
    const listResponse = response();
    await controller.list({}, listResponse);
    expect(listResponse.statusCode).toBe(403);
    const saveResponse = response();
    await controller.save({}, saveResponse);
    expect(saveResponse.statusCode).toBe(403);
  });

  it('reports a read failure', async () => {
    stubMethod(SignupReviewRules, 'findById').mockReturnValue({
      lean: () => Promise.reject(new Error('storage unavailable')),
    } as unknown as ReturnType<typeof SignupReviewRules.findById>);
    const res = response();
    await controller.list({ user: { _id: 'admin', roles: ['admin'] } }, res);
    expect(res.statusCode).toBe(500);
  });

  it('rejects a direct save request that has no body', async () => {
    const res = response();
    await controller.save({ user: { _id: 'admin', roles: ['admin'] } }, res);
    expect(res.statusCode).toBe(400);
  });

  it('handles unique-key races and unexpected update failures', async () => {
    const AuditLog = mongoose.model('AuditLog');
    stubMethod(AuditLog.prototype, 'save').mockResolvedValue({});
    const duplicate = Object.assign(new Error('duplicate'), { code: 11000 });
    stubMethod(SignupReviewRules, 'findOneAndUpdate').mockRejectedValue(
      duplicate,
    );
    const duplicateResponse = response();
    await controller.save(
      {
        user: { _id: 'admin', roles: ['admin'] },
        body: { revision: 0, rules: [], confirmEmpty: true },
      },
      duplicateResponse,
    );
    expect(duplicateResponse.statusCode).toBe(409);

    vi.restoreAllMocks();
    stubMethod(AuditLog.prototype, 'save').mockResolvedValue({});
    stubMethod(SignupReviewRules, 'findOneAndUpdate').mockRejectedValue(
      new Error('database unavailable'),
    );
    const failedResponse = response();
    await controller.save(
      {
        user: { _id: 'admin', roles: ['admin'] },
        body: { revision: 0, rules: [], confirmEmpty: true },
      },
      failedResponse,
    );
    expect(failedResponse.statusCode).toBe(500);
  });
});

describe('Admin signup review rules controller with stored rules', () => {
  const AuditLog = mongoose.model<{ body: Record<string, unknown> }>(
    'AuditLog',
  );
  const admin = {
    _id: String(new mongoose.Types.ObjectId()),
    roles: ['admin'],
  };
  const rules = [{ kind: 'keyword', value: 'fictional phrase' }];
  const changed = {
    statusCode: 409,
    body: { message: 'Rules changed. Reload before saving again.' },
  };
  const saveFailed = {
    statusCode: 500,
    body: { message: 'Could not save signup review rules.' },
  };

  afterEach(async () => {
    vi.restoreAllMocks();
    await utils.clearDatabase();
  });

  async function call(
    action: 'list' | 'save',
    body?: Record<string, unknown>,
    user: { _id: string; roles: string[] } | null = admin,
  ) {
    const res = response();
    await controller[action]({ user, body } as never, res);
    return {
      statusCode: res.statusCode,
      body: JSON.parse(JSON.stringify(res.body)),
    };
  }

  it('explains refusals and read failures', async () => {
    for (const action of ['list', 'save'] as const) {
      assert.deepEqual(await call(action, undefined, null), {
        statusCode: 403,
        body: { message: 'Administrator access required.' },
      });
    }
    stubMethod(SignupReviewRules, 'findById').mockReturnValue({
      lean: () => Promise.reject(new Error('storage unavailable')),
    } as unknown as ReturnType<typeof SignupReviewRules.findById>);
    assert.deepEqual(await call('list'), {
      statusCode: 500,
      body: { message: 'Could not load signup review rules.' },
    });
  });

  it('requires a non-negative integer revision and confirmation to clear', async () => {
    for (const revision of ['0', -1]) {
      assert.deepEqual(await call('save', { revision, rules }), {
        statusCode: 400,
        body: {
          message:
            'Provide a current revision and at most 500 unique, valid keyword, email or domain rules.',
        },
      });
    }
    assert.deepEqual(await call('save', { revision: 0, rules: [] }), {
      statusCode: 400,
      body: {
        message: 'Confirm that you intend to disable all signup review rules.',
      },
    });
    assert.equal(await AuditLog.countDocuments(), 0);
  });

  it('saves and audits rules, then refuses a stale revision', async () => {
    assert.deepEqual(await call('save', { revision: 0, rules }), {
      statusCode: 200,
      body: { revision: 1, rules },
    });
    const audit = (await AuditLog.findOne().lean())!;
    assert.deepEqual(audit.body, { revision: 0, rules, confirmEmpty: false });
    assert.deepEqual(await call('save', { revision: 0, rules }), changed);
  });

  it('does not recreate rules removed after they were read', async () => {
    stubMethod(SignupReviewRules, 'findById').mockReturnValue({
      lean: () => Promise.resolve({ _id: 'signup-review', revision: 1, rules }),
    } as unknown as ReturnType<typeof SignupReviewRules.findById>);
    assert.deepEqual(await call('save', { revision: 1, rules }), changed);
    vi.restoreAllMocks();
    assert.equal(await SignupReviewRules.countDocuments(), 0);
  });

  it('reports only duplicate-key update failures as conflicts', async () => {
    for (const [failure, expected] of [
      [Object.assign(new Error('duplicate'), { code: 11000 }), changed],
      [Object.assign(new Error('validation'), { code: 121 }), saveFailed],
      [{ code: 121 }, saveFailed],
      ['unavailable', saveFailed],
      [null, saveFailed],
    ] as const) {
      stubMethod(SignupReviewRules, 'findOneAndUpdate').mockImplementation(
        () => Promise.reject(failure) as never,
      );
      assert.deepEqual(await call('save', { revision: 0, rules }), expected);
      vi.restoreAllMocks();
    }
  });
});
