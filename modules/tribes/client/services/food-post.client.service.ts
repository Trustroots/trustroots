import { OpenLocationCode } from 'open-location-code';
import {
  getEventHash,
  verifyEvent,
  type Event,
  type EventTemplate,
} from 'nostr-tools';
import { nostrService } from '@/modules/core/client/services/nostr.client.service';
import { foodTypes } from './foodsharing.client.service';

const olc = new OpenLocationCode();
const storagePrefix = 'food-circle:draft:';
export type FoodType = keyof typeof foodTypes;
export type FoodDraft = EventTemplate & { id: string; pubkey: '' };

export function createFoodDraft(input: {
  type: FoodType;
  cost: string;
  diet: string;
  details: string;
  area: string;
  hours: number;
}): FoodDraft {
  const content = input.details.trim();
  if (!content || /\bnsec1[0-9a-z]+/i.test(content)) {
    throw new Error('Enter listing details without private keys.');
  }
  const code = input.area.trim().toUpperCase();
  try {
    olc.decode(code);
    if (code.length > 11 || code.length === 10) throw new Error();
  } catch {
    throw new Error('Choose a location or enter a full Plus Code.');
  }
  const id = crypto.randomUUID();
  const created_at = Math.floor(Date.now() / 1000);
  const title = content.split('\n')[0].slice(0, 80);
  const labels = (namespace: string, ...values: string[]) => [
    ['L', namespace],
    ...values.map(value => ['l', value, namespace]),
  ];
  const prefixes = new Set(
    [2, 4, 6, 8].map(n => code.slice(0, n).padEnd(8, '0') + '+'),
  );
  const tags = [
    ['d', id],
    ['title', title],
    ['client', 'trustroots-food-circle'],
    ...labels(
      'trustroots-circle',
      'foodsharing',
      ...(input.type === 'dumpster' ? ['dumpsterdivers'] : []),
    ),
    ...labels('open-location-code', code),
    ...labels('open-location-code-prefix', ...prefixes),
    ...labels('org.trustroots:food-circle:type', input.type),
    ...labels('org.trustroots:food-circle:cost', input.cost),
    ...labels(
      'org.trustroots:food-circle:plus-code-precision',
      String(code.replace(/[+0]/g, '').length),
    ),
    ['t', 'foodsharing'],
    ['t', input.type === 'request' ? 'food-request' : 'food-offer'],
    ['t', 'food-' + input.type],
  ];
  if (input.diet) tags.push(['t', 'food-' + input.diet]);
  if (input.hours)
    tags.push(['expiration', String(created_at + input.hours * 3600)]);
  return { id, pubkey: '', kind: 30397, created_at, content, tags };
}

export function readFoodDrafts(): FoodDraft[] {
  try {
    return Object.keys(localStorage)
      .filter(key => key.startsWith(storagePrefix))
      .flatMap(key => {
        try {
          const value = JSON.parse(localStorage.getItem(key) || 'null');
          return value?.kind === 30397 &&
            typeof value.content === 'string' &&
            Array.isArray(value.tags) &&
            value.tags.every(
              (tag: unknown) =>
                Array.isArray(tag) &&
                tag.every(item => typeof item === 'string'),
            ) &&
            key === storagePrefix + value.id &&
            value.pubkey === ''
            ? [value]
            : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

export function saveFoodDraft(draft: FoodDraft) {
  localStorage.setItem(storagePrefix + draft.id, JSON.stringify(draft));
}

export function removeFoodDraft(id: string) {
  localStorage.removeItem(storagePrefix + id);
}

export async function publishFoodDraft(draft: FoodDraft): Promise<Event> {
  const created_at = Math.floor(Date.now() / 1000);
  const tags = draft.tags.filter(([key]) => key !== 'expiration');
  const expiration = draft.tags.find(([key]) => key === 'expiration');
  if (expiration) {
    const savedAt = Number(draft.created_at);
    const duration = Number(expiration[1]) - savedAt;
    if (
      !Number.isSafeInteger(savedAt) ||
      !Number.isSafeInteger(duration) ||
      duration <= 0
    ) {
      throw new Error('The saved listing duration is invalid.');
    }
    tags.push(['expiration', String(created_at + duration)]);
  }
  return publishFoodEvent({ ...draft, created_at, tags });
}

export async function publishFoodEvent({
  kind,
  created_at,
  content,
  tags,
}: EventTemplate): Promise<Event> {
  const signer = window.nostr;
  if (!signer?.signEvent)
    throw new Error('Connect a Nostr browser signer to publish.');
  const template = { kind, created_at, content, tags };
  const signed = (await signer.signEvent(
    structuredClone(template),
  )) as unknown as Event;
  if (
    !verifyEvent(signed) ||
    getEventHash({ ...template, pubkey: signed.pubkey }) !== signed.id
  ) {
    throw new Error('The signer did not approve this post.');
  }
  const relay = await nostrService.connect();
  await relay.publish(signed);
  return signed;
}
