import { expect } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import config from './../../../../config/config.mts';
import winston from 'winston';
import statService from './../../../stats/server/services/stats.server.service.mts';
import mockModule from '../../../../testutils/server/mock-module.mts';
import messageToStatsService from './../../server/services/message-to-stats.server.service.mts';
import messageStatService from './../../server/services/message-stat.server.service.mts';
import type {
  MessageModel,
  MessageRecord,
  MessageStatModel,
  MessageStatRecord,
  MessageStatsPoint,
} from '../../../../testutils/server/model-contracts.mts';

type TestQueryResult<T> = {
  sort(): TestQueryResult<T>;
  populate(): TestQueryResult<T>;
  exec(): Promise<T>;
  exec(callback: (error: Error | null, value?: T) => void): void;
};

function queryResult<T>(
  value: T,
  err: Error | null = null,
): TestQueryResult<T> {
  function exec(): Promise<T>;
  function exec(callback: (error: Error | null, value?: T) => void): void;
  function exec(
    callback?: (error: Error | null, value?: T) => void,
  ): void | Promise<T> {
    if (callback) {
      callback(err, value);
      return;
    }
    return err ? Promise.reject(err) : Promise.resolve(value);
  }
  const result: TestQueryResult<T> = {
    sort() {
      return this;
    },
    populate() {
      return this;
    },
    exec,
  };
  return result;
}
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected value');
  return value;
}

type MessageStatServiceOptions = {
  config?: {
    influxdb?: { enabled?: boolean };
    limits?: { longMessageMinimumLength?: number };
  };
};
type StatServiceOptions = {
  messageStatFindOne?: TestQueryResult<unknown>;
  messageFindOne?: TestQueryResult<unknown>;
};

describe('Message server services unit tests', function () {
  afterEach(function () {
    restoreMocks();
  });

  describe('message-to-stats service', function () {
    function loadMessageToStatsService(
      options: MessageStatServiceOptions = {},
    ) {
      const Message = mongoose.model<MessageRecord, MessageModel>('Message');
      const findOne = stubMethod(Message, 'findOne');
      const serviceConfig = options.config || {
        influxdb: { enabled: true },
        limits: { longMessageMinimumLength: 10 },
      };
      overrideProperty(config, 'influxdb', serviceConfig.influxdb);
      overrideProperty(config, 'limits', serviceConfig.limits);
      const stat = stubMethod(statService, 'stat');
      const log = stubMethod(winston.Logger.prototype, 'log');

      return { Message, findOne, log, service: messageToStatsService, stat };
    }

    it('normalizes object-valued message users before building stats', function (done) {
      const { findOne, service } = loadMessageToStatsService();
      const created = new Date('2026-01-02T03:04:05Z');
      const message = {
        _id: 'message-id',
        userFrom: { _id: 'from-id' },
        userTo: { _id: 'to-id' },
        content: 'short',
        created,
      };

      findOne.mockReturnValue(
        queryResult(message) as unknown as ReturnType<MessageModel['findOne']>,
      );

      service.process(
        message as never,
        function (err: unknown, point?: MessageStatsPoint) {
          try {
            const stat = required(point);
            expect(err).not.to.exist;
            expect(findOne).toHaveBeenCalledTimes(1);
            expect(required(findOne.mock.calls[0][0])).toEqual({
              $or: [
                {
                  userTo: 'to-id',
                  userFrom: 'from-id',
                },
                {
                  userTo: 'from-id',
                  userFrom: 'to-id',
                },
              ],
            });
            expect(stat.meta).toMatchObject({
              messageId: 'message-id',
              userFrom: 'from-id',
              userTo: 'to-id',
              messageLength: 5,
            });
            expect(stat.tags).toMatchObject({
              position: 'first',
              messageLengthType: 'short',
              spam: 'unknown',
            });
            expect(stat.time).toBe(created);
            done();
          } catch (error) {
            done(error);
          }
        },
      );
    });

    it('keeps primitive message users while building first-message stats', function (done) {
      const { findOne, service } = loadMessageToStatsService();
      const message = {
        _id: 'first-message-id',
        userFrom: 'from-id',
        userTo: 'to-id',
        content: 'a message long enough',
        created: new Date('2026-01-02T03:04:05Z'),
        spam: true,
      };

      findOne.mockReturnValue(
        queryResult(message) as unknown as ReturnType<MessageModel['findOne']>,
      );

      service.process(
        message as never,
        function (err: unknown, point?: MessageStatsPoint) {
          try {
            const stat = required(point);
            expect(err).not.to.exist;
            const query = required(findOne.mock.calls[0][0]);
            if (!('$or' in query) || !Array.isArray(query.$or))
              throw new Error('Expected a message pair filter');
            expect(required(query.$or?.[0])).toEqual({
              userTo: 'to-id',
              userFrom: 'from-id',
            });
            expect(stat.tags).toMatchObject({
              position: 'first',
              messageLengthType: 'long',
              spam: 'yes',
            });
            expect(stat.values).not.toHaveProperty('timeToFirstReply');
            done();
          } catch (error) {
            done(error);
          }
        },
      );
    });

    it('adds time-to-first-reply for the first reply in a thread', function (done) {
      const { findOne, service } = loadMessageToStatsService();
      const firstMessage = {
        _id: 'first-message-id',
        userFrom: 'from-id',
        userTo: 'to-id',
        content: 'first message',
        created: new Date('2026-01-01T00:00:00Z'),
      };
      const firstReply = {
        _id: 'first-reply-id',
        userFrom: 'to-id',
        userTo: 'from-id',
        content: 'first reply',
        created: new Date('2026-01-01T01:00:00Z'),
        spam: false,
      };

      findOne.mockReturnValueOnce(
        queryResult(firstMessage) as unknown as ReturnType<
          MessageModel['findOne']
        >,
      );
      findOne.mockReturnValueOnce(
        queryResult(firstReply) as unknown as ReturnType<
          MessageModel['findOne']
        >,
      );

      service.process(
        firstReply as never,
        function (err: unknown, point?: MessageStatsPoint) {
          try {
            const stat = required(point);
            expect(err).not.to.exist;
            expect(findOne).toHaveBeenCalledTimes(2);
            expect(required(findOne.mock.calls[1][0])).toEqual({
              userTo: 'from-id',
              userFrom: 'to-id',
            });
            expect(stat.tags).toMatchObject({
              position: 'firstReply',
              spam: 'no',
            });
            expect(required(stat.values.timeToFirstReply)).toBe(60 * 60 * 1000);
            done();
          } catch (error) {
            done(error);
          }
        },
      );
    });

    it('marks later reversed-direction messages as other', function (done) {
      const { findOne, service } = loadMessageToStatsService();
      const firstMessage = {
        _id: 'first-message-id',
        userFrom: 'from-id',
        userTo: 'to-id',
        content: 'first message',
        created: new Date('2026-01-01T00:00:00Z'),
      };
      const firstReply = {
        _id: 'first-reply-id',
        userFrom: 'to-id',
        userTo: 'from-id',
        content: 'first reply',
        created: new Date('2026-01-01T01:00:00Z'),
      };
      const laterReply = {
        _id: 'later-reply-id',
        userFrom: 'to-id',
        userTo: 'from-id',
        content: 'later reply',
        created: new Date('2026-01-01T02:00:00Z'),
      };

      findOne.mockReturnValueOnce(
        queryResult(firstMessage) as unknown as ReturnType<
          MessageModel['findOne']
        >,
      );
      findOne.mockReturnValueOnce(
        queryResult(firstReply) as unknown as ReturnType<
          MessageModel['findOne']
        >,
      );

      service.process(
        laterReply as never,
        function (err: unknown, point?: MessageStatsPoint) {
          try {
            const stat = required(point);
            expect(err).not.to.exist;
            expect(stat.tags.position).toBe('other');
            expect(stat.values).not.toHaveProperty('timeToFirstReply');
            done();
          } catch (error) {
            done(error);
          }
        },
      );
    });

    it('logs unexpected save failures outside test mode without requiring a callback', function () {
      const { log, service } = loadMessageToStatsService();
      const originalNodeEnv = process.env.NODE_ENV;
      const error = new Error('stats write failed');

      process.env.NODE_ENV = 'development';
      stubMethod(service, 'process').mockImplementation((...args) =>
        args[1](null, { namespace: 'messages' }),
      );
      stubMethod(service, 'send').mockImplementation((...args) =>
        args[1](error),
      );

      try {
        service.save({ _id: 'message-id' } as never);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0].slice(0, 2)).toEqual([
          'error',
          'Saving message stats failed.',
        ]);
        expect(
          (
            log.mock.calls[0] as unknown as [string, string, { name: string }]
          )[2],
        ).toEqual({ name: 'Error' });
      } finally {
        process.env.NODE_ENV = originalNodeEnv;
      }
    });

    it('does not log unexpected save failures in test mode', function (done) {
      const { log, service } = loadMessageToStatsService();
      const originalNodeEnv = process.env.NODE_ENV;
      const error = new Error('stats write failed');

      process.env.NODE_ENV = 'test';
      stubMethod(service, 'process').mockImplementation((...args) =>
        args[1](null, { namespace: 'messages' }),
      );
      stubMethod(service, 'send').mockImplementation((...args) =>
        args[1](error),
      );

      service.save({ _id: 'message-id' } as never, function (err?: unknown) {
        try {
          expect(err).toBe(error);
          expect(log).not.toHaveBeenCalled();
          done();
        } catch (assertionError) {
          done(assertionError);
        } finally {
          process.env.NODE_ENV = originalNodeEnv;
        }
      });
    });

    it('does not look for a reply when the message continues the first sender', function (done) {
      const { findOne, service } = loadMessageToStatsService();
      const firstMessage = {
        _id: 'first-message-id',
        userFrom: 'from-id',
        userTo: 'to-id',
        content: 'first message',
        created: new Date('2026-01-01T00:00:00Z'),
      };
      const followUp = {
        _id: 'follow-up-id',
        userFrom: 'from-id',
        userTo: 'to-id',
        content: 'follow up',
        created: new Date('2026-01-01T02:00:00Z'),
      };
      findOne.mockReturnValue(
        queryResult(firstMessage) as unknown as ReturnType<
          MessageModel['findOne']
        >,
      );

      service.process(
        followUp as never,
        function (err: unknown, point?: MessageStatsPoint) {
          try {
            const stat = required(point);
            expect(err).not.to.exist;
            expect(findOne).toHaveBeenCalledTimes(1);
            expect(stat.tags.position).toBe('other');
            done();
          } catch (error) {
            done(error);
          }
        },
      );
    });

    it('treats missing influx config as disabled', function (done) {
      const { service } = loadMessageToStatsService({ config: {} });

      service.save({ _id: 'message-id' } as never, function (err?: unknown) {
        try {
          if (!(err instanceof Error))
            throw new Error('Expected disabled InfluxDB error');
          expect(err).toBeInstanceOf(Error);
          expect(err.message).toMatch(/InfluxDB disabled/);
          done();
        } catch (error) {
          done(error);
        }
      });
    });

    it('returns processing errors from save without sending stats', function (done) {
      const { service, stat } = loadMessageToStatsService();
      const error = new Error('message stats processing failed');
      stubMethod(service, 'process').mockImplementation((...args) =>
        args[1](error),
      );

      service.save({ _id: 'message-id' } as never, function (err?: unknown) {
        try {
          expect(err).toBe(error);
          expect(stat).not.toHaveBeenCalled();
          done();
        } catch (assertionError) {
          done(assertionError);
        }
      });
    });

    it('delegates processed stats to the stats service', function (done) {
      const { service, stat } = loadMessageToStatsService();
      const statObject = { namespace: 'messages', counts: { sent: 1 } };
      stat.mockImplementation((...args) => args[1](null));

      service.send(statObject as never, function (err?: unknown) {
        try {
          expect(err).not.to.exist;
          expect(stat).toHaveBeenCalledExactlyOnceWith(
            statObject,
            expect.any(Function),
          );
          done();
        } catch (error) {
          done(error);
        }
      });
    });
  });

  describe('message-stat service', function () {
    function loadMessageStatService(options: StatServiceOptions = {}) {
      const Message = mongoose.model<MessageRecord, MessageModel>('Message');
      const MessageStat = mongoose.model<MessageStatRecord, MessageStatModel>(
        'MessageStat',
      );
      const messageFindOne = stubMethod(Message, 'findOne');
      const save = stubMethod(MessageStat.prototype, 'save');
      const statFindOne = stubMethod(MessageStat, 'findOne');
      const statFindOneAndUpdate = stubMethod(MessageStat, 'findOneAndUpdate');
      const statFind = stubMethod(MessageStat, 'find');

      if (options.messageStatFindOne) {
        statFindOne.mockReturnValue(
          options.messageStatFindOne as unknown as ReturnType<
            typeof statFindOne
          >,
        );
      }
      if (options.messageFindOne) {
        messageFindOne.mockReturnValue(
          options.messageFindOne as unknown as ReturnType<
            typeof messageFindOne
          >,
        );
      }

      return {
        Message,
        MessageStat,
        service: messageStatService,
        messageFindOne,
        save,
        statFindOne,
        statFindOneAndUpdate,
        statFind,
      };
    }

    it('returns create errors when the first message stat cannot be saved', function (done) {
      const firstMessage = {
        userFrom: 'from-id',
        userTo: 'to-id',
        created: new Date('2026-01-01T00:00:00Z'),
        content: 'hello',
      };
      const { service, save } = loadMessageStatService({
        messageStatFindOne: queryResult(null),
        messageFindOne: queryResult(firstMessage),
      });
      const error = new Error('save failed');
      save.mockRejectedValue(error);

      service.updateMessageStat(
        firstMessage as never,
        function (err?: unknown) {
          try {
            if (!err) throw new Error('Expected save error');
            expect(err).toBe(error);
            done();
          } catch (assertionError) {
            done(assertionError);
          }
        },
      );
    });

    it('returns first-reply update errors', function (done) {
      const firstMessageCreated = new Date('2026-01-01T00:00:00Z');
      const messageStat = {
        firstMessageUserFrom: 'from-id',
        firstMessageUserTo: 'to-id',
        firstMessageCreated,
        timeToFirstReply: null,
      };
      const firstReply = {
        userFrom: 'to-id',
        userTo: 'from-id',
        created: new Date('2026-01-02T00:00:00Z'),
        content: 'reply',
      };
      const { service, statFindOneAndUpdate } = loadMessageStatService({
        messageStatFindOne: queryResult(messageStat),
        messageFindOne: queryResult(firstReply),
      });
      const error = new Error('update failed');
      statFindOneAndUpdate.mockReturnValue({
        exec: () => Promise.reject(error),
      } as unknown as ReturnType<typeof statFindOneAndUpdate>);

      service.updateMessageStat(firstReply as never, function (err?: unknown) {
        try {
          if (!err) throw new Error('Expected update error');
          expect(err).toBe(error);
          expect(statFindOneAndUpdate).toHaveBeenCalledTimes(1);
          expect(
            required(required(statFindOneAndUpdate.mock.calls[0][1]).$set),
          ).toMatchObject({
            firstReplyCreated: firstReply.created,
            firstReplyLength: firstReply.content.length,
            timeToFirstReply:
              firstReply.created.getTime() - firstMessageCreated.getTime(),
          });
          done();
        } catch (assertionError) {
          done(assertionError);
        }
      });
    });

    it('returns read errors before formatting message stats', function (done) {
      const error = new Error('find failed');
      const { service, statFind } = loadMessageStatService();
      statFind.mockReturnValue(
        queryResult([], error) as unknown as ReturnType<typeof statFind>,
      );

      service.readMessageStatsOfUser(
        'user-id' as never,
        new Date('2026-02-01T00:00:00Z').getTime(),
        function (err?: unknown) {
          try {
            if (!err) throw new Error('Expected read error');
            expect(err).toBe(error);
            done();
          } catch (assertionError) {
            done(assertionError);
          }
        },
      );
    });

    it('returns read errors from formatted message stats', async function () {
      const error = new Error('find failed');
      const { statFind } = loadMessageStatService();
      statFind.mockReturnValue(queryResult([], error) as never);
      // A fresh copy, loaded inside this test, so it covers the service object.
      const { default: service } = await mockModule<
        typeof import('../../server/services/message-stat.server.service.mts')
      >(
        new URL(
          './../../server/services/message-stat.server.service.mts',
          import.meta.url,
        ),
        {},
      );

      await new Promise<void>((resolve, reject) =>
        service.readFormattedMessageStatsOfUser(
          new mongoose.Types.ObjectId(),
          new Date('2026-02-01T00:00:00Z').getTime(),
          function (err?: unknown) {
            try {
              expect(err).toBe(error);
              resolve();
            } catch (assertionError) {
              reject(assertionError);
            }
          },
        ),
      );
    });
  });
});
