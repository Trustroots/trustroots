import mongoose from 'mongoose';

export type ObjectIdInput = Parameters<
  typeof mongoose.Types.ObjectId.isValid
>[0];

export function isValidObjectId(value: unknown): value is ObjectIdInput {
  return mongoose.Types.ObjectId.isValid(value as ObjectIdInput);
}
