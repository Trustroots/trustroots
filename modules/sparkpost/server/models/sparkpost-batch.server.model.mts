import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    completedAt: { type: Date, required: true },
  },
  { versionKey: false },
);

// Keep only the batch ID and completion time, beyond the eight-hour retry window.
schema.index({ completedAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export type SparkPostBatch = mongoose.InferSchemaType<typeof schema>;
mongoose.model('SparkPostBatch', schema);
