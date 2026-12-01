import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import FoodComposer from '@/modules/tribes/client/components/FoodComposer';
import { readFoodDrafts } from '@/modules/tribes/client/services/food-post.client.service';
import type { MapProps } from '@/modules/core/client/components/Map/types';
import type LocationInput from '@/modules/core/client/components/LocationInput.component';

vi.mock('@/modules/core/client/components/Map', () => ({
  default: ({ onClick, pins }: MapProps) => (
    <button type="button" onClick={() => onClick?.([47.3654, 8.5248])}>
      Map point {pins?.length}
    </button>
  ),
}));
vi.mock('@/modules/core/client/components/LocationInput.component', () => ({
  default: ({ onChange }: React.ComponentProps<typeof LocationInput>) => (
    <>
      <button type="button" onClick={() => onChange('Town')}>
        Type town
      </button>
      <button
        type="button"
        onClick={() =>
          onChange('Example town', {
            id: 'example',
            text: 'Example town',
            center: [8.5248, 47.3654],
          })
        }
      >
        Choose town
      </button>
    </>
  ),
}));
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('converts a selected place to a public Plus Code and saves only that code', () => {
  const save = vi.fn();
  render(<FoodComposer onSave={save} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('Choose on map'));
  fireEvent.click(screen.getByText('Map point 0'));
  expect(screen.getByText('Map point 1')).toBeVisible();
  fireEvent.click(screen.getByText('Type town'));
  fireEvent.click(screen.getByText('Choose town'));
  fireEvent.change(screen.getByLabelText('Area size'), {
    target: { value: '6' },
  });
  expect(screen.getByLabelText('Public Plus Code')).toHaveValue('8FVC9G00+');
  fireEvent.change(screen.getByLabelText('Food type'), {
    target: { value: 'fridge' },
  });
  fireEvent.change(screen.getByLabelText('Available for'), {
    target: { value: '0' },
  });
  fireEvent.change(screen.getByLabelText('Details'), {
    target: { value: 'Extra bread' },
  });
  fireEvent.click(screen.getByText('Save on this device'));
  expect(save).toHaveBeenCalled();
  const drafts = readFoodDrafts();
  expect(drafts).toHaveLength(1);
  expect(JSON.stringify(drafts)).not.toMatch(/Example town|47\.3654|8\.5248/);
  expect(drafts[0].tags).toContainEqual([
    'l',
    '8FVC9G00+',
    'open-location-code',
  ]);
});
it('handles device location and explains validation or storage failures', () => {
  const position = vi.fn();
  vi.stubGlobal('navigator', {
    ...navigator,
    geolocation: { getCurrentPosition: position },
  });
  render(<FoodComposer onSave={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText('Use my location'));
  act(() => position.mock.calls[0][1]());
  expect(screen.getByRole('alert')).toHaveTextContent('Location unavailable');
  act(() =>
    position.mock.calls[0][0]({
      coords: { latitude: 47.3654, longitude: 8.5248 },
    }),
  );
  expect(screen.getByLabelText('Public Plus Code')).toHaveValue('8FVC9G8F+');
  vi.stubGlobal('navigator', { ...navigator, geolocation: undefined });
  fireEvent.click(screen.getByText('Use my location'));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a Plus Code');
  fireEvent.change(screen.getByLabelText('Details'), {
    target: { value: 'Extra bread' },
  });
  fireEvent.change(screen.getByLabelText('Public Plus Code'), {
    target: { value: 'invalid' },
  });
  fireEvent.click(screen.getByText('Save on this device'));
  expect(screen.getByRole('alert')).toHaveTextContent('full Plus Code');
  fireEvent.change(screen.getByLabelText('Public Plus Code'), {
    target: { value: '8FVC9G8F+' },
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error();
  });
  fireEvent.click(screen.getByText('Save on this device'));
  expect(screen.getByRole('alert')).toHaveTextContent('could not be saved');
});
