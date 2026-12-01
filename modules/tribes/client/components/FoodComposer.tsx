import React, { useState } from 'react';
import { OpenLocationCode } from 'open-location-code';
import { Button } from '@trustroots/ui/Button';
import { Input } from '@trustroots/ui/Input';
import { Textarea } from '@trustroots/ui/Textarea';
import { Select } from '@trustroots/ui/Select';
import {
  Modal,
  ModalHeader,
  ModalTitle,
  ModalBody,
} from '@trustroots/ui/Modal';
import Map from '@/modules/core/client/components/Map';
import LocationInput from '@/modules/core/client/components/LocationInput.component';
import { foodTypes } from '../services/foodsharing.client.service';
import {
  createFoodDraft,
  saveFoodDraft,
  type FoodType,
  type FoodDraft,
} from '../services/food-post.client.service';

const olc = new OpenLocationCode();
export default function FoodComposer({
  onSave,
  onClose,
}: {
  onSave: (draft: FoodDraft) => void;
  onClose: () => void;
}) {
  const [type, setType] = useState<FoodType>('popup');
  const [area, setArea] = useState('');
  const [address, setAddress] = useState('');
  const [point, setPoint] = useState<[number, number] | null>(null);
  const [pickOnMap, setPickOnMap] = useState(false);
  const [pickerView] = useState({ latitude: 20, longitude: 0, zoom: 1 });
  const [precision, setPrecision] = useState(8);
  const [error, setError] = useState('');
  const publicArea = point ? olc.encode(point[0], point[1], precision) : area;
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const draft = createFoodDraft({
        type,
        details: String(form.get('details')),
        cost: String(form.get('cost')),
        diet: String(form.get('diet')),
        area: publicArea,
        hours: Number(form.get('hours')),
      });
      saveFoodDraft(draft);
      onSave(draft);
    } catch (reason) {
      setError(
        (reason as Error)?.message ||
          'The listing could not be saved on this device.',
      );
    }
  }
  return (
    <Modal open onClose={onClose} scrollable>
      <ModalHeader closeLabel="Close">
        <ModalTitle>Share or request food</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <form className="tw:grid tw:gap-4" onSubmit={submit}>
          <div className="tw:grid tw:grid-cols-2 tw:gap-3">
            <label htmlFor="food-food-type">
              Food type
              <Select
                id="food-food-type"
                value={type}
                onChange={event => setType(event.target.value as FoodType)}
              >
                {Object.entries(foodTypes).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label htmlFor="food-cost">
              Cost
              <Select id="food-cost" name="cost">
                <option value="free">Free</option>
                <option value="donation">Pay what you can</option>
                <option value="discounted">Discounted</option>
              </Select>
            </label>
          </div>
          <label htmlFor="food-details">
            Details
            <Textarea
              id="food-details"
              name="details"
              required
              maxLength={400}
              rows={3}
              placeholder="What food is available or needed? How can someone collect it?"
            />
          </label>
          <div className="tw:grid tw:grid-cols-2 tw:gap-3">
            <label htmlFor="food-available-for">
              Available for
              <Select id="food-available-for" name="hours" defaultValue="4">
                <option value="1">1 hour</option>
                <option value="4">4 hours</option>
                <option value="24">24 hours</option>
                <option value="72">3 days</option>
                <option value="168">1 week</option>
                {type !== 'request' && type !== 'popup' && (
                  <option value="0">Ongoing place</option>
                )}
              </Select>
            </label>
            <label htmlFor="food-dietary-note">
              Dietary note
              <Select id="food-dietary-note" name="diet">
                <option value="">Unspecified</option>
                <option value="vegan">Vegan</option>
                <option value="vegetarian">Vegetarian</option>
                <option value="mixed">Mixed</option>
              </Select>
            </label>
          </div>
          <div>
            <label htmlFor="food-address">Search for a place</label>
            <LocationInput
              id="food-address"
              value={address}
              onChange={(value, feature) => {
                setAddress(value);
                const center = feature?.center;
                setPoint(
                  Array.isArray(center) && center.length === 2
                    ? [center[1], center[0]]
                    : null,
                );
                setArea('');
              }}
            />
          </div>
          <Button
            type="button"
            onClick={() => {
              if (!navigator.geolocation) {
                setError('Enter a Plus Code or search for a place.');
                return;
              }
              navigator.geolocation.getCurrentPosition(
                ({ coords }) => {
                  setPoint([coords.latitude, coords.longitude]);
                  setAddress('');
                  setError('');
                },
                () =>
                  setError(
                    'Location unavailable. Enter a Plus Code or search for a place.',
                  ),
              );
            }}
          >
            Use my location
          </Button>
          <Button
            type="button"
            aria-expanded={pickOnMap}
            onClick={() => setPickOnMap(!pickOnMap)}
          >
            Choose on map
          </Button>
          {pickOnMap && (
            <div>
              <p>
                Zoom in and select the area where the food can be collected.
              </p>
              <Map
                view={pickerView}
                style={{ height: 240 }}
                minZoom={1}
                worldBounds
                onClick={position => {
                  setPoint(position);
                  setAddress('');
                  setError('');
                }}
                pins={
                  point
                    ? [
                        {
                          key: 'selected',
                          latitude: point[0],
                          longitude: point[1],
                          children: (
                            <span
                              aria-label="Selected location"
                              className="tw:block tw:size-4 tw:rounded-full tw:border-2 tw:border-white tw:bg-brand-primary"
                            />
                          ),
                        },
                      ]
                    : []
                }
              />
            </div>
          )}
          {point && (
            <label htmlFor="food-area-size">
              Area size
              <Select
                id="food-area-size"
                value={precision}
                onChange={event => setPrecision(Number(event.target.value))}
              >
                <option value="6">Broad area</option>
                <option value="8">Neighbourhood</option>
                <option value="10">Small area</option>
              </Select>
            </label>
          )}
          <label htmlFor="food-public-plus-code">
            Public Plus Code
            <Input
              id="food-public-plus-code"
              value={publicArea}
              placeholder="8FVC9G8F+"
              required
              onChange={event => {
                setPoint(null);
                setArea(event.target.value);
              }}
            />
          </label>
          <p>
            Only this area is saved. You can publish the listing with your Nostr
            signer after saving it.
          </p>
          {error && <p role="alert">{error}</p>}
          <Button intent="primary" type="submit">
            Save on this device
          </Button>
        </form>
      </ModalBody>
    </Modal>
  );
}
