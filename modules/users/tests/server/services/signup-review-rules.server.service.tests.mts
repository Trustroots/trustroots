import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import * as utils from '../../../../../testutils/server/data.server.testutil.mts';
import * as rules from '../../../server/services/signup-review-rules.server.service.mts';
import { matchSignupProfile } from '../../../server/services/signup-safety.server.service.mts';
import mockModule from '../../../../../testutils/server/mock-module.mts';

const SignupReviewRules = mongoose.model('SignupReviewRules');

describe('Signup review rules service', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  it('normalises rules and rejects invalid or duplicate entries', () => {
    expect(
      rules.normaliseReviewRules([
        { kind: 'keyword', value: ' Fictional Phrase ' },
        { kind: 'email', value: ' Person@Example.test ' },
        { kind: 'domain', value: ' Example.test ' },
      ])!,
    ).toEqual([
      { kind: 'keyword', value: 'fictional phrase' },
      { kind: 'email', value: 'person@example.test' },
      { kind: 'domain', value: 'example.test' },
    ]);
    const keywords = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        kind: 'keyword',
        value: `k${i}`,
      }));
    expect(rules.normaliseReviewRules(keywords(500))!).toHaveLength(500);
    expect(
      rules.normaliseReviewRules([
        { kind: 'keyword', value: 'x'.repeat(254) },
      ])!,
    ).toHaveLength(1);
    for (const invalid of [
      [
        { kind: 'keyword', value: 'x' },
        { kind: 'keyword', value: ' X ' },
      ],
      keywords(501),
      [null],
      [Object.assign(() => {}, { kind: 'keyword', value: 'x' })],
      [{ kind: 'keyword', value: 5 }],
      [{ kind: 'keyword', value: 'x'.repeat(255) }],
      [{ kind: 'keyword', value: 'a\u0001' }],
      [{ kind: 'keyword', value: 'a\u007f' }],
      [{ kind: 'email', value: 'not-an-email' }],
      [{ kind: 'domain', value: 'not a domain' }],
      [{ kind: 'other', value: 'x' }],
      [{ kind: 'keyword', value: '  ' }],
    ])
      expect(rules.normaliseReviewRules(invalid)).toBe(null);
  });

  it('matches profile keywords, exact email addresses and exact domains', () => {
    const configured = rules.normaliseReviewRules([
      { kind: 'keyword', value: 'fictional' },
      { kind: 'email', value: 'person@example.test' },
      { kind: 'domain', value: 'example.test' },
    ])!;
    expect(
      rules.matchReviewRules(
        { displayName: 'A Fictional Person', email: 'Person@Example.test' },
        configured,
      ),
    ).toEqual([
      'keyword: fictional',
      'email: person@example.test',
      'domain: example.test',
    ]);
    expect(
      rules.matchReviewRules(
        { displayName: 'Person', email: 'other@example.test' },
        configured,
      ),
    ).toEqual(['domain: example.test']);
    expect(
      rules.matchReviewRules({ email: ' person@example.test ' }, configured),
    ).toEqual(['email: person@example.test', 'domain: example.test']);
    expect(
      rules.matchReviewRules(
        { firstName: 'Fic', lastName: 'tional', email: 'x@other.test' },
        configured,
      ),
    ).toEqual([]);
  });

  it('matches a signup against the persisted review rules', async () => {
    await SignupReviewRules.create({
      _id: rules.RULES_ID,
      revision: 1,
      rules: [{ kind: 'keyword', value: 'fictional' }],
    });
    expect(
      await rules.matchSignupReviewRules({ displayName: 'A Fictional Member' }),
    ).toEqual(['keyword: fictional']);
  });

  it('uses built-in keyword rules when no saved rules exist', async () => {
    const loaded = await rules.getReviewRules();
    expect(loaded.revision).toBe(0);
    expect(loaded.rules.length).toBeGreaterThan(0);
    expect(loaded.rules.every(rule => rule.kind === 'keyword')).toBe(true);
  });

  it('logs and falls back to built-in signup matching if saved rules cannot be loaded', async () => {
    const error = new Error('Fictional storage failure');
    const findById = stubMethod(SignupReviewRules, 'findById').mockReturnValue({
      lean: () => Promise.reject(error),
    } as unknown as ReturnType<typeof SignupReviewRules.findById>);
    const logs: unknown[][] = [];
    const service = await mockModule<typeof rules>(
      new URL(
        '../../../server/services/signup-review-rules.server.service.mts',
        import.meta.url,
      ),
      {
        '@trustroots/logger': (...args: unknown[]) => logs.push(args),
      },
    );
    const profile = { displayName: 'Fictional ordinary member' };
    const result = await service.matchSignupReviewRules(profile);
    expect(result).toEqual(matchSignupProfile(profile));
    expect(findById).toHaveBeenCalledExactlyOnceWith('signup-review');
    expect(logs).toEqual([
      ['error', 'Signup review rules could not be loaded.', { error }],
    ]);
  });
});
