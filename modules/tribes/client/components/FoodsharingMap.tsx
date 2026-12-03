import React, { useEffect, useMemo, useState } from 'react';
import { useVisibleFoodAuthors } from '../hooks/useVisibleFoodAuthors';
import FoodConversation, { type FoodThread } from './FoodConversation';
import { Button } from '@trustroots/ui/Button';
import type { Event } from 'nostr-tools';
import FoodComposer from './FoodComposer';
import {
  readFoodDrafts,
  removeFoodDraft,
  publishFoodDraft,
  type FoodDraft,
} from '../services/food-post.client.service';
import { Select } from '@trustroots/ui/Select';
import {
  foodLocation,
  foodTypes,
} from '../services/foodsharing.client.service';
import { useTranslation } from 'react-i18next';
import { nostrService } from '@/modules/core/client/services/nostr.client.service';
import { useCircleMapEvents } from '../hooks/useCircleMapEvents';
import CircleLocationMap from './CircleLocationMap';

const filters = [
  { kinds: [30397], '#l': ['foodsharing'], limit: 250 },
  { kinds: [30397], '#t': ['foodsharing'], limit: 250 },
];
export default function FoodsharingMap() {
  const { t } = useTranslation('circles');
  const { events, state } = useCircleMapEvents(nostrService, filters);
  const [thread, setThread] = useState<FoodThread | null>(null);
  const [composer, setComposer] = useState(false);
  const [drafts, setDrafts] = useState(readFoodDrafts);
  const [published, setPublished] = useState<Event[]>([]);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const refresh = () => setDrafts(readFoodDrafts());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const listings = useMemo(
    () =>
      [
        ...events,
        ...published.filter(
          note => !events.some(event => event.id === note.id),
        ),
        ...drafts,
      ].flatMap(foodLocation),
    [events, published, drafts],
  );
  async function publish(draft: FoodDraft) {
    setPublishing(draft.id);
    try {
      const signed = await publishFoodDraft(draft);
      setPublished(current => [...current, signed]);
      removeFoodDraft(draft.id);
      setDrafts(readFoodDrafts());
      setNotice('Published to Food Circle.');
    } catch {
      setNotice(
        'Publication was unsuccessful. Your listing is saved on this device. Connect a Nostr signer and try again.',
      );
    } finally {
      setPublishing(null);
    }
  }
  const visible = useVisibleFoodAuthors(listings);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const nextExpiry = listings.reduce(
      (next, item) =>
        item.expiresAt > now ? Math.min(next, item.expiresAt) : next,
      Infinity,
    );
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(nextExpiry - Date.now(), 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [listings, now]);
  const [type, setType] = useState('');
  const [freeOnly, setFreeOnly] = useState(true);
  const activeListings = useMemo(
    () =>
      listings.filter(
        item =>
          (item.expiresAt > now ||
            drafts.some(draft => draft.id === item.location.id)) &&
          (!item.pubkey || visible?.includes(item.pubkey.toLowerCase())) &&
          (!type || type === item.type) &&
          (!freeOnly || item.cost === 'free'),
      ),
    [listings, now, visible, type, freeOnly],
  );
  return (
    <div className="tw:page-container tw:py-6">
      <a href="/circles/foodsharing">{t('Foodsharing circle')}</a>
      <h1 className="font-brand-regular">{t('Food Circle')}</h1>
      <div className="tw:mb-4 tw:flex tw:flex-wrap tw:items-center tw:gap-3">
        <Button intent="primary" onClick={() => setComposer(true)}>
          {t('Share or request food')}
        </Button>
        <Button onClick={() => setThread({ kind: 'circle' })}>
          Foodsharing chat
        </Button>
        <span role="status">{notice}</span>
      </div>
      {thread && (
        <FoodConversation thread={thread} onClose={() => setThread(null)} />
      )}
      {composer && (
        <FoodComposer
          onClose={() => setComposer(false)}
          onSave={() => {
            setComposer(false);
            setDrafts(readFoodDrafts());
            setType('');
            setFreeOnly(false);
            setNotice(
              'Listing saved on this device. Publish it to share with others.',
            );
          }}
        />
      )}
      <CircleLocationMap
        title={t('Share surplus food')}
        description={t(
          'Offer food that would otherwise go to waste, request a meal or find a community fridge. Markers show approximate areas.',
        )}
        mapLabel={t('Map of food offers, requests and food places')}
        locations={activeListings.map(({ location }) => ({
          ...location,
          facts: location.facts.slice(0, 1),
        }))}
        state={state === 'ready' && !visible ? 'loading' : state}
        loadingText={t('Loading food listings…')}
        emptyText={t('No active food listings match these filters.')}
        errorText={t('The food listings could not be loaded.')}
        countLabel={
          activeListings.length === 1
            ? t('active food listing')
            : t('active food listings')
        }
        controls={
          <div className="tw:mb-3 tw:flex tw:flex-wrap tw:items-center tw:gap-3">
            <label>
              {t('Food type')}{' '}
              <Select
                value={type}
                onChange={event => setType(event.target.value)}
              >
                <option value="">{t('All types')}</option>
                {Object.entries(foodTypes).map(([key, name]) => (
                  <option key={key} value={key}>
                    {t(name)}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={freeOnly}
                onChange={event => setFreeOnly(event.target.checked)}
              />{' '}
              {t('Free food only')}
            </label>
          </div>
        }
      >
        {activeListings.length > 0 && (
          <section className="tw:mt-5" aria-label="Food listings">
            <h3>{t('Food listings')}</h3>
            <ul className="tw:m-0 tw:grid tw:list-none tw:gap-3 tw:p-0 tw:md:grid-cols-2">
              {activeListings.map(({ location, pubkey }) => {
                const draft = drafts.find(item => item.id === location.id);
                return (
                  <li
                    key={location.id}
                    className="tw:grid tw:content-start tw:gap-1 tw:rounded-md tw:border tw:border-solid tw:border-(--tr-control-border) tw:p-3"
                  >
                    <strong>{location.name}</strong>
                    {location.details.map(detail => (
                      <p className="tw:m-0" key={detail}>
                        {detail}
                      </p>
                    ))}
                    <small>
                      {location.facts.map(fact => fact.value).join(' · ')}
                    </small>
                    {!draft && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setThread({
                            kind: 'listing',
                            id: location.id,
                            pubkey,
                            title: location.name,
                          });
                        }}
                      >
                        Listing conversation
                      </Button>
                    )}
                    {draft && (
                      <div className="tw:my-2 tw:flex tw:items-center tw:gap-2">
                        <small>{t('Only on this device')}</small>
                        <Button
                          size="sm"
                          disabled={publishing !== null}
                          onClick={() => void publish(draft)}
                        >
                          {t('Publish to Food Circle')}
                        </Button>
                        <Button
                          size="sm"
                          disabled={publishing !== null}
                          onClick={() => {
                            removeFoodDraft(draft.id);
                            setDrafts(readFoodDrafts());
                          }}
                        >
                          {t('Remove draft')}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </CircleLocationMap>
    </div>
  );
}
