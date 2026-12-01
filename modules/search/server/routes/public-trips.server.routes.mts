import type { Express, Request } from 'express';
import { isObjectIdOrHexString, type Types } from 'mongoose';
import timeZoneAt from 'tz-lookup';
import Trip from '../models/public-trip.server.model.mts';

type Member = {
  _id: Types.ObjectId;
  blocked: Types.ObjectId[];
  public: boolean;
};
function viewer(req: Request) {
  return (req as Request & { user: Member }).user;
}
function date(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
function place(value: unknown): value is string {
  return typeof value === 'string' && /^place\.[\w-]{1,128}$/.test(value);
}
async function visible(member: Member, filter: Record<string, unknown>) {
  const trips = await Trip.find({
    ...filter,
    user: { $nin: member.blocked },
    $expr: {
      $gte: [
        '$departure',
        {
          $dateToString: {
            date: '$$NOW',
            format: '%Y-%m-%d',
            timezone: '$zone',
          },
        },
      ],
    },
  })
    .sort({ arrival: 1, _id: 1 })
    .populate<{
      user: {
        _id: Types.ObjectId;
        username: string;
        displayName?: string;
      } | null;
    }>({
      path: 'user',
      select: 'username displayName',
      match: {
        public: true,
        roles: { $nin: ['suspended', 'shadowban'] },
        blocked: { $ne: member._id },
      },
    })
    .lean();
  return trips.flatMap(({ _id, arrival, departure, destination, user }) =>
    user
      ? [
          {
            _id,
            arrival,
            departure,
            destination,
            own: user._id.equals(member._id),
            user: { username: user.username, displayName: user.displayName },
          },
        ]
      : [],
  );
}
export default function register(app: Express) {
  app.use('/api/public-trips', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!viewer(req)) {
      res.sendStatus(401);
      return;
    }
    if (!viewer(req).public) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  app.get('/api/public-trips', async (req, res) => {
    const { placeId, from, until } = req.query;
    if (
      !place(placeId) ||
      (from !== undefined && !date(from)) ||
      (until !== undefined && !date(until)) ||
      (from && until && from > until)
    ) {
      res.sendStatus(400);
      return;
    }
    res.json(
      await visible(viewer(req), {
        placeId,
        ...(from && { departure: { $gte: from } }),
        ...(until && { arrival: { $lte: until } }),
      }),
    );
  });
  app.post('/api/public-trips', async (req, res) => {
    const { placeId, destination, arrival, departure, lat, lng } =
      req.body ?? {};
    if (
      !place(placeId) ||
      typeof destination !== 'string' ||
      !destination.trim() ||
      destination.length > 200 ||
      !date(arrival) ||
      !date(departure) ||
      arrival > departure ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > 90 ||
      !Number.isFinite(lng) ||
      Math.abs(lng) > 180
    ) {
      res.sendStatus(400);
      return;
    }
    const zone = timeZoneAt(lat, lng);
    if (
      departure <
      new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date())
    ) {
      res.sendStatus(400);
      return;
    }
    const trip = await Trip.findOneAndUpdate(
      { user: viewer(req)._id, placeId, arrival, departure },
      { $setOnInsert: { destination: destination.trim(), zone } },
      { upsert: true, returnDocument: 'after' },
    );
    res.status(201).json({ _id: trip._id });
  });
  app.get('/api/public-trips/:id', async (req, res) => {
    const id = req.params.id;
    const trips = isObjectIdOrHexString(id)
      ? await visible(viewer(req), { _id: id })
      : [];
    if (!trips.length) {
      res.sendStatus(404);
      return;
    }
    res.json(trips[0]);
  });
  app.delete('/api/public-trips/:id', async (req, res) => {
    if (!isObjectIdOrHexString(req.params.id)) {
      res.sendStatus(404);
      return;
    }
    const result = await Trip.deleteOne({
      _id: req.params.id as string,
      user: viewer(req)._id,
    });
    res.sendStatus(result.deletedCount ? 204 : 404);
  });
}
