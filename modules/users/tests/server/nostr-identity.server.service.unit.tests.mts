import assert from 'node:assert/strict';
import { noteEncode, npubEncode } from 'nostr-tools/nip19';
import mockModule from '../../../../testutils/server/mock-module.mts';
import { getPublicNip05Address } from '../../server/services/nostr-identity.server.service.mts';

describe('Users Nostr identity lookups', () => {
  it('only provides addresses that a client can resolve using NIP-05', () => {
    const key = 'ab'.repeat(32);
    const npub = npubEncode(key);
    const member = {
      username: 'fictionalone',
      public: true,
      email: 'fictional@example.org',
      roles: ['user'],
    };

    assert.equal(
      getPublicNip05Address(member, npub),
      'fictionalone@trustroots.org',
    );
    for (const ineligible of [
      { public: false },
      { email: '' },
      { roles: ['suspended'] },
      { roles: ['shadowban'] },
      { username: 'bad name' },
    ]) {
      assert.equal(
        getPublicNip05Address({ ...member, ...ineligible }, npub),
        undefined,
      );
    }
    for (const invalidKey of [
      undefined,
      '',
      'invalid',
      noteEncode(key),
      npubEncode('ab'.repeat(31)),
      npubEncode('ab'.repeat(33)),
    ]) {
      assert.equal(getPublicNip05Address(member, invalidKey), undefined);
    }
  });

  it('looks up unique npubs and projects eligible members', async () => {
    const members = [
      { nostrNpub: 'npub-fictional-one', username: 'fictionalone' },
      { nostrNpub: 'npub-fictional-two', username: 'fictionaltwo' },
    ];
    const npubs = members.map(member => member.nostrNpub);
    const mongoose = {
      model(name: string) {
        assert.equal(name, 'User');
        return {
          find(query: unknown) {
            assert.deepEqual(query, {
              public: true,
              email: { $exists: true, $nin: ['', null] },
              roles: { $nin: ['suspended', 'shadowban'] },
              nostrNpub: { $in: npubs },
            });
            return {
              select(projection: string) {
                assert.equal(projection, 'nostrNpub username');
                return { lean: async () => members };
              },
            };
          },
        };
      },
    };
    const { findPublicNip05Usernames } = await mockModule<
      typeof import('../../server/services/nostr-identity.server.service.mts')
    >(
      new URL(
        '../../server/services/nostr-identity.server.service.mts',
        import.meta.url,
      ),
      { mongoose },
    );

    assert.deepEqual(
      await findPublicNip05Usernames([...npubs, npubs[0]]),
      new Map(members.map(member => [member.nostrNpub, member.username])),
    );
  });

  it('looks up linked npubs and public usernames with the original filters', async () => {
    const npubs = ['npub-fictional-one'];
    const users = [{ username: 'fictionalone', nostrNpub: npubs[0] }];
    const calls: unknown[] = [];
    const mongoose = {
      model(name: string) {
        assert.equal(name, 'User');
        return {
          find(query: unknown) {
            calls.push(['find', query]);
            return Promise.resolve(users);
          },
          findOne(query: unknown) {
            calls.push(['findOne', query]);
            return Promise.resolve(users[0]);
          },
        };
      },
    };
    const service = await mockModule<
      typeof import('../../server/services/nostr-identity.server.service.mts')
    >(
      new URL(
        '../../server/services/nostr-identity.server.service.mts',
        import.meta.url,
      ),
      { mongoose },
    );

    assert.deepEqual(await service.findNostrUsersByNpubs(npubs), users);
    assert.deepEqual(
      await service.findPublicNip05User('fictionalone'),
      users[0],
    );
    assert.deepEqual(calls, [
      ['find', { nostrNpub: { $in: npubs } }],
      [
        'findOne',
        {
          public: true,
          email: { $exists: true, $nin: ['', null] },
          roles: { $nin: ['suspended', 'shadowban'] },
          username: 'fictionalone',
        },
      ],
    ]);
  });
});
