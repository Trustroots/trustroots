import { promisify } from 'node:util';
import mongoose from 'mongoose';
import type { SparkPostBatch } from '../models/sparkpost-batch.server.model.mts';

type EventCallback = (error?: Error | null) => void;
type SparkpostEvent = { msys?: Record<string, Record<string, unknown>> };

export interface BatchProcessor {
  processUnsubscribe(event: SparkpostEvent, callback: EventCallback): void;
  processAndSendMetrics(event: SparkpostEvent, callback: EventCallback): void;
}

export async function processBatch(
  batchId: string | undefined,
  events: SparkpostEvent[],
  processor: BatchProcessor,
) {
  const Batch = batchId
    ? mongoose.model<SparkPostBatch>('SparkPostBatch')
    : undefined;
  if (Batch && (await Batch.exists({ _id: batchId }))) return;

  // A failure anywhere in the batch must leave every metric for the retry.
  const unsubscribe = promisify(processor.processUnsubscribe);
  await Promise.all(events.map(event => unsubscribe(event)));

  if (Batch) {
    // Two workers can both finish the idempotent opt-outs. Only the worker
    // that inserts the unique batch ID may submit the metrics.
    const result = await Batch.updateOne(
      { _id: batchId },
      { $setOnInsert: { completedAt: new Date() } },
      { upsert: true },
    );
    if (!result.upsertedCount) return;
  }

  // Metrics are best effort after consent has been saved.
  const sendMetrics = promisify(processor.processAndSendMetrics);
  await Promise.allSettled(events.map(event => sendMetrics(event)));
}
