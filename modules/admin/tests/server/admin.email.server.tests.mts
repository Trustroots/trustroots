import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import winston from 'winston';
import { mailMode } from '../../../../config/config.mts';
import {
  recoverEmailJobName,
  sendEmailJobName,
} from '../../../../config/lib/mail-queue.mts';
import { queueHealth } from '../../server/controllers/admin.email.server.controller.mts';

describe('Admin email queue health', () => {
  const db = mongoose.connection.db!;
  const jobs = db.collection('agendaJobs');

  afterEach(() => restoreMocks());

  it('reports current aggregates without job data', async () => {
    const now = new Date();
    const { insertedIds } = await jobs.insertMany([
      {
        name: sendEmailJobName,
        nextRunAt: now,
        failCount: 1,
        data: { to: 'fictional@example.test', text: 'Private fixture' },
      },
      { name: recoverEmailJobName, type: 'single', lastFinishedAt: now },
    ]);

    const json = vi.fn();
    const set = vi.fn();
    try {
      await queueHealth({} as Request, { json, set } as unknown as Response);
      expect(set).toHaveBeenCalledWith('Cache-Control', 'no-store');
      expect(json).toHaveBeenCalledTimes(1);
      const snapshot = json.mock.calls[0][0];
      assert.ok(Date.parse(snapshot.capturedAt) >= now.getTime());
      assert.equal(snapshot.mailMode, mailMode);
      assert.ok(snapshot.queued >= 1);
      assert.ok(snapshot.retrying >= 1);
      assert.equal(snapshot.workerHealthy, true);
      assert.ok(!JSON.stringify(snapshot).includes('fictional@example.test'));
    } finally {
      await jobs.deleteMany({ _id: { $in: Object.values(insertedIds) } });
    }
  });

  it('returns a sanitised unavailable response without a database connection', async () => {
    overrideProperty(mongoose.connection, 'db', undefined);
    const logged = stubMethod(winston, 'log');
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });

    await queueHealth(
      {} as Request,
      {
        set: vi.fn(),
        status,
      } as unknown as Response,
    );
    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith({
      message: 'Email queue health is unavailable.',
    });
    expect(logged.mock.calls.map(args => args.slice(0, 2))).not.toContainEqual([
      'error',
      'Could not inspect email queue',
    ]);
  });

  it('returns a sanitised unavailable response when the query fails', async () => {
    stubMethod(db, 'collection').mockThrow(new Error('Private fixture'));
    const logged = stubMethod(winston, 'log');
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });

    await queueHealth(
      {} as Request,
      {
        set: vi.fn(),
        status,
      } as unknown as Response,
    );
    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith({
      message: 'Email queue health is unavailable.',
    });
    expect(logged.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      'error',
      'Could not inspect email queue',
    ]);
  });
});
