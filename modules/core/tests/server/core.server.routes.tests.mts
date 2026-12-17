import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import request from 'supertest';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import config from './../../../../config/config.mts';
import * as utils from './../../../../testutils/server/data.server.testutil.mts';
import * as nip19 from 'nostr-tools/nip19';

import { npubEncode } from 'nostr-tools/nip19';

import type {
  TestExpressApp,
  TestAgent,
  TribeRecord,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import type { ServerUserFixture } from '../../../../testutils/common/data.common.testutil.mts';

const User = mongoose.model<UserRecord>('User');

/**
 * Globals
 */
let app: TestExpressApp;
let agent: TestAgent;

type NostrUserOverrides = Partial<ServerUserFixture> & {
  firstName?: string;
  lastName?: string;
  emailTemporary?: string;
  emailToken?: string;
  nostrNpub?: string;
  roles?: string[];
};
type ErrorFirstCallback<T> = (error: Error | null, value?: T) => void;
type TestUser = ReturnType<typeof utils.createTestUser>;

/**
 * Core routes tests
 */
describe('Core CRUD tests', function () {
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  it('registers the authenticated private map-default endpoint', async function () {
    const response = await request(app)
      .get('/api/map-default-location')
      .expect(401);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('sends the app with its head, also for unknown API paths in a browser', async function () {
    const index = await request(app).get('/').expect(200);
    const notFound = await request(app)
      .get('/api/no-such-endpoint')
      .set('Accept', 'text/html')
      .expect(404);
    for (const { text } of [index, notFound]) {
      expect(text).toMatch(/<title>[^<]+<\/title>/);
      expect(text).toMatch(/<script nonce="[^"]+">var title = /);
    }
  });

  it('serves the favicon with a one-year cache', async function () {
    const response = await request(app).get('/favicon.ico').expect(200);
    expect(response.headers['content-type']).toMatch(/^image\//);
    expect(response.headers['cache-control']).toBe('public, max-age=31536000');
    expect(response.body.length).toBeGreaterThan(0);

    await request(app)
      .get('/favicon.ico')
      .set('If-Modified-Since', response.headers['last-modified'])
      .expect(304);
    await request(app)
      .get('/favicon.ico')
      .set('If-None-Match', response.headers.etag)
      .expect(304);
  });

  describe('Content Security Policy Tests:', function () {
    it('Responses should load Umami analytics', async function () {
      const response = await agent
        .get('/')
        .expect('Content-Type', /html/)
        .expect(200);
      expect(response.text).toContain(
        'src="https://1p.trustroots.org/script.js"',
      );
      expect(response.text).toContain(
        `data-website-id="${config.umami.websiteId}"`,
      );
      expect(response.text).toContain('data-do-not-track="true"');
      expect(response.text).toContain('data-performance="true"');
    });
  });
  describe('Member-only circle routes', function () {
    it('redirects visitors away from the Naturists circle', function (done) {
      agent
        .get('/circles/naturists')
        .expect('Location', '/signin')
        .expect(302)
        .end(done);
    });
  });
  describe('Frontend app root selection', function () {
    afterEach(utils.clearDatabase);
    function createUser(
      overrides: Parameters<typeof utils.createTestUser>[0],
    ): Promise<TestUser> {
      return utils
        .createTestUser({
          email: 'frontend-root-user@example.com',
          firstName: 'Frontend',
          lastName: 'User',
          username: 'frontendrootuser',
          ...overrides,
        })
        .save();
    }
    it('renders the Start shell for admin users on admin pages', function (done) {
      const adminCredentials = {
        password: 'Password123!',
        username: 'frontendrootadmin',
      };
      createUser({
        email: 'frontend-root-admin@example.com',
        roles: ['user', 'admin'],
        ...adminCredentials,
      })
        .then(function () {
          return utils.signIn(adminCredentials, agent);
        })
        .then(function () {
          agent.get('/admin').end(function (err, res) {
            expect(err).not.to.exist;
            expect(res.text).toMatch(/<script nonce="[^"]+">\s*var title =/);
            expect(res.text).not.toContain('data-ui-view');
            utils
              .signOut(agent)
              .then(() => done())
              .catch(done);
          });
        })
        .catch(done);
    });
    it('renders the Start shell for authenticated profile pages', function (done) {
      const profileCredentials = {
        password: 'Password123!',
        username: 'frontendrootprofile',
      };
      createUser({
        email: 'frontend-root-profile@example.com',
        roles: ['user'],
        ...profileCredentials,
      })
        .then(function () {
          return utils.signIn(profileCredentials, agent);
        })
        .then(function () {
          agent.get('/profile/frontend-root-profile').end(function (err, res) {
            expect(err).not.to.exist;
            expect(res.text).toMatch(/<script nonce="[^"]+">\s*var title =/);
            expect(res.text).not.toContain('data-ui-view');
            utils
              .signOut(agent)
              .then(() => done())
              .catch(done);
          });
        })
        .catch(done);
    });
  });
  describe('Legacy redirect routes', function () {
    afterEach(utils.clearDatabase);
    it('redirects /login to /signin', function (done) {
      agent.get('/login').expect(302).expect('Location', '/signin').end(done);
    });
    it('preserves query parameters when redirecting /login', function (done) {
      agent
        .get('/login?continue=true&returnTo=%2Fmessages')
        .expect(302)
        .expect('Location', '/signin?continue=true&returnTo=%2Fmessages')
        .end(done);
    });
    it('redirects /invite to /signup', function (done) {
      agent.get('/invite').expect(301).expect('Location', '/signup').end(done);
    });
    it('loads a circle once for each legacy redirect, page and API request', async function () {
      const Tribe = mongoose.model<TribeRecord>('Tribe');
      const { slug, label } = await Tribe.create({
        slug: 'testcircle',
        label: 'Test Circle',
        description: 'A test circle',
        public: true,
      });
      const lookup = vi.spyOn(Tribe, 'findOne');
      try {
        await request(app)
          .get('/tribes/' + slug)
          .expect(301)
          .expect('Location', '/circles/' + slug);
        expect(lookup).toHaveBeenCalledTimes(1);

        lookup.mockClear();
        const page = await request(app)
          .get('/circles/' + slug)
          .expect(200);
        expect(page.text).toContain(
          `<title>${label} - Trustroots circle</title>`,
        );
        expect(lookup).toHaveBeenCalledTimes(1);

        lookup.mockClear();
        const detail = await request(app)
          .get('/api/tribes/' + slug)
          .expect(200);
        expect(detail.body.slug).toBe(slug);
        expect(lookup).toHaveBeenCalledTimes(1);
      } finally {
        lookup.mockRestore();
      }
    });
    it('redirects unknown tribe slugs to /circles', function (done) {
      agent
        .get('/tribes/missing-circle')
        .expect(301)
        .expect('Location', '/circles')
        .end(done);
    });
  });
  describe('NIP-05 nostr Tests:', function () {
    const validNpub =
      'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqzqujme';
    const validNpubHex =
      '0000000000000000000000000000000000000000000000000000000000000000';
    const nsec =
      'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqwkhnav';
    afterEach(utils.clearDatabase);
    function createNostrUser(
      overrides: NostrUserOverrides,
      done: ErrorFirstCallback<TestUser>,
    ): void {
      const username = overrides.username || 'nostruser';
      const user = utils.createTestUser({
        firstName: 'Nostr',
        lastName: 'User',
        email: `${username}@example.com`,
        username,
        password: 'M3@n.jsI$Aw3$0m3',
        nostrNpub: validNpub,
        ...overrides,
      });

      void user
        .save()
        .then(saved => done(null, saved))
        .catch(error => {
          done(error instanceof Error ? error : new Error(String(error)));
        });
    }
    function expectEmptyNames(username: string, done: TestDone): void {
      agent
        .get('/.well-known/nostr.json?name=' + username)
        .expect(200)
        .end(function (err, res) {
          if (err) {
            return done(err);
          }
          expect(res.body).toEqual({
            names: {},
          });
          return done();
        });
    }
    it('should return 500 when the user lookup fails', function (done) {
      stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));
      agent
        .get('/.well-known/nostr.json?name=nostruser')
        .expect(500)
        .end(function (err, res) {
          vi.restoreAllMocks();
          if (err) {
            return done(err);
          }
          expect(res.body.error).toBe('Internal server error');
          done();
        });
    });
    it('should reject nostr requests with a query object as username', function (done) {
      agent
        .get('/.well-known/nostr.json?name[$ne]=x')
        .expect(400)
        .end(function (err, res) {
          if (err) {
            return done(err);
          }
          expect(res.body.error).toBe('Valid username required.');
          return done();
        });
    });
    it('should reject nostr requests with duplicate username values', function (done) {
      agent
        .get('/.well-known/nostr.json?name=userone&name=usertwo')
        .expect(400)
        .end(function (err, res) {
          if (err) {
            return done(err);
          }
          expect(res.body.error).toBe('Valid username required.');
          return done();
        });
    });
    it('should reject nostr requests with an empty username', function (done) {
      agent
        .get('/.well-known/nostr.json?name=')
        .expect(400)
        .end(function (err, res) {
          if (err) {
            return done(err);
          }
          expect(res.body.error).toBe('Valid username required.');
          return done();
        });
    });
    it('should reject nostr requests with an invalid username', function (done) {
      agent
        .get('/.well-known/nostr.json?name=' + 'a'.repeat(35))
        .expect(400)
        .end(function (err, res) {
          if (err) {
            return done(err);
          }
          expect(res.body.error).toBe('Valid username required.');
          return done();
        });
    });
    it('should use the normalized username as the nostr response key', function (done) {
      createNostrUser({}, function (saveErr) {
        if (saveErr) {
          return done(saveErr);
        }
        agent
          .get('/.well-known/nostr.json?name=NostrUser')
          .expect(200)
          .end(function (err, res) {
            if (err) {
              return done(err);
            }
            expect(res.body.names).toHaveProperty('nostruser', validNpubHex);
            expect(res.body.names).not.toHaveProperty('NostrUser');
            expect(res.headers['access-control-allow-origin']).toBe('*');
            return done();
          });
      });
    });
    it('should return empty names for a missing user', function (done) {
      expectEmptyNames('missinguser', done);
    });
    it('should return empty names for a private or unconfirmed user', function (done) {
      createNostrUser(
        {
          public: false,
          emailTemporary: 'nostruser@example.com',
          emailToken: 'initial email token',
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return empty names for suspended users', function (done) {
      createNostrUser(
        {
          roles: ['user', 'suspended'],
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return empty names for shadowbanned users', function (done) {
      createNostrUser(
        {
          roles: ['user', 'shadowban'],
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should verify public users with pending email changes', function (done) {
      createNostrUser(
        {
          emailTemporary: 'changed-nostruser@example.com',
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          agent
            .get('/.well-known/nostr.json?name=nostruser')
            .expect(200)
            .end(function (err, res) {
              if (err) {
                return done(err);
              }
              expect(res.body.names).toHaveProperty('nostruser', validNpubHex);
              return done();
            });
        },
      );
    });
    it('should return empty names for public users without a current email', function (done) {
      createNostrUser({}, function (saveErr, user) {
        if (saveErr) {
          return done(saveErr);
        }
        void User.updateOne({ _id: user!._id }, { $set: { email: '' } })
          .exec()
          .then(() => expectEmptyNames('nostruser', done))
          .catch(done);
      });
    });
    it('should return empty names for users without a nostr npub', function (done) {
      createNostrUser(
        {
          nostrNpub: '',
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return empty names for malformed stored nostr npubs', function (done) {
      createNostrUser(
        {
          nostrNpub: 'npub1invalid',
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return empty names for stored nostr values that are not npubs', function (done) {
      createNostrUser(
        {
          nostrNpub: nsec,
        },
        function (saveErr) {
          if (saveErr) {
            return done(saveErr);
          }
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return empty names for stored note ids, which also decode to hex', function (done) {
      createNostrUser(
        { nostrNpub: nip19.noteEncode('ab'.repeat(32)) },
        function (saveErr) {
          if (saveErr) return done(saveErr);
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return empty names for stored npubs of the wrong length', function (done) {
      createNostrUser(
        {
          nostrNpub: nip19.encodeBytes('npub', new Uint8Array(33).fill(0xab)),
        },
        function (saveErr) {
          if (saveErr) return done(saveErr);
          expectEmptyNames('nostruser', done);
        },
      );
    });
    it('should return the stored npub as lowercase hex', async function () {
      await utils
        .createTestUser({
          firstName: 'Nostr',
          lastName: 'User',
          email: 'nostruser@example.com',
          username: 'nostruser',
          password: 'M3@n.jsI$Aw3$0m3',
          nostrNpub: nip19.npubEncode('ab'.repeat(32)),
        })
        .save();
      const res = await agent
        .get('/.well-known/nostr.json?name=nostruser')
        .expect(200);
      expect(res.body).toEqual({ names: { nostruser: 'ab'.repeat(32) } });
    });
  });
  describe('Nostr author visibility API', function () {
    const validNpub =
      'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqzqujme';
    const validNpubHex =
      '0000000000000000000000000000000000000000000000000000000000000000';
    afterEach(utils.clearDatabase);
    function createNostrUser(
      overrides: NostrUserOverrides,
      done: ErrorFirstCallback<TestUser>,
    ): void {
      const user = utils.createTestUser({
        firstName: 'Nostr',
        lastName: 'User',
        email: 'nostruser@example.com',
        username: 'nostruser',
        password: 'M3@n.jsI$Aw3$0m3',
        nostrNpub: validNpub,
        ...overrides,
      });

      void user
        .save()
        .then(saved => done(null, saved))
        .catch(error => {
          done(error instanceof Error ? error : new Error(String(error)));
        });
    }
    it('returns only eligible public author keys from a batch', function (done) {
      createNostrUser({}, function (saveErr) {
        if (saveErr) return done(saveErr);
        agent
          .get(
            '/api/nostr/author-visibility?pubkey=' +
              validNpubHex +
              '&pubkey=' +
              '11'.repeat(32) +
              '&profiles=1',
          )
          .expect(200)
          .end(function (err, res) {
            if (err) return done(err);
            expect(res.body).toEqual({
              linkedPubkeys: [validNpubHex],
              pubkeys: [validNpubHex],
            });
            return done();
          });
      });
    });
    it('marks profile opt-in responses private even for visitors', async function () {
      const publicResponse = await agent
        .get('/api/nostr/author-visibility?pubkey=' + validNpubHex)
        .expect(200);
      expect(publicResponse.headers['cache-control']).toBeUndefined();
      const response = await agent
        .get(
          '/api/nostr/author-visibility?pubkey=' + validNpubHex + '&profiles=1',
        )
        .expect('Cache-Control', 'private, no-store')
        .expect(200);
      expect(response.body).toEqual({ linkedPubkeys: [], pubkeys: [] });
    });
    it('returns profile usernames only for eligible authors when a member opts in', async function () {
      const credentials = {
        username: 'fictionalradioauthor',
        password: 'Password123!',
      };
      const privateAuthorPubkey = '11'.repeat(32);
      await utils
        .createTestUser({
          ...credentials,
          email: 'fictionalradioauthor@example.com',
          nostrNpub: validNpub,
          public: true,
        })
        .save();
      await utils
        .createTestUser({
          username: 'fictionalprivateauthor',
          email: 'fictionalprivateauthor@example.com',
          nostrNpub: npubEncode(privateAuthorPubkey),
          public: false,
        })
        .save();
      const member = request.agent(app);
      await utils.signIn(credentials, member);
      const lookup = `/api/nostr/author-visibility?pubkey=${validNpubHex}&pubkey=${privateAuthorPubkey}`;
      const visibility = {
        linkedPubkeys: [validNpubHex, privateAuthorPubkey],
        pubkeys: [validNpubHex],
      };
      await member.get(lookup).expect(200, visibility);
      await member
        .get(`${lookup}&profiles=1`)
        .expect('Cache-Control', 'private, no-store')
        .expect(200, {
          ...visibility,
          usernames: { [validNpubHex]: credentials.username },
        });
    });
    it('excludes shadowbanned author keys', function (done) {
      createNostrUser(
        {
          roles: ['user', 'shadowban'],
        },
        function (saveErr) {
          if (saveErr) return done(saveErr);
          agent
            .get('/api/nostr/author-visibility?pubkey=' + validNpubHex)
            .expect(200)
            .end(function (err, res) {
              if (err) return done(err);
              expect(res.body).toEqual({
                linkedPubkeys: [validNpubHex],
                pubkeys: [],
              });
              return done();
            });
        },
      );
    });
    it('identifies private author keys without making them visible', function (done) {
      createNostrUser(
        {
          public: false,
        },
        function (saveErr) {
          if (saveErr) return done(saveErr);
          agent
            .get('/api/nostr/author-visibility?pubkey=' + validNpubHex)
            .expect(200)
            .end(function (err, res) {
              if (err) return done(err);
              expect(res.body).toEqual({
                linkedPubkeys: [validNpubHex],
                pubkeys: [],
              });
              return done();
            });
        },
      );
    });
    it('excludes suspended author keys', function (done) {
      createNostrUser({ roles: ['user', 'suspended'] }, function (saveErr) {
        if (saveErr) return done(saveErr);
        agent
          .get('/api/nostr/author-visibility?pubkey=' + validNpubHex)
          .expect(200)
          .end(function (err, res) {
            if (err) return done(err);
            expect(res.body).toEqual({
              linkedPubkeys: [validNpubHex],
              pubkeys: [],
            });
            return done();
          });
      });
    });
    it('matches author keys case-insensitively and answers in lowercase', async function () {
      await utils
        .createTestUser({
          firstName: 'Nostr',
          lastName: 'User',
          email: 'nostruser@example.com',
          username: 'nostruser',
          password: 'M3@n.jsI$Aw3$0m3',
          nostrNpub: nip19.npubEncode('ab'.repeat(32)),
        })
        .save();
      const res = await agent
        .get('/api/nostr/author-visibility?pubkey=' + 'AB'.repeat(32))
        .expect(200);
      expect(res.body).toEqual({
        linkedPubkeys: ['ab'.repeat(32)],
        pubkeys: ['ab'.repeat(32)],
      });
    });
    it('rejects a batch when any author key is malformed', async function () {
      const valid = '11'.repeat(32);
      for (const query of [
        `pubkey=${valid}&pubkey=invalid`,
        `pubkey=x${valid}`,
        `pubkey=${valid}x`,
        `pubkey[0][0]=${valid}`,
        '',
      ]) {
        const res = await agent
          .get('/api/nostr/author-visibility?' + query)
          .expect(400);
        expect(res.body.error).toBe('One to 100 valid public keys required.');
      }
    });
    it('rejects invalid author key batches', function (done) {
      agent
        .get('/api/nostr/author-visibility?pubkey=invalid')
        .expect(400)
        .end(function (err, res) {
          if (err) return done(err);
          expect(res.body.error).toBe('One to 100 valid public keys required.');
          return done();
        });
    });
    it('returns an error when the author lookup fails', function (done) {
      stubMethod(User, 'find').mockRejectedValue(new Error('db unavailable'));
      agent
        .get('/api/nostr/author-visibility?pubkey=' + validNpubHex)
        .expect(500)
        .end(function (err, res) {
          vi.restoreAllMocks();
          if (err) return done(err);
          expect(res.body.error).toBe('Internal server error');
          return done();
        });
    });
  });
});
