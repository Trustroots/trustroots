import { services as memberServices } from '../../../../../layers/server/member-services.mts';
import sinon from 'sinon';
import assert from 'node:assert/strict';
import 'should';
import winston from 'winston';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import { expect, vi } from 'vitest';
import { loadModuleModels } from '../../../../../layers/server/module-registration.mts';
import mongoose from 'mongoose';
import mockModule from './../../../../../testutils/server/mock-module.mts';
import contactsService from './../../../../contacts/server/controllers/contacts.server.controller.mts';
import profilesService from './../../../server/controllers/users.profile.server.controller.mts';
import controller from './../../../server/controllers/users.export.server.controller.mts';
import * as verification from '../../../server/services/data-export-verification.server.service.mts';

await loadModuleModels();

type ExportRecord = Record<string, unknown>;
interface ExportProfile {
  username?: string;
  displayName?: string;
  member?: Array<{
    since?: string;
    tribe?: string | { _id?: unknown; slug?: string; label?: string };
  }>;
  [key: string]: unknown;
}
interface ExportCircle {
  _id: unknown;
  slug?: string;
  label?: string;
  since?: string;
}
interface ExportRequest {
  user: { _id: string; username: string };
  profile?: ExportProfile;
  contacts?: ExportRecord[];
}
interface ExportBody {
  format: string;
  version: number;
  exportedAt: string;
  profile: ExportProfile | Record<string, never>;
  circles: ExportCircle[];
  contacts: ExportRecord[];
  hostingOffers: ExportRecord[];
  messages: ExportRecord[];
  experiences: ExportRecord[];
  signature: {
    root: string;
    signed: string[];
    sections: Record<string, string>;
    event: { pubkey: string; tags: string[][] };
  } | null;
}
interface MockResponse {
  body: ExportBody | null;
  contentType: string | null;
  filename: string | null;
  type(value: string): this;
  attachment(value: string): this;
  send(value: ExportBody): this;
}
interface MiddlewareResponse {
  status(code: number): { send(body: unknown): unknown };
}
type Middleware = (
  request: ExportRequest,
  response: MiddlewareResponse,
  next: (error?: unknown) => void,
  value?: string,
) => void;

function loadController({
  profile,
  contacts,
  messages = [],
  experiences = [],
  offers = [],
  offersError,
}: {
  profile: Middleware;
  contacts: Middleware;
  messages?: ExportRecord[];
  experiences?: ExportRecord[];
  offers?: ExportRecord[];
  offersError?: Error;
}): typeof controller {
  sinon
    .stub(profilesService, 'userByUsername')
    .callsFake((_readReplyStats, req, res, next, username) =>
      profile(req as unknown as ExportRequest, res, next, username),
    );
  sinon.stub(contactsService, 'contactListByUser').callsFake(contacts as never);
  sinon.stub(controller, 'writtenMessages').resolves(messages);
  sinon.stub(controller, 'writtenExperiences').resolves(experiences);
  const offersStub = sinon
    .stub(memberServices, 'readOwnedOffers')
    .resolves(offers);
  if (offersError) offersStub.rejects(offersError);
  return controller;
}

interface TestQuery {
  query: ReturnType<import('mongoose').Model<ExportRecord>['find']>;
  sort: import('sinon').SinonStub;
  populate: import('sinon').SinonStub;
}
function resolvableQuery(
  model: import('mongoose').Model<ExportRecord>,
  result: ExportRecord[],
): TestQuery {
  const query = model.find({});
  const sort = sinon.stub(query, 'sort').returns(query);
  const populate = sinon.stub(query, 'populate').returns(query);
  sinon.stub(query, 'lean').resolves(result);
  return { query, sort, populate };
}

function mockResponse(): MockResponse {
  const response: MockResponse = {
    body: null,
    contentType: null,
    filename: null,
    type(value) {
      response.contentType = value;
      return response;
    },
    attachment(value) {
      response.filename = value;
      return response;
    },
    send(value) {
      response.body = value;
      return response;
    },
  };
  sinon.stub(response, 'type').callsFake(value => {
    response.contentType = value;
    return response;
  });
  sinon.stub(response, 'attachment').callsFake(value => {
    response.filename = value;
    return response;
  });
  sinon.stub(response, 'send').callsFake(value => {
    response.body = value;
    return response;
  });
  return response;
}

function responseBody(response: MockResponse): ExportBody {
  if (!response.body) throw new Error('expected the controller to send a body');
  return response.body;
}

describe('Member data export controller', () => {
  const user = { _id: 'member-id', username: 'member' };
  const exportedAt = new Date('2026-01-02T03:04:00.000Z');
  const secretKey = generateSecretKey();
  const publicKey = getPublicKey(secretKey);
  const exportedContact = {
    _id: 'contact-1',
    userFrom: user._id,
    userTo: 'other-member-id',
    confirmed: true,
    created: '2026-01-01T00:00:00.000Z',
    user: {
      _id: 'other-member-id',
      username: 'other-member',
      displayName: 'Contact Example',
    },
  };
  const contactWithPrivateFields = {
    ...exportedContact,
    privateNote: 'Fictional note',
    user: {
      ...exportedContact.user,
      locationFrom: 'Fictional hometown',
      locationLiving: 'Fictional city',
      emailHash: 'fictional-hash',
      facebookId: 'fictional-facebook-id',
      avatarSource: 'facebook',
    },
  };

  afterEach(() => {
    sinon.restore();
    vi.unstubAllEnvs();
  });

  for (const [reason, nsec] of [
    ['missing', ''],
    ['malformed', 'invalid-test-key'],
    ['unusable', nip19.nsecEncode(new Uint8Array(32))],
  ]) {
    it(`serves an unsigned export and warns when the signing key is ${reason}`, async () => {
      vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', nsec);
      const log = sinon.stub(winston, 'log');
      const loaded = loadController({
        profile: (_req, _res, next) => next(),
        contacts: (req, _res, next) => {
          req.contacts = [contactWithPrivateFields];
          next();
        },
      });
      const response = mockResponse();
      const next = sinon.stub();

      await loaded.download(
        memberServices,
        { user } as never,
        response as never,
        next,
      );

      assert.equal(responseBody(response).signature, null);
      assert.deepEqual(responseBody(response).contacts, [exportedContact]);
      assert.equal(next.called, false);
      sinon.assert.calledOnceWithExactly(
        log,
        'warn',
        'Serving an unsigned export because no usable signing key is configured.',
      );
    });
  }

  it('signs all six delivered sections and detects changes in each of them', async () => {
    vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', nip19.nsecEncode(secretKey));
    const log = sinon.stub(winston, 'log');
    const loaded = loadController({
      profile: (req, _res, next) => {
        req.profile = {
          username: user.username,
          member: [{ tribe: 'circle-1' }],
        };
        next();
      },
      contacts: (req, _res, next) => {
        req.contacts = [contactWithPrivateFields];
        next();
      },
      offers: [{ _id: 'offer-1', description: 'Guest bed' }],
      messages: [{ _id: 'message-1', content: 'Hello' }],
      experiences: [{ _id: 'experience-1', recommend: 'yes' }],
    });
    const response = mockResponse();
    await loaded.download(
      memberServices,
      { user } as never,
      response as never,
      sinon.stub() as never,
    );
    const file = responseBody(response);
    assert.deepEqual(file.contacts, [exportedContact]);
    const keyHistory = [{ pubkey: publicKey, status: 'active' }];
    assert.equal(verification.verifyExport(file, { keyHistory }).valid, true);
    assert.equal(file.signature?.event.pubkey, publicKey);
    assert.deepEqual(
      file.signature?.event.tags.find(([tag]) => tag === 'd'),
      ['d', user.username],
    );
    sinon.assert.neverCalledWith(log, 'warn', sinon.match(/unsigned export/));
    for (const section of [
      'profile',
      'circles',
      'contacts',
      'hostingOffers',
      'messages',
      'experiences',
    ] as const) {
      assert.ok(file.signature?.signed.includes(section));
      const altered = {
        ...file,
        [section]: section === 'profile' ? { username: 'changed' } : [],
      };
      const report = verification.verifyExport(altered, { keyHistory });
      assert.equal(report.valid, false);
      assert.equal(report.sections[section].status, 'mismatch');
    }
    const withNewTimestamp = {
      ...file,
      exportedAt: '2026-10-15T00:00:00.000Z',
    };
    assert.equal(
      verification.verifyExport(withNewTimestamp, { keyHistory }).valid,
      true,
    );
    assert.equal(file.signature?.signed.includes('exportedAt'), false);
  });

  it('attests the same content when request time and list order change', async () => {
    vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', nip19.nsecEncode(secretKey));
    const clock = sinon.useFakeTimers(exportedAt);
    const offers = [{ _id: 'offer-b' }, { _id: 'offer-a' }];
    const messages = [{ _id: 'message-b' }, { _id: 'message-a' }];
    const experiences = [{ _id: 'experience-b' }, { _id: 'experience-a' }];
    const contacts = [
      { ...exportedContact, _id: 'contact-b' },
      { ...exportedContact, _id: 'contact-a' },
    ];
    const memberships = [{ tribe: 'circle-b' }, { tribe: 'circle-a' }];
    const loaded = loadController({
      profile: (req, _res, next) => {
        req.profile = { username: user.username, member: memberships };
        next();
      },
      contacts: (req, _res, next) => {
        req.contacts = contacts;
        next();
      },
      offers,
      messages,
      experiences,
    });
    const first = mockResponse();
    await loaded.download(
      memberServices,
      { user } as never,
      first as never,
      sinon.stub() as never,
    );
    clock.tick(60000);
    for (const list of [offers, messages, experiences, contacts])
      list.reverse();
    const second = mockResponse();
    await loaded.download(
      memberServices,
      { user } as never,
      second as never,
      sinon.stub() as never,
    );
    assert.notEqual(
      responseBody(first).exportedAt,
      responseBody(second).exportedAt,
    );
    assert.equal(
      responseBody(first).signature?.root,
      responseBody(second).signature?.root,
    );
    for (const section of [
      'circles',
      'contacts',
      'hostingOffers',
      'messages',
      'experiences',
    ] as const) {
      assert.deepEqual(
        responseBody(first)[section],
        responseBody(second)[section],
      );
    }
  });

  it('forwards canonicalisation errors without sending an incomplete export', async () => {
    const loaded = loadController({
      profile: (req, _res, next) => {
        const profile: ExportProfile = { username: user.username };
        profile.cyclic = profile;
        req.profile = profile;
        next();
      },
      contacts: (_req, _res, next) => next(),
    });
    const response = mockResponse();
    const next = sinon.stub();
    await loaded.download(
      memberServices,
      { user } as never,
      response as never,
      next,
    );
    assert.equal(response.body, null);
    assert.ok(next.firstCall.args[0] instanceof TypeError);
  });

  it('returns the current member’s sanitised profile, contacts, and offers', async () => {
    sinon.useFakeTimers(exportedAt);
    const profile: Middleware = (req, _res, next, username) => {
      assert.equal(username, user.username);
      req.profile = {
        username,
        displayName: 'Member Example',
        member: [
          {
            since: '2020-01-01T00:00:00.000Z',
            tribe: { _id: 'circle-1', slug: 'hikers', label: 'Hikers' },
          },
          { since: '2020-02-01T00:00:00.000Z' },
        ],
      };
      next();
    };
    const contacts: Middleware = (req, _res, next, userId) => {
      assert.equal(userId, user._id);
      req.contacts = [contactWithPrivateFields];
      next();
    };
    const controller = loadController({
      profile,
      contacts,
      messages: [{ _id: 'message-1', content: 'Hello' }],
      experiences: [{ _id: 'experience-1', recommend: 'yes' }],
      offers: [
        {
          _id: 'offer-1',
          type: 'host',
          validUntil: '2020-01-01T00:00:00.000Z',
        },
      ],
    });
    const response = mockResponse();

    await controller.download(
      memberServices,
      { user: { ...user } } as never,
      response as never,
      sinon.stub() as never,
    );

    response.contentType!.should.equal('application/json');
    response.filename!.should.equal(
      'trustroots-data-member-20260102-0304.json',
    );
    responseBody(response).should.containEql({
      format: 'trustroots-data-export',
      version: 2,
      exportedAt: '2026-01-02T03:04:00.000Z',
      profile: {
        username: user.username,
        displayName: 'Member Example',
        member: [
          {
            since: '2020-01-01T00:00:00.000Z',
            tribe: { _id: 'circle-1', slug: 'hikers', label: 'Hikers' },
          },
          { since: '2020-02-01T00:00:00.000Z' },
        ],
      },
      circles: [
        {
          _id: 'circle-1',
          slug: 'hikers',
          label: 'Hikers',
          since: '2020-01-01T00:00:00.000Z',
        },
      ],
      contacts: [exportedContact],
      hostingOffers: [
        {
          _id: 'offer-1',
          type: 'host',
          validUntil: '2020-01-01T00:00:00.000Z',
        },
      ],
      messages: [{ _id: 'message-1', content: 'Hello' }],
      experiences: [{ _id: 'experience-1', recommend: 'yes' }],
    });
  });

  it('names the file with a safe lowercase username and the UTC time', async () => {
    // Loaded fresh so the module-level username pattern runs inside the test.
    const { buildExportFilename } = (
      await mockModule<{ default: typeof controller }>(
        new URL(
          './../../../server/controllers/users.export.server.controller.mts',
          import.meta.url,
        ),
        {},
      )
    ).default;
    const named = (name: string) =>
      `trustroots-data-${name}-20260102-0304.json`;
    const unnamed = 'trustroots-data-20260102-0304.json';
    for (const [username, filename] of [
      ['Good.Name-1', named('good.name-1')],
      ['abc', named('abc')],
      ['..a', named('..a')],
      ['#abc', unnamed],
      ['abc#', unnamed],
      ['../etc', unnamed],
      ['...', unnamed],
      ['', unnamed],
    ]) {
      buildExportFilename(username!, exportedAt).should.equal(filename);
    }
  });

  it('returns empty lists when the member has no extra records', async () => {
    const controller = loadController({
      profile: (req, res, next) => next(),
      contacts: (req, res, next) => next(),
    });
    const response = mockResponse();

    await controller.download(
      memberServices,
      { user: { ...user } } as never,
      response as never,
      sinon.stub() as never,
    );

    const body = responseBody(response);
    body.profile.should.deepEqual({});
    body.contacts.should.deepEqual([]);
    body.circles.should.deepEqual([]);
    body.hostingOffers.should.deepEqual([]);
    body.messages.should.deepEqual([]);
    body.experiences.should.deepEqual([]);
  });

  it('lists circles from populated and id-only memberships', () => {
    controller
      .circlesFromProfile({
        member: [
          {
            since: '2020-01-01T00:00:00.000Z',
            tribe: { _id: 'circle-1', slug: 'hikers', label: 'Hikers' },
          },
          { since: '2020-02-01T00:00:00.000Z', tribe: 'circle-2' },
          {
            since: '2020-03-01T00:00:00.000Z',
            tribe: { slug: 'circle-without-id', label: 'Fallback Circle' },
          },
          { since: '2020-04-01T00:00:00.000Z' },
        ],
      })
      .should.deepEqual([
        {
          _id: 'circle-1',
          slug: 'hikers',
          label: 'Hikers',
          since: '2020-01-01T00:00:00.000Z',
        },
        { _id: 'circle-2', since: '2020-02-01T00:00:00.000Z' },
        {
          _id: { slug: 'circle-without-id', label: 'Fallback Circle' },
          slug: 'circle-without-id',
          label: 'Fallback Circle',
          since: '2020-03-01T00:00:00.000Z',
        },
      ]);
    controller.circlesFromProfile(null).should.deepEqual([]);
    controller
      .circlesFromProfile(
        Object.assign(() => {}, {
          member: [{ tribe: 'circle-1' }],
        }) as unknown as ExportProfile,
      )
      .should.deepEqual([]);
  });

  it('exports messages and experiences the member wrote', async () => {
    // Function values are not records, even with record-like properties.
    const recipientFunction = Object.assign(() => {}, { _id: 'recipient-4' });
    const interactionsFunction = Object.assign(() => {}, { met: true });
    const messageModel = mongoose.model<ExportRecord>('Message');
    const messageQuery = resolvableQuery(messageModel, [
      {
        _id: 'message-1',
        created: '2024-01-01T00:00:00.000Z',
        content: 'Hello',
        read: true,
        userTo: {
          _id: 'recipient-1',
          username: 'bob',
          displayName: 'Bob Example',
          email: 'bob@example.test',
        },
        notificationCount: 4,
      },
      {
        _id: 'message-2',
        created: '2024-01-02T00:00:00.000Z',
        content: 'Still here',
        read: false,
        userTo: 'recipient-2',
      },
      {
        _id: 'message-3',
        created: '2024-01-03T00:00:00.000Z',
        content: 'A concise reply',
        read: true,
        userTo: { _id: 'recipient-3' },
      },
      { _id: 'message-4', userTo: recipientFunction },
    ]);
    const experienceModel = mongoose.model<ExportRecord>('Experience');
    const experienceQuery = resolvableQuery(experienceModel, [
      {
        _id: 'experience-1',
        created: '2024-02-01T00:00:00.000Z',
        public: false,
        interactions: { met: true, guest: false, host: true },
        recommend: 'yes',
        feedbackPublic: 'A good stay',
        removedAt: '2024-03-01T00:00:00.000Z',
        userTo: { _id: 'recipient-1', username: 'bob' },
      },
      {
        _id: 'experience-2',
        created: '2024-02-02T00:00:00.000Z',
        public: true,
        recommend: 'unknown',
        userTo: null,
      },
      { _id: 'experience-3', interactions: null },
      { _id: 'experience-4', interactions: interactionsFunction },
    ]);
    const findMessages = sinon
      .stub(messageModel, 'find')
      .returns(messageQuery.query);
    const findExperiences = sinon
      .stub(experienceModel, 'find')
      .returns(experienceQuery.query);

    const messages = await controller.writtenMessages(
      memberServices.readWrittenMessages,
      user._id,
    );
    const experiences = await controller.writtenExperiences(
      memberServices.readWrittenExperiences,
      user._id,
    );

    assert.deepEqual(findMessages.getCall(0).args.at(0), {
      userFrom: user._id,
    });
    assert.deepEqual(findExperiences.getCall(0).args.at(0), {
      userFrom: user._id,
    });
    for (const query of [messageQuery, experienceQuery]) {
      query.sort.args.should.eql([[{ created: 1 }]]);
      query.populate.args.should.eql([['userTo', 'username displayName']]);
    }
    messages.should.deepEqual([
      {
        _id: 'message-1',
        created: '2024-01-01T00:00:00.000Z',
        content: 'Hello',
        read: true,
        userTo: {
          _id: 'recipient-1',
          username: 'bob',
          displayName: 'Bob Example',
        },
      },
      {
        _id: 'message-2',
        created: '2024-01-02T00:00:00.000Z',
        content: 'Still here',
        read: false,
        userTo: 'recipient-2',
      },
      {
        _id: 'message-3',
        created: '2024-01-03T00:00:00.000Z',
        content: 'A concise reply',
        read: true,
        userTo: { _id: 'recipient-3' },
      },
      {
        _id: 'message-4',
        created: undefined,
        content: undefined,
        read: undefined,
        userTo: recipientFunction,
      },
    ]);
    messages[3]!.userTo!.should.equal(recipientFunction);
    experiences.should.deepEqual([
      {
        _id: 'experience-1',
        created: '2024-02-01T00:00:00.000Z',
        public: false,
        interactions: { met: true, guest: false, host: true },
        recommend: 'yes',
        feedbackPublic: 'A good stay',
        removedAt: '2024-03-01T00:00:00.000Z',
        userTo: { _id: 'recipient-1', username: 'bob' },
      },
      {
        _id: 'experience-2',
        created: '2024-02-02T00:00:00.000Z',
        public: true,
        interactions: { met: false, guest: false, host: false },
        recommend: 'unknown',
        userTo: null,
      },
      ...['experience-3', 'experience-4'].map(_id => ({
        _id,
        created: undefined,
        public: undefined,
        interactions: { met: false, guest: false, host: false },
        recommend: undefined,
        userTo: null,
      })),
    ]);
  });

  it('exports every stored offer, including expired ones', async () => {
    const offerModel = mongoose.model<ExportRecord>('Offer');
    const offerQuery = resolvableQuery(offerModel, [
      {
        _id: 'offer-1',
        type: 'host',
        user: user._id,
        location: [52.1, 4.3],
        status: 'active',
        locationFuzzy: [52.2, 4.4],
        description: 'Guest bed',
        noOfferDescription: 'A quiet place to rest',
        maxGuests: 2,
        updated: '2019-12-01T00:00:00.000Z',
        validUntil: '2020-01-01T00:00:00.000Z',
        showOnlyInMyCircles: true,
        createdAt: '2019-01-01T00:00:00.000Z',
        reactivateReminderSent: '2019-06-01T00:00:00.000Z',
      },
      {
        _id: 'offer-2',
        type: 'host',
        user: user._id,
        location: [48.1, 11.5],
      },
    ]);
    const find = sinon.stub(offerModel, 'find').returns(offerQuery.query);

    const offers = await memberServices.readOwnedOffers(user._id);

    find.calledOnce.should.be.true();
    find.firstCall.args.should.deepEqual([{ user: user._id }]);
    offerQuery.sort.calledWith({ createdAt: 1 }).should.be.true();
    offers.should.deepEqual([
      {
        _id: 'offer-1',
        type: 'host',
        user: user._id,
        location: [52.1, 4.3],
        status: 'active',
        description: 'Guest bed',
        noOfferDescription: 'A quiet place to rest',
        maxGuests: 2,
        updated: '2019-12-01T00:00:00.000Z',
        validUntil: '2020-01-01T00:00:00.000Z',
        showOnlyInMyCircles: true,
        createdAt: '2019-01-01T00:00:00.000Z',
      },
      {
        _id: 'offer-2',
        type: 'host',
        user: user._id,
        location: [48.1, 11.5],
      },
    ]);
  });

  it('passes unexpected export errors to the error handler', async () => {
    const error = new Error('database unavailable');
    const next = sinon.stub();
    const controller = loadController({
      profile: (req, res, callback) => callback(error),
      contacts: sinon.stub(),
    });

    await controller.download(
      memberServices,
      { user: { ...user } } as never,
      mockResponse() as never,
      next,
    );

    next.calledWith(error).should.be.true();
  });

  it('passes unexpected hosting-offer errors to the error handler', async () => {
    const error = new Error('offers unavailable');
    const next = sinon.stub();
    const controller = loadController({
      profile: (req, res, callback) => callback(),
      contacts: (req, res, callback) => callback(),
      offersError: error,
    });

    await controller.download(
      memberServices,
      { user: { ...user } } as never,
      mockResponse() as never,
      next,
    );

    next.calledWith(error).should.be.true();
  });

  it('passes profile middleware response errors to the error handler', async () => {
    const next = sinon.stub();
    const controller = loadController({
      profile: (_req, response) => {
        response.status(404).send({ message: 'Profile unavailable' });
      },
      contacts: sinon.stub(),
    });

    await controller.download(
      memberServices,
      { user: { ...user } } as never,
      mockResponse() as never,
      next,
    );

    const error = next.firstCall.args[0] as Error & { statusCode: number };
    assert.equal(error.message, 'Profile unavailable');
    assert.equal(error.statusCode, 404);
  });

  it('passes contact middleware response errors without a message to the error handler', async () => {
    for (const body of [{}, null, 'Forbidden']) {
      sinon.restore();
      const next = sinon.stub();
      const controller = loadController({
        profile: (_req, _response, callback) => callback(),
        contacts: (_req, response) => {
          response.status(403).send(body);
        },
      });

      await controller.download(
        memberServices,
        { user: { ...user } } as never,
        mockResponse() as never,
        next,
      );

      const error = next.firstCall.args[0] as Error & { statusCode: number };
      assert.deepEqual([error.message, error.statusCode], ['', 403]);
    }
  });
});

describe('Member data export file', () => {
  afterEach(async () => {
    sinon.restore();
    vi.unstubAllEnvs();
    await mongoose.connection.db!.dropDatabase();
  });

  // Pins the delivered bytes for stored records, so refactors of how the
  // sections are read cannot change the export.
  it('exports stored records unchanged', async () => {
    vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', '');
    sinon.stub(winston, 'log');
    const id = (n: number) =>
      new mongoose.Types.ObjectId(`64b0000000000000000000${10 + n}`);
    const [member, contact, pending, circle] = [1, 2, 3, 4].map(id);
    const at = (day: number) => new Date(Date.UTC(2025, 0, day));
    const db = mongoose.connection.db!;
    await db.collection('users').insertMany(
      (
        [
          [member, 'member', 'Member Example'],
          [contact, 'contact', 'Contact Example'],
          [pending, 'pending', 'Pending Example'],
        ] as const
      ).map(([_id, username, displayName]) => ({
        _id,
        username,
        displayName,
        email: `${username}@example.test`,
        public: true,
        roles: ['user'],
        created: at(1),
        ...(_id === member
          ? { member: [{ tribe: circle, since: at(2) }] }
          : {}),
      })),
    );
    await db.collection('tribes').insertOne({
      _id: circle,
      slug: 'hikers',
      label: 'Hikers',
      public: true,
      count: 1,
      created: at(1),
    });
    await db.collection('contacts').insertMany([
      {
        _id: id(5),
        userFrom: member,
        userTo: contact,
        confirmed: true,
        created: at(3),
      },
      {
        _id: id(6),
        userFrom: pending,
        userTo: member,
        confirmed: false,
        created: at(4),
      },
    ]);
    await db.collection('offers').insertOne({
      _id: id(7),
      type: 'host',
      status: 'yes',
      user: member,
      location: [52.1, 4.3],
      locationFuzzy: [52.2, 4.4],
      description: 'Guest bed',
      maxGuests: 2,
      createdAt: at(5),
    });
    await db.collection('messages').insertOne({
      _id: id(8),
      userFrom: member,
      userTo: contact,
      content: 'Hello',
      read: true,
      notificationCount: 1,
      created: at(6),
    });
    await db.collection('experiences').insertOne({
      _id: id(9),
      userFrom: member,
      userTo: contact,
      public: true,
      interactions: { met: true, guest: false, host: true },
      recommend: 'yes',
      feedbackPublic: 'A good stay',
      created: at(7),
    });
    sinon.useFakeTimers({ now: at(8), toFake: ['Date'] });
    const response = mockResponse();
    const next = sinon.stub();

    await controller.download(
      memberServices,
      { user: await mongoose.model('User').findById(member) } as never,
      response as never,
      next,
    );

    sinon.assert.notCalled(next);
    await expect(
      JSON.stringify(responseBody(response), null, 2),
    ).toMatchFileSnapshot('./__snapshots__/member-data-export.json');
  });
});
