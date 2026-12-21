import { expect, vi } from 'vitest';
import {
  matchesCalls,
  stubMethod,
  restoreMocks,
} from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import config from '../../../../config/config.mts';
import { finalizeEvent, getPublicKey, nip19 } from 'nostr-tools';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import '../../server/models/user.server.model.mts';
import {
  createChallenge,
  consumeProof,
  decodeNpub,
  normaliseNpub,
} from '../../server/services/nostr-proof.server.service.mts';
import { challenge } from '../../server/controllers/users.nostr.server.controller.mts';
import profileController from '../../server/controllers/users.profile.server.controller.mts';

type UserRecord =
  import('../../server/models/user.server.types.mts').UserServerRecord;
type UserModel =
  import('../../server/models/user.server.types.mts').UserServerModel;
const User = mongoose.model<UserRecord, UserModel>('User');
const key = new Uint8Array(32).fill(2);
const npub = nip19.npubEncode(getPublicKey(key));
const otherKey = new Uint8Array(32).fill(3);
const otherNpub = nip19.npubEncode(getPublicKey(otherKey));
let user: import('../../server/models/user.server.types.mts').UserServerDocument;

describe('Nostr ownership proofs', () => {
  beforeEach(async () => {
    user = new User(utils.generateUsers(1)[0]);
    await user.save();
  });
  afterEach(async () => {
    restoreMocks();
    await utils.clearDatabase();
  });

  for (const protocol of ['http', 'https']) {
    it(`binds proofs to the configured ${protocol} endpoint`, async () => {
      const previous = config.https;
      config.https = protocol === 'https';
      try {
        const event = await createChallenge(user._id, npub);
        expect(event.tags[0]).toEqual([
          'u',
          `${protocol}://${config.domain}/api/users`,
        ]);
        expect(
          await consumeProof(user._id, npub, finalizeEvent(event, key)),
        ).toBe(true);
      } finally {
        config.https = previous;
      }
    });
  }

  it('accepts a matching proof once and excludes challenges from ordinary queries', async () => {
    const event = await createChallenge(user._id, npub);
    const stored = await User.findById(user._id);
    expect(stored!.nostrChallenge).not.to.exist;
    expect(stored!.nostrChallengeExpiresAt).not.to.exist;
    const proof = finalizeEvent(event, key);
    expect(await consumeProof(user._id, npub, proof)).toBe(true);
    expect(await consumeProof(user._id, npub, proof)).toBe(false);
  });

  it('rejects expired, superseded, wrong-member and wrong-key challenges', async () => {
    const old = finalizeEvent(await createChallenge(user._id, npub), key);
    const proof = finalizeEvent(await createChallenge(user._id, npub), key);
    expect(await consumeProof(user._id, npub, old)).toBe(false);
    expect(await consumeProof(new mongoose.Types.ObjectId(), npub, proof)).toBe(
      false,
    );
    expect(
      await consumeProof(
        user._id,
        otherNpub,
        finalizeEvent({ ...proof }, otherKey),
      ),
    ).toBe(false);
    expect(
      await consumeProof(user._id, npub, finalizeEvent({ ...proof }, otherKey)),
    ).toBe(false);
    await User.updateOne(
      { _id: user._id },
      { $set: { nostrChallengeExpiresAt: new Date(0) } },
    );
    expect(await consumeProof(user._id, npub, proof)).toBe(false);
  });

  it('atomically accepts only one concurrent submission', async () => {
    const proof = finalizeEvent(await createChallenge(user._id, npub), key);
    const results = await Promise.all([
      consumeProof(user._id, npub, proof),
      consumeProof(user._id, npub, proof),
    ]);
    expect(results.sort()).toEqual([false, true]);
  });

  for (const offset of [-300, 30]) {
    it(`accepts a signed proof at the ${offset} second timestamp boundary`, async () => {
      vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
      const event = await createChallenge(user._id, npub);
      const proof = finalizeEvent(
        { ...event, created_at: event.created_at + offset },
        key,
      );
      expect(await consumeProof(user._id, npub, proof)).toBe(true);
    });
  }

  it('rejects malformed proof objects', async () => {
    const unsigned = await createChallenge(user._id, npub);
    for (const value of [
      undefined,
      null,
      {},
      { tags: [] },
      { ...unsigned, pubkey: getPublicKey(key), id: 'missing-signature' },
      {
        kind: 27235,
        created_at: 1,
        content: '',
        pubkey: getPublicKey(key),
        tags: [],
      },
    ]) {
      expect(await consumeProof(user._id, npub, value)).toBe(false);
    }
  });

  it('rejects altered event fields and signatures without consuming a valid challenge', async () => {
    const event = await createChallenge(user._id, npub);
    const variants = [
      { kind: 1 },
      { content: 'changed' },
      { created_at: 0 },
      { created_at: Math.floor(Date.now() / 1000) + 60 },
      { created_at: 1.5 },
      { tags: [] },
      { tags: event.tags.slice(1) },
      { tags: [['u', 'wrong'], ...event.tags.slice(1)] },
      { tags: [['u', event.tags[0][1], 'extra'], ...event.tags.slice(1)] },
      { tags: [event.tags[0], event.tags[0], event.tags[2]] },
      { tags: [event.tags[0], event.tags[1], ['challenge', '']] },
      { tags: [event.tags[0], event.tags[1], ['challenge', 'invalid']] },
      { tags: [event.tags[0], event.tags[1], ['other', 'value']] },
    ];
    for (const changes of variants) {
      const signed = finalizeEvent({ ...event, ...changes }, key);
      expect(await consumeProof(user._id, npub, signed)).toBe(false);
    }
    const signed = finalizeEvent(event, key);
    expect(
      await consumeProof(user._id, npub, { ...signed, sig: '0'.repeat(128) }),
    ).toBe(false);
    expect(
      await consumeProof(user._id, npub, { ...signed, id: '0'.repeat(64) }),
    ).toBe(false);
    expect(await consumeProof(user._id, npub, signed)).toBe(true);
  });

  it('rejects malformed nonces before looking up a stored challenge', async () => {
    const event = await createChallenge(user._id, npub);
    const update = vi.spyOn(User, 'updateOne');
    const nonceValue = event.tags[2][1];
    for (const nonce of ['', 'invalid', `x${nonceValue}`, `${nonceValue}x`]) {
      const proof = finalizeEvent(
        {
          ...event,
          tags: [event.tags[0], event.tags[1], ['challenge', nonce]],
        },
        key,
      );
      expect(await consumeProof(user._id, npub, proof)).toBe(false);
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('normalises whitespace and mixed case in a public key', () => {
    const input = `  NPUB${npub.slice(4)}  `;
    expect(normaliseNpub(input)).toBe(npub);
    expect(decodeNpub(input)).toBe(getPublicKey(key));
  });

  it('rejects invalid or secret keys and missing members', async () => {
    for (const value of [undefined, 123, nip19.nsecEncode(key)]) {
      expect(() => decodeNpub(value)).toThrow(/^Invalid Nostr public key\.$/);
    }
    expect(() => decodeNpub('invalid')).toThrow();
    await expect(
      createChallenge(new mongoose.Types.ObjectId(), npub),
    ).rejects.toHaveProperty(
      'message',
      'Sign a fresh Nostr challenge with the matching key before saving.',
    );
  });

  it('reports challenge access, input and database errors', async () => {
    const response = () => {
      const res = {
        code: 200,
        status(code: number) {
          this.code = code;
          return this;
        },
        json: vi.fn(),
        sendStatus: vi.fn(),
      };
      return res;
    };
    let res = response();
    await challenge({ body: {} } as never, res as never);
    expect(matchesCalls(res.sendStatus, 'calledWith', [403])).toBe(true);
    res = response();
    await challenge(
      { user, body: { nostrNpub: 'invalid' } } as never,
      res as never,
    );
    expect(res.code).toBe(400);
    expect(res.json.mock.calls[0]).toEqual([
      { message: 'Please provide a valid npub, never an nsec.' },
    ]);
    res = response();
    await challenge({ user, body: { nostrNpub: npub } } as never, res as never);
    expect(res.code).toBe(200);
    const stub = stubMethod(User, 'updateOne').mockRejectedValue(
      new Error('unavailable'),
    );
    res = response();
    await challenge({ user, body: { nostrNpub: npub } } as never, res as never);
    expect(res.code).toBe(503);
    expect(res.json.mock.calls[0]).toEqual([
      { message: 'Nostr verification is unavailable. Please try again.' },
    ]);
    stub.mockRestore();
  });

  it('retains the profile when proof validation encounters a database failure', async () => {
    const proof = finalizeEvent(await createChallenge(user._id, npub), key);
    stubMethod(User, 'updateOne').mockRejectedValue(new Error('unavailable'));
    const res = await new Promise<{ code: number }>(resolve => {
      const response = {
        code: 200,
        status(code: number) {
          this.code = code;
          return this;
        },
        send() {
          resolve(this);
        },
      };
      profileController.update(
        { user, body: { nostrNpub: npub, nostrProof: proof } } as never,
        response as never,
      );
    });
    expect(res.code).toBe(400);
    expect((await User.findById(user._id))!.nostrNpub).not.to.exist;
  });
});
