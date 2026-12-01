import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  placeId: { type: String, required: true },
  destination: { type: String, required: true },
  arrival: { type: String, required: true },
  departure: { type: String, required: true },
  zone: { type: String, required: true },
});
schema.index({ placeId: 1, departure: 1, arrival: 1 });
schema.index(
  { user: 1, placeId: 1, arrival: 1, departure: 1 },
  { unique: true },
);
export default mongoose.model('PublicTrip', schema);
