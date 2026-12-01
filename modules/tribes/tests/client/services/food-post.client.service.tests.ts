import {
  finalizeEvent,
  generateSecretKey,
  type EventTemplate,
} from 'nostr-tools';
import {
  createFoodDraft,
  readFoodDrafts,
  saveFoodDraft,
  removeFoodDraft,
  publishFoodEvent,
  publishFoodDraft,
} from '@/modules/tribes/client/services/food-post.client.service';
import { nostrService } from '@/modules/core/client/services/nostr.client.service';
const input = {
  type: 'dumpster' as const,
  cost: 'free',
  diet: 'vegan',
  details: '  Spare bread\nBring a bag. ',
  area: '8fvc9g8f+',
  hours: 4,
};
afterEach(() => {
  localStorage.clear();
  delete window.nostr;
  vi.restoreAllMocks();
});
it('stores public areas and the Food Circle tags on a device-local draft', () => {
  const draft = createFoodDraft(input);
  expect(draft.content).toBe('Spare bread\nBring a bag.');
  expect(draft.tags).toEqual(
    expect.arrayContaining([
      ['title', 'Spare bread'],
      ['l', 'foodsharing', 'trustroots-circle'],
      ['l', 'dumpsterdivers', 'trustroots-circle'],
      ['l', '8FVC9G8F+', 'open-location-code'],
      ['l', '8F000000+', 'open-location-code-prefix'],
      ['l', '8', 'org.trustroots:food-circle:plus-code-precision'],
      ['t', 'food-offer'],
      ['t', 'food-vegan'],
      ['expiration', String(draft.created_at + 14400)],
    ]),
  );
  const other = createFoodDraft({
    ...input,
    type: 'fridge',
    diet: '',
    hours: 0,
  });
  expect(other.tags.some(tag => tag[0] === 'expiration')).toBe(false);
  expect(createFoodDraft({ ...input, type: 'request' }).tags).toContainEqual([
    't',
    'food-request',
  ]);
  saveFoodDraft(draft);
  saveFoodDraft(other);
  for (const [index, value] of [
    '{',
    'null',
    '{}',
    JSON.stringify({ ...draft, tags: [42] }),
    JSON.stringify({ ...draft, tags: [[42]] }),
    JSON.stringify({ ...draft, content: 42 }),
    JSON.stringify({ ...draft, tags: 42 }),
    JSON.stringify({ ...draft, id: 'wrong' }),
    JSON.stringify({ ...draft, id: '7', pubkey: 'signed' }),
  ].entries())
    localStorage.setItem('food-circle:draft:' + index, value);
  localStorage.setItem('unrelated', '{}');
  expect(readFoodDrafts()).toEqual([draft, other]);
  removeFoodDraft(draft.id);
  expect(readFoodDrafts()).toEqual([other]);
  vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null);
  expect(readFoodDrafts()).toEqual([]);
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw Error('disabled');
  });
  expect(readFoodDrafts()).toEqual([]);
  vi.restoreAllMocks();
});
it('requires details and a valid full Food Circle Plus Code', () => {
  for (const details of ['  ', 'example nsec1example'])
    expect(() => createFoodDraft({ ...input, details })).toThrow('details');
  for (const area of ['0000', '8FVC9G8F+5W2', '8FVC9G8F+5'])
    expect(() => createFoodDraft({ ...input, area })).toThrow('Plus Code');
});
it('publishes the approved signed template, retaining the draft on rejection', async () => {
  const draft = createFoodDraft(input);
  await expect(publishFoodEvent(draft)).rejects.toThrow('signer');
  const key = generateSecretKey();
  const signEvent = vi.fn(
    async (
      template: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => ({
      ...finalizeEvent({ ...template } as EventTemplate, key),
    }),
  );
  window.nostr = { signEvent };
  const publish = vi.fn().mockResolvedValue('ok');
  vi.spyOn(nostrService, 'connect').mockResolvedValue({
    publish,
  } as unknown as Awaited<ReturnType<typeof nostrService.connect>>);
  const event = await publishFoodEvent(draft);
  expect(publish).toHaveBeenCalledWith(event);
  expect(signEvent.mock.calls[0][0]).not.toHaveProperty('id');
  signEvent.mockResolvedValueOnce({
    ...structuredClone(event),
    sig: '0'.repeat(128),
  });
  await expect(publishFoodEvent(draft)).rejects.toThrow();
  signEvent.mockResolvedValueOnce({
    ...finalizeEvent({ ...draft, content: 'changed' }, key),
  });
  await expect(publishFoodEvent(draft)).rejects.toThrow('approve');
  expect(publish).toHaveBeenCalledTimes(1);
});
it('refreshes draft time and expiry when publishing an old local draft', async () => {
  const draft = createFoodDraft(input);
  draft.created_at -= 24 * 3600;
  draft.tags = draft.tags.map(([key, value, ...rest]) =>
    key === 'expiration'
      ? [key, String(Number(value) - 24 * 3600), ...rest]
      : [key, value, ...rest],
  );
  const key = generateSecretKey();
  const signEvent = vi.fn(
    async (
      template: Record<string, unknown>,
    ): Promise<Record<string, unknown>> => ({
      ...finalizeEvent(template as EventTemplate, key),
    }),
  );
  window.nostr = { signEvent };
  vi.spyOn(nostrService, 'connect').mockResolvedValue({
    publish: vi.fn().mockResolvedValue('ok'),
  } as unknown as Awaited<ReturnType<typeof nostrService.connect>>);
  const now = Math.floor(Date.now() / 1000);
  const event = await publishFoodDraft(draft);
  expect(event.created_at).toBe(now);
  expect(event.tags).toContainEqual(['expiration', String(now + 14400)]);
});
it('preserves drafts without an expiry when publication needs a signer', async () => {
  const draft = createFoodDraft({ ...input, hours: 0 });
  expect(draft.tags.some(([key]) => key === 'expiration')).toBe(false);
  await expect(publishFoodDraft(draft)).rejects.toThrow('signer');
});
it('rejects saved drafts with invalid expiry durations', async () => {
  const draft = createFoodDraft(input);
  const withExpiration = (value: string) => ({
    ...draft,
    tags: draft.tags.map(([key, current, ...rest]) =>
      key === 'expiration' ? [key, value, ...rest] : [key, current, ...rest],
    ),
  });
  await expect(
    publishFoodDraft({ ...draft, created_at: Number.NaN }),
  ).rejects.toThrow('duration is invalid');
  await expect(publishFoodDraft(withExpiration('invalid'))).rejects.toThrow(
    'duration is invalid',
  );
  await expect(
    publishFoodDraft(withExpiration(String(draft.created_at - 1))),
  ).rejects.toThrow('duration is invalid');
});
