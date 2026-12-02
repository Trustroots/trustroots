const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authVersion: { type: Number, required: true },
  platform: { type: String, enum: ['android', 'ios'], required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
});

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

mongoose.model('MobileMfaChallenge', schema);
