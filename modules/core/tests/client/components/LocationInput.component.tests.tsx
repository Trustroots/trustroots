import React, { type ComponentProps } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import axios from 'axios';
import LocationInput from '@/modules/core/client/components/LocationInput.component';
import { useSettings } from '@trustroots/core/app-context';

type LocationInputProps = ComponentProps<typeof LocationInput>;
type LocationChange = LocationInputProps['onChange'];
type GeocodingFeature = NonNullable<Parameters<LocationChange>[1]>;

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

vi.mock('@trustroots/core/app-context', () => ({
  useSettings: vi.fn(() => ({
    mapbox: { publicKey: 'pk.test-mapbox-token' },
  })),
}));

const axiosGetMock = vi.mocked(axios.get);
const useSettingsMock = vi.mocked(useSettings);

describe('<LocationInput />', () => {
  const onChange = vi.fn<(...args: Parameters<LocationChange>) => void>();

  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsMock.mockReturnValue({
      mapbox: { publicKey: 'pk.test-mapbox-token' },
    });
    axiosGetMock.mockResolvedValue({ status: 200, data: { features: [] } });
  });

  it('renders with the provided value and placeholder', () => {
    renderWithQueries(
      <LocationInput
        id="location-input"
        onChange={onChange}
        placeholder="Where are you?"
        value="Helsinki"
      />,
    );

    expect(screen.getByPlaceholderText('Where are you?')).toHaveValue(
      'Helsinki',
    );
  });

  it('notifies the parent when the query changes', () => {
    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Ber' },
    });

    expect(onChange).toHaveBeenCalledWith('Ber');
  });

  it('loads suggestions when the input is focused and typed into', async () => {
    axiosGetMock.mockResolvedValue({
      status: 200,
      data: {
        features: [
          {
            id: 'place.1',
            text: 'Berlin',
            place_name: 'Berlin, Germany',
            context: [{ id: 'country.1', text: 'Germany' }],
          },
        ],
      },
    });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Berlin' },
    });

    expect(
      await screen.findByRole('button', { name: 'Berlin, Germany' }),
    ).toBeInTheDocument();
    expect(axiosGetMock).toHaveBeenCalledWith(
      expect.stringContaining('mapbox.places/Berlin.json'),
      expect.objectContaining({
        params: expect.objectContaining({ language: 'en' }),
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('selects a suggestion and closes the list', async () => {
    const feature = {
      id: 'place.2',
      text: 'Alderhaven',
      context: [{ id: 'country.2', text: 'Japan' }],
    };
    axiosGetMock
      .mockResolvedValueOnce({ status: 200, data: { features: [feature] } })
      .mockResolvedValueOnce({
        status: 200,
        data: { features: [{ ...feature, text: 'アルダーヘイヴン' }] },
      });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Alderhaven' },
    });

    fireEvent.mouseDown(
      await screen.findByRole('button', {
        name: 'Alderhaven, Japan (アルダーヘイヴン)',
      }),
    );

    expect(onChange).toHaveBeenCalledWith(
      'Alderhaven, Japan',
      expect.objectContaining({
        id: 'place.2',
        trTitle: 'Alderhaven, Japan',
      }),
    );
    expect(screen.getByRole('textbox')).toHaveValue('Alderhaven, Japan');
    const signal = axiosGetMock.mock.calls[0]?.[1]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(axiosGetMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('mapbox.places/Alderhaven.json'),
      expect.objectContaining({ signal }),
    );
  });

  it('uses the full place name for US locations', async () => {
    axiosGetMock.mockResolvedValue({
      status: 200,
      data: {
        features: [
          {
            id: 'place.3',
            text: 'Austin',
            place_name: 'Austin, Texas, United States',
            context: [
              { id: 'place.3', text: 'Austin' },
              {
                id: 'country.3',
                text: 'United States',
                short_code: 'us',
              },
            ],
          },
        ],
      },
    });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Austin' },
    });

    expect(
      await screen.findByRole('button', {
        name: 'Austin, Texas, United States',
      }),
    ).toBeInTheDocument();
  });

  it('does not fetch suggestions for very short queries', async () => {
    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="A" />,
    );

    fireEvent.focus(screen.getByRole('textbox'));

    await waitFor(() => {
      expect(axios.get).not.toHaveBeenCalled();
    });
  });

  it('limits location types when requested', async () => {
    renderWithQueries(
      <LocationInput
        id="location-input"
        limitLocationTypes
        onChange={onChange}
        value=""
      />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Oslo' },
    });

    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledWith(
        expect.stringContaining('mapbox.places/Oslo.json'),
        expect.objectContaining({
          params: expect.objectContaining({
            types: 'country,region,place,locality,neighborhood',
          }),
          signal: expect.any(AbortSignal),
        }),
      );
    });
  });

  it('syncs the local query when the value prop changes', () => {
    const { rerender } = renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="First" />,
    );

    rerender(
      <LocationInput id="location-input" onChange={onChange} value="Second" />,
    );

    expect(screen.getByRole('textbox')).toHaveValue('Second');
  });

  it('returns no suggestions when mapbox is not configured', async () => {
    useSettingsMock.mockReturnValue({ mapbox: {} });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="Test" />,
    );

    fireEvent.focus(screen.getByRole('textbox'));

    await waitFor(() => {
      expect(axiosGetMock).not.toHaveBeenCalled();
    });
  });

  it('builds titles from place context items', async () => {
    axiosGetMock.mockResolvedValue({
      status: 200,
      data: {
        features: [
          {
            id: 'place.4',
            text: 'Lyon',
            place_name: 'Lyon, France',
            context: [
              { id: 'place.4', text: 'Rhône' },
              { id: 'country.4', text: 'France' },
            ],
          },
        ],
      },
    });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Lyon' },
    });

    expect(
      await screen.findByRole('button', { name: 'Lyon, Rhône, France' }),
    ).toBeInTheDocument();
  });

  it('falls back to place_name when a feature has no short text', async () => {
    axiosGetMock.mockResolvedValue({
      status: 200,
      data: {
        features: [
          {
            id: 'place.5',
            place_name: 'Springfield, Illinois, United States',
          },
        ],
      },
    });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Spring' },
    });

    expect(
      await screen.findByRole('button', {
        name: 'Springfield, Illinois, United States',
      }),
    ).toBeInTheDocument();
  });

  it('handles non-US and empty location contexts', async () => {
    axiosGetMock.mockResolvedValue({
      status: 200,
      data: {
        features: [
          {
            id: 'place.7',
            text: 'Madrid',
            place_name: 'Madrid, Spain',
            context: [{ id: 'country.7', text: 'Spain', short_code: 'es' }],
          },
          { id: 'place.8', text: 'Unknown', context: [] },
          {
            id: 'place.9',
            text: 'Bergen',
            context: [{ id: 'region.9', text: 'Vestland' }],
          },
        ],
      },
    });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Madrid' },
    });

    expect(
      await screen.findByRole('button', { name: 'Madrid, Spain' }),
    ).toBeVisible();
  });

  it('handles missing feature lists, default values, and late suggestions', async () => {
    axiosGetMock.mockResolvedValueOnce({ status: 200, data: {} });
    const firstRender = renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} />,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Oslo' },
    });
    await waitFor(() => expect(axiosGetMock).toHaveBeenCalled());
    expect(screen.getByRole('textbox')).toHaveValue('Oslo');
    firstRender.unmount();

    let resolveSuggestions!: (response: {
      status: number;
      data: { features: GeocodingFeature[] };
    }) => void;
    axiosGetMock.mockReturnValue(
      new Promise(resolve => {
        resolveSuggestions = resolve;
      }),
    );
    const secondRender = renderWithQueries(
      <LocationInput id="second-location-input" onChange={onChange} />,
    );
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Paris' },
    });
    secondRender.unmount();
    resolveSuggestions({ status: 200, data: { features: [] } });

    await new Promise(resolve => setTimeout(resolve, 0));
  });

  it('closes suggestions after the input loses focus', async () => {
    axiosGetMock.mockResolvedValue({
      status: 200,
      data: {
        features: [{ id: 'place.6', text: 'Rome', place_name: 'Rome, Italy' }],
      },
    });

    renderWithQueries(
      <LocationInput id="location-input" onChange={onChange} value="" />,
    );
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Rome' } });
    expect(await screen.findByRole('button', { name: 'Rome' })).toBeVisible();

    fireEvent.blur(input);
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Rome' }),
      ).not.toBeInTheDocument();
    });
  });
});
