import { expect } from 'vitest';
import mongoose, { type Types } from 'mongoose';
import adminNewsletter from '../../server/controllers/admin.newsletter.server.controller.mts';
import errorService from '../../../core/server/services/error.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
/**
 * Unit tests for the admin newsletter controller.
 *
 * These handlers are exercised directly against the test database.
 */
import type { OfferRecord } from '../../../../testutils/server/model-contracts.mts';

import type {
  GenerateUserOptions,
  ServerUserFixture,
} from '../../../../testutils/common/data.common.testutil.mts';

interface NewsletterPayload {
  message?: string;
  count?: number;
  outputFormat?: 'csv' | 'jsonl';
  totalEmailCount?: number;
  subscribedCount?: number;
  unsubscribedCount?: number;
  subscribedContent?: string;
  unsubscribedContent?: string;
}
type NewsletterBody = string | NewsletterPayload;
type NewsletterUserFixture = ServerUserFixture & {
  member?: Array<{ tribe: Types.ObjectId; since: Date }>;
  locationLiving?: string;
  locationFrom?: string;
  removeProfileToken?: string;
  removeProfileExpires?: Date;
};
interface MockResponse {
  statusCode: number;
  body: NewsletterBody;
  headers: Record<string, string>;
  status(code: number): this;
  set(name: string, value: string): this;
  send(body: NewsletterBody): this;
}

function generateNewsletterUsers(
  count: number,
  options?: GenerateUserOptions,
): NewsletterUserFixture[] {
  return utils.generateUsers(count, options, 'server');
}

const Offer = mongoose.model<OfferRecord>('Offer');

/**
 * Minimal Express-like response mock that records what the controller sends
 * back without needing the full HTTP stack.
 */
function mockResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: '',
    headers: {},
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    set(name: string, value: string) {
      this.headers[name] = value;
      return this;
    },
    send(body: NewsletterBody) {
      this.body = body;
      return this;
    },
  };
  return res;
}
function responseText(res: MockResponse): string {
  if (typeof res.body !== 'string') throw new Error('Expected a text response');
  return res.body;
}
function responseData(res: MockResponse): NewsletterPayload {
  if (typeof res.body !== 'object' || res.body === null)
    throw new Error('Expected a data response');
  return res.body;
}

describe('Admin newsletter controller unit tests', () => {
  afterEach(utils.clearDatabase);

  describe('list', () => {
    it('returns CSV with only email-eligible newsletter subscribers', async () => {
      const _users = generateNewsletterUsers(5, {
        public: true,
        newsletter: true,
      });
      // Public, but not subscribed to the newsletter
      _users[1].newsletter = false;
      // Subscribed, but not a public (confirmed) profile
      _users[2].public = false;
      // Subscribed, but suspended
      _users[3].roles = ['user', 'suspended'];
      // Subscribed, but pending profile deletion
      _users[4].removeProfileToken = 'remove-token';
      _users[4].removeProfileExpires = new Date(Date.now() + 3600 * 1000);

      _users[0].email = 'subscriber@example.com';
      _users[0].firstName = 'Alice';
      _users[0].lastName = 'Anderson';

      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.list({}, res);

      expect(res.headers['Content-Type']).toBe('text/csv');

      const lines = responseText(res).split('\n');
      expect(lines[0]).toBe('Email Address,First Name,Last Name');
      // Only the single eligible user should be present
      expect(lines.length).toBe(2);
      expect(lines[1]).toBe('subscriber@example.com,Alice,Anderson');
    });

    it('strips characters that would break CSV files', async () => {
      const _users = generateNewsletterUsers(1, {
        public: true,
        newsletter: true,
      });
      _users[0].email = 'comma@example.com';
      _users[0].firstName = "Bob's";
      _users[0].lastName = 'Smith, "Jr"';

      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.list({}, res);

      const lines = responseText(res).split('\n');
      expect(lines[1]).toBe('comma@example.com,Bobs,Smith Jr');
    });

    it('returns only the header when there are no subscribers', async () => {
      const res = mockResponse();
      await adminNewsletter.list({}, res);

      expect(res.headers['Content-Type']).toBe('text/csv');
      expect(responseText(res)).toBe('Email Address,First Name,Last Name');
    });
  });

  describe('listCircleMembers', () => {
    const circleId = '5fbab4f7fed63c7ed73276d3';

    it('responds with 400 when circleId is missing', async () => {
      const res = mockResponse();
      await adminNewsletter.listCircleMembers({ query: {} }, res);

      expect(res.statusCode).toBe(400);
      expect(responseData(res).message!).toBe(
        errorService.getErrorMessageByKey('invalid-id'),
      );
    });

    it('responds with 400 when circleId is invalid', async () => {
      const res = mockResponse();
      await adminNewsletter.listCircleMembers(
        { query: { circleId: 'not-an-object-id' } },
        res,
      );

      expect(res.statusCode).toBe(400);
      expect(responseData(res).message!).toBe(
        errorService.getErrorMessageByKey('invalid-id'),
      );
    });

    it('returns only email-eligible newsletter subscribers of a circle by default', async () => {
      const member = [
        {
          tribe: new mongoose.Types.ObjectId(circleId),
          since: new Date(),
        },
      ];

      const _users = generateNewsletterUsers(4, { public: true });
      // Circle member, subscribed
      _users[0].newsletter = true;
      _users[0].member = member;
      _users[0].email = 'circle-subscriber@example.com';
      _users[0].firstName = 'Carol';
      _users[0].lastName = 'Clark';
      // Circle member, NOT subscribed
      _users[1].newsletter = false;
      _users[1].member = member;
      // Circle member, subscribed, but suspended
      _users[2].newsletter = true;
      _users[2].member = member;
      _users[2].roles = ['user', 'suspended'];
      // Circle member, subscribed, but pending profile deletion
      _users[3].newsletter = true;
      _users[3].member = member;
      _users[3].removeProfileToken = 'remove-token';
      _users[3].removeProfileExpires = new Date(Date.now() + 3600 * 1000);

      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.listCircleMembers({ query: { circleId } }, res);

      expect(res.headers['Content-Type']).toBe('text/csv');

      const lines = responseText(res).split('\n');
      expect(lines.length).toBe(2);
      expect(lines[0]).toBe('Email Address,First Name,Last Name');
      expect(lines[1]).toBe('circle-subscriber@example.com,Carol,Clark');
    });

    it('returns all circle members when onlyNewsletterCircleMembers is set', async () => {
      const member = [
        {
          tribe: new mongoose.Types.ObjectId(circleId),
          since: new Date(),
        },
      ];

      const _users = generateNewsletterUsers(2, { public: true });
      _users[0].newsletter = true;
      _users[0].member = member;
      _users[1].newsletter = false;
      _users[1].member = member;

      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.listCircleMembers(
        { query: { circleId, onlyNewsletterCircleMembers: true } },
        res,
      );

      const lines = responseText(res).split('\n');
      // Header + both circle members regardless of newsletter subscription
      expect(lines.length).toBe(3);
    });
  });

  describe('audience', () => {
    const berlin = {
      latitude: 52.52,
      longitude: 13.405,
      radiusKm: 50,
    };

    it('matches living and origin text and escapes regular expressions', async () => {
      const _users = generateNewsletterUsers(4, {
        public: true,
        newsletter: true,
      });
      _users[0].email = 'living@example.com';
      _users[0].locationLiving = 'Berlin (Germany)';
      _users[1].email = 'origin@example.com';
      _users[1].locationFrom = 'Berlin (Germany)';
      _users[2].email = 'other@example.com';
      _users[2].locationLiving = 'Berlin Germany';
      _users[3].email = 'restricted@example.com';
      _users[3].locationLiving = 'Berlin (Germany)';
      _users[3].roles = ['user', 'shadowban'];
      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.audience(
        {
          body: {
            format: 'csv',
            locationText: 'Berlin (Germany)',
            sources: ['living', 'from'],
          },
        },
        res,
      );

      expect(res.headers['Content-Type']).toBe('text/csv');
      expect(responseText(res)).toMatch(/living@example.com/);
      expect(responseText(res)).toMatch(/origin@example.com/);
      expect(responseText(res)).not.toMatch(/other@example.com/);
      expect(responseText(res)).not.toMatch(/restricted@example.com/);
    });

    it('combines any selected circle with a location match', async () => {
      const matchingCircle = new mongoose.Types.ObjectId();
      const otherCircle = new mongoose.Types.ObjectId();
      const _users = generateNewsletterUsers(3, {
        public: true,
        newsletter: true,
      });
      _users[0].locationLiving = 'Berlin, Germany';
      _users[0].member = [{ tribe: matchingCircle, since: new Date() }];
      _users[1].locationLiving = 'Berlin, Germany';
      _users[1].member = [{ tribe: otherCircle, since: new Date() }];
      _users[2].locationLiving = 'Lisbon, Portugal';
      _users[2].member = [{ tribe: matchingCircle, since: new Date() }];
      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.audience(
        {
          body: {
            circleIds: [matchingCircle.toString()],
            locationText: 'Berlin',
            sources: ['living'],
          },
        },
        res,
      );

      expect(responseData(res)).toEqual({ count: 1 });
    });

    it('builds an audience from circles without location criteria', async () => {
      const matchingCircle = new mongoose.Types.ObjectId();
      const _users = generateNewsletterUsers(2, {
        public: true,
        newsletter: true,
      });
      _users[0].member = [{ tribe: matchingCircle, since: new Date() }];
      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.audience(
        {
          body: {
            circleIds: [matchingCircle.toString()],
          },
        },
        res,
      );

      expect(responseData(res)).toEqual({ count: 1 });
    });

    it('matches current hosting offers inside the requested radius', async () => {
      const _users = await utils.saveUsers(
        generateNewsletterUsers(4, {
          public: true,
          newsletter: true,
        }),
      );
      await Offer.create([
        {
          location: [52.51, 13.4],
          status: 'yes',
          type: 'host',
          user: _users[0]._id,
        },
        {
          location: [52.52, 13.41],
          status: 'maybe',
          type: 'host',
          user: _users[1]._id,
        },
        {
          location: [52.52, 13.41],
          status: 'no',
          type: 'host',
          user: _users[2]._id,
        },
        {
          location: [52.52, 13.41],
          type: 'host',
          user: _users[3]._id,
          validUntil: new Date(Date.now() - 60 * 1000),
        },
      ]);

      const res = mockResponse();
      await adminNewsletter.audience(
        {
          body: {
            ...berlin,
            sources: ['hosting'],
          },
        },
        res,
      );

      expect(responseData(res)).toEqual({ count: 2 });
    });

    [
      {
        body: {},
        message: 'Choose at least one location source or circle.',
      },
      {
        body: { format: 'xml', sources: ['living'] },
        message: 'Choose preview or CSV audience output.',
      },
      {
        body: { sources: ['somewhere'] },
        message: 'Choose valid newsletter location sources.',
      },
      {
        body: { sources: ['living'] },
        message: 'Enter a location for living or origin matching.',
      },
      {
        body: {
          latitude: 91,
          longitude: 13.405,
          radiusKm: 50,
          sources: ['hosting'],
        },
        message: 'Enter valid latitude and longitude for hosting matching.',
      },
      {
        body: {
          ...berlin,
          radiusKm: 501,
          sources: ['hosting'],
        },
        message: 'Enter a hosting radius between 0 and 500 kilometres.',
      },
      {
        body: { circleIds: ['invalid'] },
        message: 'Choose valid newsletter circles.',
      },
    ].forEach(({ body, message }) => {
      it(`rejects invalid criteria: ${message}`, async () => {
        const res = mockResponse();
        await adminNewsletter.audience({ body }, res);

        expect(res.statusCode).toBe(400);
        expect(responseData(res).message!).toBe(message);
      });
    });

    it('rejects a request without a body', async () => {
      const res = mockResponse();
      await adminNewsletter.audience({}, res);

      expect(res.statusCode).toBe(400);
      expect(responseData(res).message!).toBe(
        'Choose at least one location source or circle.',
      );
    });

    it('accepts ObjectId-like circle identifiers supported by Mongoose', async () => {
      const circleId = new mongoose.Types.ObjectId();
      const res = mockResponse();
      await adminNewsletter.audience(
        {
          body: {
            circleIds: [
              {
                id: circleId.id,
                toHexString: () => circleId.toHexString(),
              },
            ],
          },
        },
        res,
      );
      expect(responseData(res).count!).toBe(0);
    });
  });

  describe('splitSubscribers', () => {
    it('responds with 422 when no CSV upload is present', async () => {
      const res = mockResponse();

      await adminNewsletter.splitSubscribers({}, res);

      expect(res.statusCode).toBe(422);
      expect(responseData(res).message!).toBe(
        errorService.getErrorMessageByKey('unprocessable-entity'),
      );
    });

    it('responds with 400 when uploaded CSV contains no valid emails', async () => {
      const res = mockResponse();

      await adminNewsletter.splitSubscribers(
        {
          file: {
            buffer: Buffer.from(
              'Email Address\nnot-an-email\nstill-not-an-email',
            ),
          },
        } as never,
        res,
      );

      expect(res.statusCode).toBe(400);
      expect(responseData(res).message!).toBe(
        'Could not find any email addresses in the uploaded file.',
      );
    });

    it('extracts unique emails from JSONL strings and supported object fields', async () => {
      const _users = generateNewsletterUsers(1, {
        public: true,
        newsletter: true,
      });
      _users[0].email = 'eligible@example.com';
      _users[0].firstName = 'Eligible';
      _users[0].lastName = 'Member';
      _users[0].username = 'eligiblemember';
      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.splitSubscribers(
        {
          file: {
            buffer: Buffer.from(
              [
                '\uFEFF{"email":"eligible@example.com"}',
                '{"emailAddress":"missing-one@example.com"}',
                '{"address":"missing-two@example.com"}',
                '"missing-three@example.com"',
                'null',
                '{"email":"ELIGIBLE@example.com"}',
                '{"name":"No email"}',
                '',
              ].join('\n'),
            ),
            mimetype: 'application/x-ndjson',
            originalname: 'recipients.jsonl',
          },
        } as never,
        res,
      );

      expect(res.statusCode).toBe(200);
      expect(responseData(res).outputFormat!).toBe('jsonl');
      expect(responseData(res).totalEmailCount!).toBe(4);
      expect(responseData(res).subscribedCount!).toBe(1);
      expect(responseData(res).unsubscribedCount!).toBe(3);
      expect(JSON.parse(responseData(res).subscribedContent!)).toMatchObject({
        displayName: 'Eligible Member',
        email: 'eligible@example.com',
        username: 'eligiblemember',
      });
      expect(responseData(res).unsubscribedContent!).toMatch(
        /missing-one@example.com/,
      );
      expect(responseData(res).unsubscribedContent!).toMatch(
        /missing-two@example.com/,
      );
      expect(responseData(res).unsubscribedContent!).toMatch(
        /missing-three@example.com/,
      );
      expect(responseData(res).unsubscribedContent!).toMatch(
        /"reason":"Email not found"/,
      );
    });

    it('rejects malformed NDJSON without returning partial results', async () => {
      const res = mockResponse();

      await adminNewsletter.splitSubscribers(
        {
          file: {
            buffer: Buffer.from(
              '{"email":"valid@example.com"}\n{"email":"broken@example.com"',
            ),
            mimetype: 'application/ndjson',
            originalname: 'recipients.ndjson',
          },
        } as never,
        res,
      );

      expect(res.statusCode).toBe(400);
      expect(responseData(res).message!).toBe(
        'Could not parse JSON on line 2.',
      );
    });

    it('splits uploaded recipients into subscribed and unsubscribed CSV files', async () => {
      const _users = generateNewsletterUsers(5, {
        public: true,
        newsletter: false,
      });
      _users[0].email = 'subscribed@example.com';
      _users[0].firstName = 'Subscribed';
      _users[0].lastName = 'Member';
      _users[0].newsletter = true;

      _users[1].email = 'unsubscribed@example.com';
      _users[1].firstName = 'Unsubscribed';
      _users[1].lastName = 'Member';
      _users[1].newsletter = false;

      // Non-public users are treated as unsubscribed in this tool.
      _users[2].email = 'private@example.com';
      _users[2].firstName = 'Private';
      _users[2].lastName = 'Member';
      _users[2].newsletter = true;
      _users[2].public = false;
      // Suspended users are treated as unsubscribed.
      _users[3].email = 'suspended@example.com';
      _users[3].firstName = 'Suspended';
      _users[3].lastName = 'Member';
      _users[3].newsletter = true;
      _users[3].roles = ['user', 'suspended'];
      // Deletion-pending users are treated as unsubscribed.
      _users[4].email = 'pending-delete@example.com';
      _users[4].firstName = 'Pending';
      _users[4].lastName = 'Deletion';
      _users[4].newsletter = true;
      _users[4].removeProfileToken = 'remove-token';
      _users[4].removeProfileExpires = new Date(Date.now() + 3600 * 1000);

      await utils.saveUsers(_users);

      const res = mockResponse();
      await adminNewsletter.splitSubscribers(
        {
          file: {
            buffer: Buffer.from(
              [
                'Email Address',
                'subscribed@example.com',
                'unsubscribed@example.com',
                'private@example.com',
                'suspended@example.com',
                'pending-delete@example.com',
                'missing@example.com',
                'SUBSCRIBED@example.com',
              ].join('\n'),
            ),
          },
        } as never,
        res,
      );

      expect(res.statusCode).toBe(200);
      expect(responseData(res).totalEmailCount!).toBe(6);
      expect(responseData(res).outputFormat!).toBe('csv');
      expect(responseData(res).subscribedCount!).toBe(1);
      expect(responseData(res).unsubscribedCount!).toBe(5);
      expect(responseData(res).subscribedContent!).toBe(
        'Email Address,First Name,Last Name\nsubscribed@example.com,Subscribed,Member',
      );
      expect(responseData(res).unsubscribedContent!).toBe(
        [
          'Email Address,First Name,Last Name,Reason',
          'unsubscribed@example.com,Unsubscribed,Member,Newsletter disabled',
          'private@example.com,Private,Member,Profile not public',
          'suspended@example.com,Suspended,Member,Account suspended',
          'pending-delete@example.com,Pending,Deletion,Profile deletion pending',
          'missing@example.com,,,Email not found',
        ].join('\n'),
      );
    });
  });
});
