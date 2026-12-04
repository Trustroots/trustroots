import mongoose, { type Types } from 'mongoose';

export interface RelationshipRecord {
  firstMember: Types.ObjectId;
  secondMember: Types.ObjectId;
  firstMet?: boolean;
  secondMet?: boolean;
}

const member = {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'User',
  required: true,
};
const schema = new mongoose.Schema<RelationshipRecord>(
  {
    firstMember: member,
    secondMember: member,
    firstMet: Boolean,
    secondMet: Boolean,
  },
  { timestamps: true },
);

schema.index({ firstMember: 1, secondMember: 1 }, { unique: true });
schema.index({ secondMember: 1, firstMember: 1 });

mongoose.model<RelationshipRecord>('Relationship', schema);
export default schema;
