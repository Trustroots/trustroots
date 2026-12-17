import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'assert';
import proxyquire from './../../../../testutils/server/mock-module.mts';
import logRedaction from '@trustroots/logger/log-redaction';

const { redactMetadata, safeError } = logRedaction;

describe('logger workspace entry points', () => {
  it('preserves primitive values and omits binary and inherited metadata', () => {
    const metadata = Object.assign(Object.create({ inherited: 'example' }), {
      empty: null,
      missing: undefined,
      binary: Buffer.from('example'),
      count: 3,
    });
    assert.deepStrictEqual(redactMetadata(metadata), {
      empty: null,
      missing: undefined,
      binary: '[Binary data omitted]',
      count: 3,
    });
  });

  it('does not evaluate accessor properties on errors', () => {
    assert.deepStrictEqual(
      safeError(
        Object.assign(new Error('Example error'), { name: 'TypeError' }),
      ),
      { name: 'TypeError' },
    );
    const error = new Error('Example error');
    for (const key of ['name', 'code', 'status']) {
      Object.defineProperty(error, key, {
        get() {
          assert.fail('Error accessors must not be evaluated');
        },
      });
    }
    assert.deepStrictEqual(safeError(error), { name: 'Error' });
  });
});

type SafeValue =
  | undefined
  | null
  | boolean
  | number
  | string
  | SafeValue[]
  | { [key: string]: SafeValue };
type SafeRecord = { [key: string]: SafeValue };

function safeValue(value: unknown): SafeValue {
  if (value === null || value === undefined) return value;
  if (
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string'
  )
    return value;
  if (Array.isArray(value)) return value.map(safeValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, safeValue(child)]),
    );
  }
  throw new Error('Expected redacted output to contain only safe values');
}

function safeRecord(value: SafeValue): SafeRecord {
  if (value === null || Array.isArray(value) || typeof value !== 'object') {
    throw new Error('Expected redacted output to be an object');
  }
  return value;
}

function safeArray(value: SafeValue): SafeValue[] {
  if (!Array.isArray(value))
    throw new Error('Expected redacted output to be an array');
  return value;
}

describe('diagnostic log redaction', () => {
  it('redacts sensitive nested fields without changing event metadata or input', () => {
    const metadata = {
      event: 'password-reset',
      count: 3,
      reason: 'provider unavailable',
      credentials: {
        password: 'private-password',
        recovery_token: 'private-token',
        authorization: 'Bearer private-secret',
      },
      message: 'private conversation',
      stack: 'Error: recovery token private-token',
      report: '{"blocked-uri":"https://example.test/?token=private-token"}',
    };

    const redacted: SafeValue = safeValue(redactMetadata(metadata));

    assert.deepStrictEqual(redacted, {
      event: 'password-reset',
      count: 3,
      reason: 'provider unavailable',
      credentials: {
        password: '[REDACTED]',
        recovery_token: '[REDACTED]',
        authorization: '[REDACTED]',
      },
      message: '[REDACTED]',
      stack: '[REDACTED]',
      report: '[REDACTED]',
    });
    assert.strictEqual(metadata.credentials.password, 'private-password');
    assert.strictEqual(metadata.message, 'private conversation');
  });

  it('replaces circular and over-deep metadata with safe bounded values', () => {
    const cyclic: Record<string, unknown> = { event: 'cycle' };
    cyclic.self = cyclic;

    let nested: Record<string, unknown> = { secret: 'nested secret' };
    for (let index = 0; index < 10; index += 1) nested = { nested };

    const redacted = safeRecord(safeValue(redactMetadata({ cyclic, nested })));
    assert.strictEqual(safeRecord(redacted.cyclic).self, '[Circular]');
    let deepest: SafeValue = redacted.nested;
    while (
      deepest &&
      typeof deepest === 'object' &&
      !Array.isArray(deepest) &&
      deepest.nested
    ) {
      deepest = deepest.nested;
    }
    assert.strictEqual(deepest, '[Omitted: metadata depth limit]');
  });

  it('bounds wide objects and arrays without exposing the omitted values', () => {
    const wideObject: Record<string, unknown> = {};
    const wideArray: unknown[] = [];
    for (let index = 0; index < 1005; index += 1) {
      wideObject[`field${index}`] = `private-${index}`;
      wideArray.push(`private-${index}`);
    }

    const redactedObject = safeRecord(safeValue(redactMetadata(wideObject)));
    const redactedArray = safeValue(redactMetadata(wideArray));
    assert(Array.isArray(redactedArray));
    assert.strictEqual(
      redactedObject['[omitted]'],
      '[Omitted: metadata entry limit]',
    );
    assert.strictEqual(
      redactedArray[redactedArray.length - 1],
      '[Omitted: metadata entry limit]',
    );
    assert.strictEqual(Object.keys(redactedObject).length, 1001);
  });

  it('respects the prototype search limit and defaults to Error', () => {
    let candidate = Object.create(null);
    assert.deepStrictEqual(safeError(candidate), { name: 'Error' });
    candidate.name = 'RangeError';
    for (let depth = 1; depth <= 8; depth++) {
      candidate = Object.create(candidate);
      assert.deepStrictEqual(safeError(candidate), {
        name: depth < 8 ? 'RangeError' : 'Error',
      });
    }
  });

  it('accepts only safe error codes and finite numeric statuses', () => {
    for (const code of ['!EFAIL', 'EFAIL!', 'API_TOKEN', 'x', 42, ['EFAIL']]) {
      assert.deepStrictEqual(safeError({ code, status: '503' }), {
        name: 'Error',
      });
    }
    assert.deepStrictEqual(safeError({ status: Infinity }), { name: 'Error' });
  });

  it('shares the entry budget across nested arrays', () => {
    const wide = Array.from({ length: 1000 }, (_, index) => index);
    assert.deepStrictEqual(redactMetadata({ items: wide }), {
      items: [...wide.slice(0, 999), '[Omitted: metadata entry limit]'],
    });
    assert.deepStrictEqual(redactMetadata([wide, { last: true }]), [
      [...wide.slice(0, 999), '[Omitted: metadata entry limit]'],
      { '[omitted]': '[Omitted: metadata entry limit]' },
    ]);
  });

  it('omits nested array contents at precisely eight levels', () => {
    let input: unknown = { leaf: true };
    let expected: unknown = '[Omitted: metadata depth limit]';
    for (let depth = 0; depth < 8; depth++) {
      input = [input];
      expected = [expected];
    }
    assert.deepStrictEqual(redactMetadata(input), expected);
  });

  it('normalises punctuation in sensitive field names', () => {
    assert.deepStrictEqual(redactMetadata({ 'Pass.Word': 'example' }), {
      'Pass.Word': '[REDACTED]',
    });
  });

  it('retains the descriptors of redacted metadata fields', () => {
    assert.deepStrictEqual(
      Object.getOwnPropertyDescriptor(redactMetadata({ id: 1 }), 'id'),
      {
        value: 1,
        enumerable: true,
        configurable: true,
        writable: true,
      },
    );
  });

  it('omits Error messages and stacks while retaining safe classification', () => {
    const error = Object.assign(new Error('recovery token: private-token'), {
      code: 'ETIMEDOUT',
      status: 503,
    });

    assert.deepStrictEqual(redactMetadata({ error }), {
      error: { name: 'Error', code: 'ETIMEDOUT', status: 503 },
    });

    error.code = 'private token value';
    assert.deepStrictEqual(redactMetadata(error), {
      name: 'Error',
      status: 503,
    });

    const typedError = new TypeError('sensitive type message');
    assert.deepStrictEqual(redactMetadata(typedError), { name: 'TypeError' });
  });

  it('returns a safe classification when Error metadata cannot be inspected', () => {
    const error = new Error('private error');
    const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
    Object.getOwnPropertyDescriptor = function (object, key) {
      if (object === error) throw new Error('descriptor failure');
      return getOwnPropertyDescriptor.call(Object, object, key);
    };

    try {
      assert.deepStrictEqual(safeError(error), {
        name: 'Error',
        details: '[Uninspectable]',
      });
    } finally {
      Object.getOwnPropertyDescriptor = getOwnPropertyDescriptor;
    }
  });

  it('does not invoke accessors or throw for uninspectable objects', () => {
    let getterCalls = 0;
    const metadata = {};
    Object.defineProperty(metadata, 'diagnostic', {
      enumerable: true,
      get() {
        getterCalls += 1;
        return 'private diagnostic';
      },
    });
    Object.defineProperty(metadata, 'token', {
      enumerable: true,
      get() {
        getterCalls += 1;
        return 'private-token';
      },
    });
    const proxy = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('hidden');
        },
      },
    );

    const redacted = safeRecord(safeValue(redactMetadata({ metadata, proxy })));
    const redactedMetadata = safeRecord(redacted.metadata);
    assert.strictEqual(redactedMetadata.token, '[REDACTED]');
    assert.strictEqual(redactedMetadata.diagnostic, '[Accessor omitted]');
    assert.strictEqual(redacted.proxy, '[Uninspectable]');
    assert.strictEqual(getterCalls, 0);
  });

  it('handles revoked and hostile array proxies without throwing', () => {
    const revoked = Proxy.revocable([], {});
    revoked.revoke();
    const hostileLength = new Proxy([], {
      get(target, key) {
        if (key === 'length') throw new Error('hidden length');
        return Reflect.get(target, key);
      },
    });
    const hostileIndex = new Proxy(['private'], {
      getOwnPropertyDescriptor() {
        throw new Error('hidden item');
      },
    });

    assert.strictEqual(redactMetadata(revoked.proxy), '[Uninspectable]');
    assert.strictEqual(redactMetadata(hostileLength), '[Uninspectable]');
    assert.strictEqual(redactMetadata(hostileIndex), '[Uninspectable]');
  });

  it('contains failures from the binary-value classifier', () => {
    const isBuffer = Buffer.isBuffer;
    Buffer.isBuffer = (_value: unknown): _value is Buffer => {
      void _value;
      throw new Error('binary classification failed');
    };

    try {
      assert.strictEqual(redactMetadata({ safe: true }), '[Uninspectable]');
    } finally {
      Buffer.isBuffer = isBuffer;
    }
  });

  it('handles invalid dates, sparse arrays, and nested functions', () => {
    const sparse = [];
    sparse.length = 3;
    sparse[1] = () => {};
    Object.defineProperty(sparse, 0, {
      enumerable: true,
      get() {
        throw new Error('must not run');
      },
    });
    const metadata = {
      validDate: new Date('2025-01-01T00:00:00.000Z'),
      invalidDate: new Date(NaN),
      sparse,
    };

    const redacted = safeRecord(safeValue(redactMetadata(metadata)));
    assert.strictEqual(redacted.validDate, '2025-01-01T00:00:00.000Z');
    assert.strictEqual(redacted.invalidDate, '[Invalid Date]');
    const redactedSparse = safeArray(redacted.sparse);
    assert.strictEqual(redactedSparse.length, 3);
    assert.strictEqual(redactedSparse[0], '[Accessor omitted]');
    assert.strictEqual(redactedSparse[1], '[Function]');
    assert.strictEqual(redactedSparse[2], undefined);
  });

  it('copies an own __proto__ field without changing the output prototype', () => {
    const metadata = {};
    Object.defineProperty(metadata, '__proto__', {
      enumerable: true,
      value: { password: 'private-password' },
    });

    const redacted = safeRecord(safeValue(redactMetadata(metadata)));
    assert.strictEqual(Object.getPrototypeOf(redacted), Object.prototype);
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(redacted, '__proto__'),
      true,
    );
    assert.deepStrictEqual(redacted.__proto__, { password: '[REDACTED]' });
  });

  it('wraps Winston without changing event strings, callbacks or return values', async () => {
    const calls: Array<{ args: unknown[]; thisValue: unknown }> = [];
    const configurations: Array<{ transports: unknown[] }> = [];
    const returnValue = { accepted: true };
    const winston = {
      transports: { Console: function Console() {} },
      format: {
        combine: () => ({}),
        colorize: () => ({}),
        simple: () => ({}),
      },
      configure(options: { transports: unknown[] }) {
        configurations.push(options);
      },
      log(this: unknown, ...args: unknown[]) {
        calls.push({ args, thisValue: this });
        return returnValue;
      },
    };
    const consoleLog = stubMethod(console, 'log');
    let logger: typeof import('@trustroots/logger').default;
    try {
      ({ default: logger } = await proxyquire<
        typeof import('@trustroots/logger')
      >(new URL(import.meta.resolve('@trustroots/logger')), { winston }));
      assert.deepStrictEqual(consoleLog.mock.calls, [
        ['Logger just started #SQrUgw'],
      ]);
    } finally {
      consoleLog.mockRestore();
    }
    assert.deepStrictEqual(
      calls.map(call => call.args),
      [['info', 'Logger started #a5fKSK']],
    );
    assert.strictEqual((configurations[0] as { level?: string }).level, 'info');
    calls.length = 0;
    assert.strictEqual(configurations.length, 1);
    assert.strictEqual(configurations[0].transports.length, 1);
    assert.ok(
      configurations[0].transports[0] instanceof winston.transports.Console,
    );

    const callback = () => {};
    const result = logger(
      'error',
      'Recovery event token=not-inspected',
      {
        event: 'recovery-failed',
        reset_token: 'private-token',
        error: Object.assign(new Error('private error text'), {
          code: 'EFAIL',
        }),
      },
      callback,
    );

    assert.strictEqual(result, returnValue);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].thisValue, winston);
    const loggedArgs = calls[0].args;
    assert.strictEqual(loggedArgs[0], 'error');
    assert.strictEqual(loggedArgs[1], 'Recovery event token=not-inspected');
    assert.deepStrictEqual(loggedArgs[2], {
      event: 'recovery-failed',
      reset_token: '[REDACTED]',
      error: { name: 'Error', code: 'EFAIL' },
    });
    assert.strictEqual(loggedArgs[3], callback);

    const entry = { level: 'info', event: 'example' };
    logger(entry);
    assert.strictEqual(calls[1].args[0], entry);
  });
});
