import express from 'express';
import request from 'supertest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import expressConfig from './../../../../config/lib/express.mts';

describe('Request middleware', function () {
  let app: import('express').Express;

  beforeEach(function () {
    app = express();
    expressConfig.initMiddleware(app);
    app.all(
      '/inspect',
      (req: import('express').Request, res: import('express').Response) => {
        res.json({ body: req.body, method: req.method });
      },
    );
    // Express identifies error middleware by its four-argument signature.
    app.use(
      (
        err: Error & { status?: number; type?: string },
        _req: import('express').Request,
        res: import('express').Response,
        next: import('express').NextFunction,
      ) => {
        void next;
        res.status(err.status || 500).json({ type: err.type });
      },
    );
  });

  it('serves the favicon with a year of caching and supports conditional GET', async function () {
    const response = await request(app)
      .get('/favicon.ico?v=1')
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
        res.on('error', done);
      })
      .expect('Content-Type', 'image/x-icon')
      .expect('Cache-Control', 'public, max-age=31536000')
      .expect(200);
    assert.deepEqual(response.body, readFileSync('public/favicon.ico'));
    const etag = response.get('ETag');
    assert.ok(etag);

    await request(app)
      .get('/favicon.ico')
      .set('If-None-Match', etag)
      .expect('Cache-Control', 'public, max-age=31536000')
      .expect(304, '');
  });

  it('returns favicon headers without a body for HEAD', async function () {
    const response = await request(app)
      .head('/favicon.ico')
      .expect('Content-Type', 'image/x-icon')
      .expect(
        'Content-Length',
        String(readFileSync('public/favicon.ico').length),
      )
      .expect('Cache-Control', 'public, max-age=31536000')
      .expect(200);
    assert.equal(response.text ?? '', '');
  });

  it('advertises the allowed favicon methods and rejects other methods', async function () {
    await request(app)
      .options('/favicon.ico')
      .expect('Allow', 'GET, HEAD, OPTIONS')
      .expect('Content-Length', '0')
      .expect(200, '');
    await request(app)
      .post('/favicon.ico')
      .expect('Allow', 'GET, HEAD, OPTIONS')
      .expect('Content-Length', '0')
      .expect(405, '');
  });

  it('matches only the exact favicon path', async function () {
    await request(app).get('/FAVICON.ICO').expect(404);
    await request(app).get('/favicon.ico/').expect(404);
  });

  it('parses JSON', async function () {
    const response = await request(app)
      .post('/inspect')
      .send({ example: 'value' })
      .expect(200);
    assert.deepEqual(response.body, {
      body: { example: 'value' },
      method: 'POST',
    });
  });
});
