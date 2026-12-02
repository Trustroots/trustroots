import type { Collection, Document, Filter, ObjectId } from 'mongodb';
import { sendSignupReminderJob } from '../../modules/core/server/services/signup-reminder-mail.server.contract.mts';

const retentionMs = 90 * 24 * 60 * 60 * 1000;
const batchSize = 5000;
const maxTimeMS = 30_000;

type TerminalTimestamp = 'lastFinishedAt' | 'failedAt';

export async function pruneAgendaDeliveryJobs(
  jobs: Collection<Document>,
  now = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionMs);
  const idle: Filter<Document> = {
    name: { $in: ['send email', sendSignupReminderJob, 'send push message'] },
    nextRunAt: null,
    lockedAt: null,
    disabled: { $ne: true },
    type: { $ne: 'single' },
    repeatInterval: null,
    repeatAt: null,
  };
  const finished: Filter<Document> = {
    lastFinishedAt: { $lt: cutoff },
    $expr: {
      $and: [
        { $gte: ['$lastFinishedAt', { $ifNull: ['$failedAt', null] }] },
        { $gte: ['$lastFinishedAt', { $ifNull: ['$lastRunAt', null] }] },
      ],
    },
  };
  const failed: Filter<Document> = {
    failedAt: { $type: 'date', $lt: cutoff },
    $expr: {
      $and: [
        // A terminal failure can be newer than a previous successful attempt.
        { $gt: ['$failedAt', { $ifNull: ['$lastFinishedAt', null] }] },
        { $gte: ['$failedAt', { $ifNull: ['$lastRunAt', null] }] },
      ],
    },
  };

  await jobs.createIndex(
    { name: 1, nextRunAt: 1, lockedAt: 1, lastFinishedAt: 1 },
    { name: 'agenda_delivery_retention' },
  );
  await jobs.createIndex(
    { name: 1, nextRunAt: 1, lockedAt: 1, failedAt: 1 },
    {
      name: 'agenda_delivery_failure_retention',
      partialFilterExpression: { failedAt: { $type: 'date' } },
    },
  );

  async function oldest(
    filter: Filter<Document>,
    timestamp: TerminalTimestamp,
  ) {
    const candidates = await jobs
      .find<{ _id: ObjectId } & Record<TerminalTimestamp, Date>>(
        { ...idle, ...filter },
        { projection: { _id: 1, [timestamp]: 1 }, maxTimeMS },
      )
      .sort({ [timestamp]: 1 })
      .limit(batchSize)
      .toArray();
    return candidates.map(job => ({ id: job._id, date: job[timestamp] }));
  }

  const [completions, failures] = await Promise.all([
    oldest(finished, 'lastFinishedAt'),
    oldest(failed, 'failedAt'),
  ]);
  const ids = [...completions, ...failures]
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .slice(0, batchSize)
    .map(job => job.id);
  if (!ids.length) return 0;

  // A candidate can be scheduled or locked again between selection and deletion.
  const result = await jobs.deleteMany(
    { ...idle, $or: [finished, failed], _id: { $in: ids } },
    { hint: '_id_', maxTimeMS },
  );
  return result.deletedCount;
}
