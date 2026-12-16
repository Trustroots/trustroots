import { readFileSync } from 'node:fs';
import mongooseService from './../../config/lib/mongoose.mts';
import { parseSeedArgs, readSeedNumber } from './seed-args.mts';
import { faker } from '@faker-js/faker';
import { subDays, subHours, subSeconds } from 'date-fns';
import mongoose, { type Document, type Types } from 'mongoose';
import config from './../../config/config.mts';
import './../../modules/offers/server/models/offer.server.model.mts';

interface City {
  lat: number;
  lon: number;
}

interface TribeRecord extends Document<Types.ObjectId> {
  count: number;
}

interface UserRecord extends Document<Types.ObjectId> {
  gender: string;
  firstName: string;
  lastName: string;
  displayName: string;
  provider: string;
  public: boolean;
  avatarUploaded: boolean;
  avatarSource: string;
  welcomeSequenceStep: number;
  seen: Date;
  languages: string[];
  member: { tribe: Types.ObjectId; since: number }[];
  email: string;
  roles: string[];
  password: string;
  username: string;
}

interface OfferRecord extends Document<Types.ObjectId> {
  type: string;
  status: 'yes' | 'maybe';
  description: string;
  maxGuests: number;
  user: Types.ObjectId;
  location: [number, number];
  locationFuzzy: [number, number];
}

function parseCities(value: unknown): City[] {
  if (!Array.isArray(value)) {
    throw new Error('Cities data must be an array');
  }
  const entries: unknown[] = value;
  const cities: City[] = [];
  for (const city of entries) {
    if (
      typeof city === 'object' &&
      city !== null &&
      'lat' in city &&
      typeof city.lat === 'number' &&
      'lon' in city &&
      typeof city.lon === 'number'
    ) {
      cities.push({ lat: city.lat, lon: city.lon });
    } else {
      throw new Error(
        'Cities data must contain numeric latitude and longitude',
      );
    }
  }
  return cities;
}

function parseLanguages(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Languages data must map language keys to names');
  }
  const languages: Record<string, string> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') continue;
    const language: unknown = Reflect.get(value, key);
    if (typeof language !== 'string') {
      throw new Error('Languages data must map language keys to names');
    }
    languages[key] = language;
  }
  return languages;
}

const cities = parseCities(
  JSON.parse(
    readFileSync(new URL('./data/Cities.json', import.meta.url), 'utf8'),
  ),
);
const languages = parseLanguages(
  JSON.parse(
    readFileSync(
      new URL('../../config/languages/languages.json', import.meta.url),
      'utf8',
    ),
  ),
);
const {
  operands,
  values,
  userNames: testUserNames,
} = parseSeedArgs(process.argv.slice(2), {
  description: 'Seed database with users and offers',
  positionals: ['numberOfUsers'],
  flags: {
    limit: 'Add only enough users to reach the requested count',
  },
  example: '100 --userNames admin1 admin2 admin3',
  acceptsUserNames: true,
});
const numberOfUsers = readSeedNumber(
  operands[0],
  'Number of users should be greater than 0',
  1,
);

const Offer = mongoose.model<OfferRecord>('Offer');

/**
 * Generates a random integer between 0 and max - 1 inclusively
 *
 * @param {number} max The max value to use to generate the random integer
 * @returns random integer between 0 and max - 1
 */
function random(max: number) {
  return Math.floor(Math.random() * max);
}

/**
 * Generates a random float value for locations
 *
 * @returns {float}
 */
function randomizeLocation() {
  let random = Math.random();
  if (random > 0.98) {
    random = (Math.random() - 0.5) * Math.random() * 4 - 1;
  } else {
    random = random / 10000 - 0.00005;
  }
  return parseFloat(random.toFixed(5));
}

/**
 * Prints the final summary of how many users were saved
 *
 * @param {number} countExisting
 * @param {number} countSaved
 */
function printSummary(countExisting: number, countSaved: number) {
  console.log('');
  console.log(countExisting + ' users existed in the database.');
  console.log(countSaved + ' users successfully added.');
  console.log(
    'Database now contains ' + (countExisting + countSaved) + ' users.',
  );
  console.log('');
}

async function addOffer(userID: Types.ObjectId) {
  const offer = new Offer();
  const city = cities[random(cities.length)];
  if (!city) throw new Error('Cities data must not be empty');
  const lat = city.lat + randomizeLocation();
  const lon = city.lon + randomizeLocation();
  const location: [number, number] = [lat, lon];
  offer.type = 'host';
  offer.status = faker.helpers.arrayElement(['yes', 'maybe'] as const);
  offer.description = faker.lorem.sentence();
  offer.maxGuests = random(10);
  offer.user = userID;
  offer.location = location;
  offer.locationFuzzy = location;
  await offer.save();
}

async function addUsers() {
  const Tribe = mongoose.model<TribeRecord>('Tribe');
  const User = mongoose.model<UserRecord>('User');
  const [userCount, tribes] = await Promise.all([
    User.countDocuments(),
    Tribe.find(),
  ]);
  const total = values.limit
    ? Math.max(0, numberOfUsers - userCount)
    : numberOfUsers;
  if (!total) {
    console.log(userCount + ' users already exist. No users created!');
    return;
  }
  console.log('Generating ' + total + ' users...');
  const genderPath = User.schema.path('gender');
  if (!('enumValues' in genderPath) || !Array.isArray(genderPath.enumValues)) {
    throw new Error('User gender schema must define enum values');
  }
  const genderValues = genderPath.enumValues.filter(
    (gender): gender is string => typeof gender === 'string',
  );
  // Await each password hash so a large seed cannot exhaust the KDF queue.
  for (let index = 0; index < total; index++) {
    const user = new User();
    const username = testUserNames[index];
    // Add mock data
    user.gender = faker.helpers.arrayElement(genderValues);
    const gender =
      user.gender === 'female' || user.gender === 'male'
        ? user.gender
        : undefined;
    user.firstName = faker.person.firstName(gender);
    user.lastName = faker.person.lastName();
    user.displayName = user.firstName + ' ' + user.lastName;
    user.provider = 'local';
    user.public = true;
    user.avatarUploaded = false;
    user.avatarSource = 'none';
    user.welcomeSequenceStep = 3;
    user.seen = subSeconds(
      subHours(subDays(new Date(), Math.random() * 365), Math.random() * 24),
      Math.random() * 3600,
    );
    // 0-4 random languages
    user.languages = [...Array(random(4))].map(() =>
      faker.helpers.objectKey(languages),
    );
    if (username !== undefined) {
      user.email = 'admin+' + username + '@example.com';
      user.password = 'password123';
      user.username = username;
      if (username === 'admin1' && process.env.NODE_ENV !== 'production') {
        user.roles = ['user', 'admin'];
      }
    } else {
      user.username = 'member' + user._id.toString();
      user.email = user.username + '@example.com';
      user.password = faker.internet.password();
    }
    for (const tribe of faker.helpers.arrayElements(
      tribes,
      random(tribes.length),
    )) {
      user.member.push({ tribe: tribe._id, since: Date.now() });
    }
    await user.save();
    await addOffer(user._id);
    if (username !== undefined) console.log('Created test user: ' + username);
    process.stdout.write('.');
  }

  const counts = await User.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $unwind: '$member' },
    { $group: { _id: '$member.tribe', count: { $sum: 1 } } },
  ]);
  const members = new Map(counts.map(row => [row._id.toString(), row.count]));
  if (tribes.length) {
    await Tribe.bulkWrite(
      tribes.map(tribe => ({
        updateOne: {
          filter: { _id: tribe._id },
          update: { $set: { count: members.get(tribe._id.toString()) ?? 0 } },
        },
      })),
    );
  }
  printSummary(userCount, total);
}

config.db.debug = values.debug === true;
try {
  const connection = await new Promise<mongoose.Connection>(resolve =>
    mongooseService.connect(resolve),
  );
  if (connection.readyState !== 1)
    throw new Error('Database connection failed');
  await addUsers();
} finally {
  await mongoose.disconnect();
}
