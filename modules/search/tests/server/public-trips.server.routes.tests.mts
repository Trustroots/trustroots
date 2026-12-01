import express from 'express';
import request from 'supertest';
import mongoose from 'mongoose';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import Trip from '../../server/models/public-trip.server.model.mts';
import register from '../../server/routes/public-trips.server.routes.mts';

const app = express();
app.use(express.json());
const traveller = {
  _id: new mongoose.Types.ObjectId(),
  public: true,
  blocked: [] as mongoose.Types.ObjectId[],
};
const host = {
  _id: new mongoose.Types.ObjectId(),
  public: true,
  blocked: [] as mongoose.Types.ObjectId[],
};
let current: typeof host | undefined;
app.use((req, _res, next) => {
  Object.assign(req, { user: current });
  next();
});
register(app);
const api = request(app);
const path = '/api/public-trips';
const year = new Date().getUTCFullYear() + 1;
const visit = {
  placeId: 'place.sample',
  destination: 'Example Bay',
  lat: 41,
  lng: -8,
  arrival: year + '-04-12',
  departure: year + '-04-16',
};
const users = mongoose.connection.collection('users');
describe('public visits', () => {
  beforeEach(async () => {
    current = traveller;
    await users.insertOne({
      _id: traveller._id,
      username: 'example-visitor',
      public: true,
      blocked: [],
    });
  });
  afterEach(async () => {
    await Trip.deleteMany({ user: traveller._id });
    await users.deleteOne({ _id: traveller._id });
    host.blocked = [];
  });
  it('shows only overlapping visits and allows the owner to withdraw', async () => {
    const { body } = await api.post(path).send(visit).expect(201);
    expect((await api.post(path).send(visit).expect(201)).body._id).toBe(
      body._id,
    );
    const link = path + '/' + body._id;
    expect((await api.get(link).expect(200)).body.own).toBe(true);
    current = host;
    for (const day of [visit.arrival, visit.departure]) {
      const result = await api
        .get(path)
        .query({ placeId: visit.placeId, from: day, until: day })
        .expect(200);
      expect(result.body).toEqual([
        {
          _id: body._id,
          destination: visit.destination,
          arrival: visit.arrival,
          departure: visit.departure,
          user: { username: 'example-visitor' },
          own: false,
        },
      ]);
    }
    for (const filters of [
      { from: year + '-04-17' },
      { until: year + '-04-11' },
      { placeId: 'place.other' },
    ]) {
      expect(
        (await api.get(path).query({ placeId: visit.placeId, ...filters }))
          .body,
      ).toEqual([]);
    }
    await api.delete(link).expect(404);
    current = traveller;
    await api.delete(link).expect(204);
    await api.get(link).expect(404);
  });
  it('hides discovery and direct reads after a block in either direction or local expiry', async () => {
    const { body } = await api.post(path).send(visit).expect(201);
    const link = path + '/' + body._id;
    current = host;
    async function hidden() {
      expect(
        (await api.get(path).query({ placeId: visit.placeId })).body,
      ).toEqual([]);
      await api.get(link).expect(404);
    }
    host.blocked = [traveller._id];
    await hidden();
    host.blocked = [];
    await users.updateOne(
      { _id: traveller._id },
      { $set: { blocked: [host._id] } },
    );
    await hidden();
    await users.updateOne({ _id: traveller._id }, { $set: { blocked: [] } });
    for (const roles of [['suspended'], ['shadowban']]) {
      await users.updateOne({ _id: traveller._id }, { $set: { roles } });
      await hidden();
    }
    await users.updateOne(
      { _id: traveller._id },
      { $set: { roles: [], public: false } },
    );
    await hidden();
    await users.updateOne({ _id: traveller._id }, { $set: { public: true } });
    const day = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Pacific/Kiritimati',
    }).format(new Date());
    await Trip.updateOne(
      { _id: body._id },
      { arrival: day, departure: day, zone: 'Pacific/Kiritimati' },
    );
    await api.get(link).expect(200);
    await Trip.updateOne({ _id: body._id }, { departure: '2000-01-01' });
    await hidden();
  });
  it('rejects invalid publication, filters and inaccessible links', async () => {
    for (const input of [
      { placeId: 'invalid' },
      { destination: 42 },
      { destination: ' ' },
      { destination: 'x'.repeat(201) },
      { arrival: year + '-02-30' },
      { departure: 'invalid' },
      { departure: year + '-01-01' },
      { lat: '42' },
      { lat: -91 },
      { lng: '0' },
      { lng: 181 },
      { arrival: '2000-01-01', departure: '2000-01-01' },
    ]) {
      await api
        .post(path)
        .send({ ...visit, ...input })
        .expect(400);
    }
    await api.post(path).expect(400);
    for (const filters of [
      { placeId: 'invalid' },
      { from: 'invalid' },
      { until: 'invalid' },
      { from: visit.departure, until: visit.arrival },
    ]) {
      await api
        .get(path)
        .query({ placeId: visit.placeId, ...filters })
        .expect(400);
    }
    await api.get(path + '/bad').expect(404);
    await api.delete(path + '/bad').expect(404);
    current = { ...host, public: false };
    await api.get(path).expect(403);
    current = undefined;
    await api.get(path + '/sample').expect(401);
    await api.post(path).send(visit).expect(401);
  });
});
