import mongoose, { type Types } from 'mongoose';

interface AuditLogRecord {
  body?: Record<string, unknown>;
  date?: Date;
  ipHash?: string;
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  route?: string;
  user?: Types.ObjectId;
}

const { Schema } = mongoose;

/**
 * Audit log Schema
 *
 * Audit records written by administrative and support workflows.
 */
const AuditLogSchema = new Schema<AuditLogRecord>({
  body: {
    type: Object,
  },
  date: {
    type: Date,
    default: Date.now,
  },
  ipHash: {
    type: String,
  },
  params: {
    type: Object,
  },
  query: {
    type: Object,
  },
  route: {
    type: String,
  },
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
  },
});
export const AuditLog = mongoose.model<AuditLogRecord>(
  'AuditLog',
  AuditLogSchema,
);
