import mongoose, { type Types } from 'mongoose';

export interface ConversationMetRecord {
  user: Types.ObjectId;
  otherUser: Types.ObjectId;
  metInRealLife: boolean;
  created?: Date;
  updated?: Date;
}

const ConversationMetSchema = new mongoose.Schema<ConversationMetRecord>(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    otherUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    metInRealLife: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  { timestamps: true },
);

ConversationMetSchema.index({ user: 1, otherUser: 1 }, { unique: true });

mongoose.model<ConversationMetRecord>('ConversationMet', ConversationMetSchema);

export default ConversationMetSchema;
