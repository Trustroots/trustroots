import type { Event } from 'nostr-tools';
import { OpenLocationCode } from 'open-location-code';
import type { CircleLocation } from '../components/CircleLocationMap';

export const foodTypes = {
  popup: 'Food pop-up',
  fridge: 'Community fridge',
  dumpster: 'Dumpster spot',
  restaurant: 'Restaurant or café',
  request: 'Food wanted',
};
const olc = new OpenLocationCode();

function foodType(
  tags: string[][],
  declared: string | undefined,
): keyof typeof foodTypes {
  if (declared && Object.keys(foodTypes).includes(declared))
    return declared as keyof typeof foodTypes;
  if (tags.some(([key, value]) => key === 't' && value === 'food-request'))
    return 'request';
  if (
    tags.some(
      ([key, value, ns]) =>
        key === 'l' && value === 'dumpsterdivers' && ns === 'trustroots-circle',
    )
  )
    return 'dumpster';
  return 'popup';
}

export function foodLocation(
  event: Pick<Event, 'id' | 'pubkey' | 'tags' | 'content' | 'kind'>,
) {
  const label = (namespace: string) =>
    event.tags.find(tag => tag[0] === 'l' && tag[2] === namespace)?.[1];
  const food = event.tags.some(
    ([key, value, namespace]) =>
      value === 'foodsharing' &&
      (key === 't' || (key === 'l' && namespace === 'trustroots-circle')),
  );
  const code = label('open-location-code');
  const content = event.content.trim();
  if (event.kind !== 30397 || !food || !code || !content) return [];
  const expiration = event.tags.find(tag => tag[0] === 'expiration');
  const expiresAt = expiration ? Number(expiration[1]) * 1000 : Infinity;
  if (expiration && !Number.isFinite(new Date(expiresAt).getTime())) return [];
  try {
    const area = olc.decode(code);
    const title =
      event.tags.find(tag => tag[0] === 'title')?.[1] || content.split('\n')[0];
    const description = content.startsWith(title)
      ? content.slice(title.length).trim()
      : content;
    const declaredType = label('org.trustroots:food-circle:type');
    const type = foodType(event.tags, declaredType);
    const cost = label('org.trustroots:food-circle:cost') || 'free';
    const diet = event.tags.find(
      ([key, value]) =>
        key === 't' &&
        ['food-vegan', 'food-vegetarian', 'food-mixed'].includes(value),
    )?.[1];
    const location = {
      id: event.id,
      name: title,
      latitude: area.latitudeCenter,
      longitude: area.longitudeCenter,
      details: description ? [description] : [],
      facts: [
        { label: 'Approximate area', value: code },
        { label: 'Listing type', value: foodTypes[type] },
        { label: 'Cost', value: cost },
        ...(diet ? [{ label: 'Dietary note', value: diet.slice(5) }] : []),
        {
          label: 'Availability',
          value: expiration
            ? 'Until ' +
              new Date(expiresAt).toISOString().slice(0, 16).replace('T', ' ') +
              ' UTC'
            : 'Ongoing',
        },
      ],
    } satisfies CircleLocation;
    return [{ location, type, cost, expiresAt, pubkey: event.pubkey }];
  } catch {
    // Short or invalid Plus Codes cannot identify a public area on their own.
    return [];
  }
}
