import { expect } from 'vitest';
import { stubMethod } from '../../../../../testutils/server/mocks.mts';
import express from 'express';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import errorServiceModule from './../../../server/services/error.server.service.mts';
import mockModule from './../../../../../testutils/server/mock-module.mts';
import winston from 'winston';

type ErrorPayload = {
  errors?: Record<string, { message?: string }>;
  message?: string;
  name?: string;
  stack?: string;
  status?: number;
};
type ErrorBody = { message: string; error?: Error };
type MockResponse = {
  statusCode: number | null;
  body: ErrorBody | string | null;
  sentFile: string | null;
  status(code: number): MockResponse;
  format(
    handlers: Record<string, () => void> & { default: () => void },
  ): MockResponse;
  json(body: ErrorBody): MockResponse;
  send(body: ErrorBody | string): MockResponse;
  sendFile(path: string, options: { root: string }): MockResponse;
};
type ErrorService = {
  getErrorMessageByKey(key?: string): string;
  getErrorMessage(error: ErrorPayload): string;
  errorResponse(
    error: ErrorPayload | null,
    request: object,
    response: MockResponse,
    next?: () => void,
  ): unknown;
  sendInvalidId(response: MockResponse): MockResponse;
  sendBadRequest(response: MockResponse, error?: ErrorPayload): MockResponse;
  sendNotFound(response: MockResponse): MockResponse;
  sendForbidden(response: MockResponse): MockResponse;
  sendUnprocessableEntity(response: MockResponse): MockResponse;
  sendUnsupportedMediaType(response: MockResponse): MockResponse;
};

const errorService = errorServiceModule as unknown as ErrorService;

/**
 * Minimal Express-like response mock supporting the subset of methods used by
 * `errorResponse`: status(), format(), json(), send() and sendFile().
 */
function mockResponse(acceptType?: string): MockResponse {
  const res: MockResponse = {
    statusCode: null,
    body: null,
    sentFile: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    format(handlers) {
      if (acceptType && handlers[acceptType]) {
        handlers[acceptType]();
      } else {
        handlers.default();
      }
      return res;
    },
    json(body) {
      res.body = body;
      return res;
    },
    send(body) {
      res.body = body;
      return res;
    },
    sendFile(path, { root }) {
      res.sentFile = join(root, path);
      return res;
    },
  };

  return res;
}

function jsonBody(response: MockResponse): ErrorBody {
  if (!response.body || typeof response.body === 'string')
    throw new Error('Expected a JSON error response');
  return response.body;
}
function statusCode(response: MockResponse): number {
  if (response.statusCode === null)
    throw new Error('Expected an HTTP status code');
  return response.statusCode;
}
function sentPage(response: MockResponse): string {
  if (response.sentFile === null)
    throw new Error('Expected an HTML error page');
  return response.sentFile;
}
function responseBody(response: MockResponse): ErrorBody | string {
  if (response.body === null)
    throw new Error('Expected an error response body');
  return response.body;
}

describe('Service: error', function () {
  it('loads with every helper and the default message', async function () {
    const { default: fresh } = await mockModule<{ default: ErrorService }>(
      new URL(
        './../../../server/services/error.server.service.mts',
        import.meta.url,
      ),
      {},
    );
    expect(Object.keys(fresh)).toEqual([
      'getErrorMessageByKey',
      'getErrorMessage',
      'errorResponse',
      'sendInvalidId',
      'sendBadRequest',
      'sendNotFound',
      'sendForbidden',
      'sendUnprocessableEntity',
      'sendUnsupportedMediaType',
    ]);
    expect(fresh.getErrorMessageByKey()).toBe(
      'Snap! Something went wrong. If this keeps happening, please contact us.',
    );
    const res = mockResponse('text/html');
    fresh.errorResponse(new Error('Boom'), {}, res);
    expect(sentPage(res).endsWith('/modules/core/server/views/500.html')).toBe(
      true,
    );
  });

  describe('getErrorMessageByKey', function () {
    it('returns the message for a known key', function () {
      expect(errorService.getErrorMessageByKey('not-found')).toBe('Not found.');
      expect(errorService.getErrorMessageByKey('forbidden')).toBe('Forbidden.');
      expect(errorService.getErrorMessageByKey('conflict')).toBe('Conflict.');
      expect(errorService.getErrorMessageByKey('unsupported-media-type')).toBe(
        'Unsupported Media Type.',
      );
      expect(errorService.getErrorMessageByKey('bad-request')).toBe(
        'Bad request.',
      );
      expect(errorService.getErrorMessageByKey('suspended')).toBe(
        'Your account has been suspended.',
      );
      expect(errorService.getErrorMessageByKey('unprocessable-entity')).toBe(
        'Unprocessable Entity.',
      );
    });

    it('returns the default message for an unknown key', function () {
      const message = errorService.getErrorMessageByKey('does-not-exist');
      expect(message.startsWith('Snap! Something went wrong.')).toBe(true);
    });

    it('returns the default message when no key is given', function () {
      expect(errorService.getErrorMessageByKey()).toBe(
        'Snap! Something went wrong. If this keeps happening, please contact us.',
      );
    });
  });

  describe('getErrorMessage', function () {
    it('returns the first validation message found', function () {
      const err = {
        errors: {
          email: { message: 'Email is invalid.' },
        },
      };
      expect(errorService.getErrorMessage(err)).toBe('Email is invalid.');
    });

    it('returns the default message when there are no validation errors', function () {
      const message = errorService.getErrorMessage({});
      expect(message.startsWith('Snap! Something went wrong.')).toBe(true);
    });

    it('keeps an earlier validation message when a later error has none', function () {
      expect(
        errorService.getErrorMessage({
          errors: {
            email: { message: 'Email is invalid.' },
            username: {},
          },
        }),
      ).toBe('Email is invalid.');
    });

    it('falls back to the default message when validation errors have no message', function () {
      const message = errorService.getErrorMessage({
        errors: {
          email: {},
        },
      });
      expect(message.startsWith('Snap! Something went wrong.')).toBe(true);
    });
  });

  describe('errorResponse middleware', function () {
    it('logs classified Error metadata without forwarding its message or stack', function () {
      const log = stubMethod(winston, 'log');

      try {
        const err = new Error('recovery token: private-token');
        errorService.errorResponse(err, {}, mockResponse('application/json'));

        const loggedError = log.mock.calls
          .map(args => ({ args }))
          .find(
            ({ args: [level, event] }) =>
              level === 'error' && event === 'API error response',
          );
        // Winston's overload omits the third metadata argument sent at runtime.
        const metadata = loggedError?.args as readonly unknown[] | undefined;
        expect(metadata?.[2]).toEqual({ name: 'Error' });
      } finally {
        log.mockRestore();
      }
    });

    it('calls next when there is no error', function (done) {
      errorService.errorResponse(null, {}, mockResponse(), function () {
        done();
      });
    });

    it('responds with JSON containing the error message', function () {
      const res = mockResponse('application/json');
      const err = new Error('Boom');
      const errWithStatus = Object.assign(err, { status: 422 });

      errorService.errorResponse(errWithStatus, {}, res);

      expect(statusCode(res)).toBe(422);
      expect(jsonBody(res).message).toBe('Boom');
    });

    it('does not include the error object outside development mode', function () {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'test';

      const res = mockResponse('application/json');
      errorService.errorResponse(new Error('Boom'), {}, res);

      process.env.NODE_ENV = originalEnv;
      expect(jsonBody(res).error).toBeUndefined();
    });

    it('answers JSON to clients that accept any type, HTML only when asked for it', async function () {
      const app = express();
      app.get('/fail', () => {
        throw Object.assign(new Error('Boom'), { status: 409 });
      });
      app.use(errorServiceModule.errorResponse);

      const anyType = await request(app).get('/fail').set('Accept', '*/*');
      expect(anyType.status).toBe(409);
      expect(anyType.type).toBe('application/json');
      expect(anyType.body).toEqual({ message: 'Boom' });
      const page = await request(app)
        .get('/fail')
        .set('Accept', 'text/html,*/*;q=0.8');
      expect(page.type).toBe('text/html');
    });

    it('sends the static error page for text/html requests', function () {
      const res = mockResponse('text/html');
      errorService.errorResponse(new Error('Boom'), {}, res);
      expect(readFileSync(sentPage(res), 'utf8')).toContain(
        '<h1>Oops! Something went wrong...</h1>',
      );
    });

    it('sends a plain message for the default content type', function () {
      const res = mockResponse();
      errorService.errorResponse(
        Object.assign(new Error('Boom'), { status: 409 }),
        {},
        res,
      );
      expect(responseBody(res)).toBe('Boom');
    });

    it('answers an unexpected error with its validation message, not its text', function () {
      const res = mockResponse('application/json');
      errorService.errorResponse(
        Object.assign(new Error('E11000 duplicate key'), {
          errors: { email: { message: 'Email is taken.' } },
        }),
        {},
        res,
      );
      expect(statusCode(res)).toBe(500);
      expect(jsonBody(res).message).toBe('Email is taken.');
    });

    it('answers an unexpected error without validation details with the default message', function () {
      const res = mockResponse('application/json');
      errorService.errorResponse(new Error('connection refused'), {}, res);
      expect(jsonBody(res).message).toMatch(/^Snap! Something went wrong\./);
    });

    it('includes the error object in development mode', function () {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';

      const res = mockResponse('application/json');
      const err = new Error('Boom');
      errorService.errorResponse(err, {}, res);

      process.env.NODE_ENV = originalEnv;

      expect(jsonBody(res).error!).toBe(err);
    });
  });

  describe('sendBadRequest', function () {
    it('falls back to the bad-request message without an error', function () {
      const res = mockResponse();
      errorService.sendBadRequest(res);
      expect(statusCode(res)).toBe(400);
      expect(jsonBody(res).message).toBe(
        errorService.getErrorMessageByKey('bad-request'),
      );
    });
  });

  describe('sendInvalidId', function () {
    it('responds with 400 and the invalid-id message', function () {
      const res = mockResponse();
      errorService.sendInvalidId(res);
      expect(statusCode(res)).toBe(400);
      expect(jsonBody(res).message).toBe('Cannot interpret id.');
    });
  });

  describe('sendNotFound', function () {
    it('responds with 404 and the not-found message', function () {
      const res = mockResponse();
      errorService.sendNotFound(res);
      expect(statusCode(res)).toBe(404);
      expect(jsonBody(res).message).toBe('Not found.');
    });
  });

  describe('sendForbidden', function () {
    it('responds with 403 and the forbidden message', function () {
      const res = mockResponse();
      errorService.sendForbidden(res);
      expect(statusCode(res)).toBe(403);
      expect(jsonBody(res).message).toBe(
        errorService.getErrorMessageByKey('forbidden'),
      );
    });
  });

  describe('sendUnprocessableEntity', function () {
    it('responds with 422 and the unprocessable-entity message', function () {
      const res = mockResponse();
      errorService.sendUnprocessableEntity(res);
      expect(statusCode(res)).toBe(422);
      expect(jsonBody(res).message).toBe('Unprocessable Entity.');
    });
  });

  describe('sendUnsupportedMediaType', function () {
    it('responds with 415 and the unsupported-media-type message', function () {
      const res = mockResponse();
      errorService.sendUnsupportedMediaType(res);
      expect(statusCode(res)).toBe(415);
      expect(jsonBody(res).message).toBe('Unsupported Media Type.');
    });
  });
});
