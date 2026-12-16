import mongoose, { type Types } from 'mongoose';

type ObjectIdInput =
  | string
  | Types.ObjectId
  | { id: string | Buffer; toHexString(): string }
  | Buffer
  | Uint8Array;

function isObjectIdLike(value: object): value is {
  id: string | Buffer;
  toHexString(): string;
} {
  return (
    'id' in value &&
    (typeof value.id === 'string' || Buffer.isBuffer(value.id)) &&
    'toHexString' in value &&
    typeof value.toHexString === 'function'
  );
}

export function isValidAdminObjectId(value: unknown): value is ObjectIdInput {
  if (
    typeof value === 'string' ||
    value instanceof mongoose.Types.ObjectId ||
    Buffer.isBuffer(value) ||
    value instanceof Uint8Array
  ) {
    return mongoose.Types.ObjectId.isValid(value);
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    isObjectIdLike(value) &&
    mongoose.Types.ObjectId.isValid(value)
  );
}
