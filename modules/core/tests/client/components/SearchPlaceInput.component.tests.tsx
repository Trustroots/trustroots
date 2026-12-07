import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { fakeAnalytics } from '@/testutils/client/analytics.testutil';
import SearchPlaceInput from '@/modules/core/client/components/SearchPlaceInput.component';
import * as locationApi from '@/modules/core/client/api/location.api';

type InputProps = React.ComponentProps<typeof SearchPlaceInput>;
type PlaceSuggestion = Awaited<
  ReturnType<typeof locationApi.fetchLocationSuggestions>
>[number];
const locationApiMock = vi.mocked(locationApi);

vi.mock('@/modules/core/client/api/location.api');
vi.mock('@/modules/core/client/hooks/use-debounced-callback', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default<Args extends unknown[], Result>(
      callback: (...args: Args) => Result,
    ) {
      const callbackRef = React.useRef(callback);
      callbackRef.current = callback;

      const stable = React.useCallback(
        (...args: Args) => callbackRef.current(...args),
        [],
      );

      return Object.assign(stable, { cancel: vi.fn() });
    },
  };
});

describe('SearchPlaceInput', () => {
  const analytics = fakeAnalytics();
  const onPlaceSearch =
    vi.fn<
      (
        ...args: Parameters<InputProps['onPlaceSearch']>
      ) => ReturnType<InputProps['onPlaceSearch']>
    >();
  const setSearchQuery =
    vi.fn<
      (
        ...args: Parameters<InputProps['setSearchQuery']>
      ) => ReturnType<InputProps['setSearchQuery']>
    >();

  beforeEach(() => {
    vi.clearAllMocks();
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([]);
    locationApiMock.locatePlace.mockReturnValue(null);
  });

  function renderInput(searchQuery = '') {
    return render(
      <SearchPlaceInput
        onPlaceSearch={onPlaceSearch}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
      />,
      { wrapper: analytics.wrapper },
    );
  }

  it('renders the place search input', () => {
    renderInput();

    expect(screen.getByLabelText('Search places')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search Places')).toBeInTheDocument();
  });

  it('ignores an autocomplete response already in flight when its query is cleared', async () => {
    let resolveSuggestions!: (suggestions: PlaceSuggestion[]) => void;
    locationApiMock.fetchLocationSuggestions.mockReturnValue(
      new Promise(resolve => {
        resolveSuggestions = resolve;
      }),
    );

    const rendered = renderInput('Paris');
    await waitFor(() => {
      expect(locationApi.fetchLocationSuggestions).toHaveBeenCalledWith(
        'Paris',
        { includeLocalName: true },
      );
    });

    rendered.rerender(
      <SearchPlaceInput
        onPlaceSearch={onPlaceSearch}
        searchQuery=""
        setSearchQuery={setSearchQuery}
      />,
    );
    resolveSuggestions([{ id: 'place-1', trTitle: 'Paris, France' }]);

    await waitFor(() => {
      expect(locationApi.locatePlace).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: 'place-1' }),
      );
    });
    expect(onPlaceSearch).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Paris, France' }),
    ).not.toBeInTheDocument();
  });

  it('updates the search query when typing', () => {
    renderInput('Par');

    fireEvent.change(screen.getByLabelText('Search places'), {
      target: { value: 'Paris' },
    });

    expect(setSearchQuery).toHaveBeenCalledWith('Paris');
  });

  it('clears the search query when the clear button is clicked', () => {
    renderInput('Helsinki');

    fireEvent.click(
      screen.getByRole('button', { name: 'Clear location search' }),
    );

    expect(setSearchQuery).toHaveBeenCalledWith('');
  });

  it('disables clear for an empty query', () => {
    renderInput();

    expect(
      screen.getByRole('button', { name: 'Clear location search' }),
    ).toBeDisabled();
  });

  it('loads suggestions when the query is at least three characters', async () => {
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([
      { id: 'place-1', trTitle: 'Paris, France' },
    ]);

    renderInput('Par');

    await waitFor(() => {
      expect(locationApi.fetchLocationSuggestions).toHaveBeenCalledWith('Par', {
        includeLocalName: true,
      });
    });

    expect(
      await screen.findByRole('button', { name: 'Paris, France' }),
    ).toBeInTheDocument();
  });

  it('does not load suggestions for very short queries', async () => {
    renderInput('Pa');

    await waitFor(() => {
      expect(locationApi.fetchLocationSuggestions).not.toHaveBeenCalled();
    });
  });

  it('selects a suggestion and notifies the parent', async () => {
    const feature: PlaceSuggestion = {
      id: 'place.alderhaven',
      center: [135, 35],
      trTitle: 'Alderhaven, Japan',
      suggestionLabel: 'Alderhaven, Japan (アルダーヘイヴン)',
    };
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([feature]);
    locationApiMock.locatePlace.mockReturnValue({
      data: { lat: 35, lng: 135 },
      type: 'center',
    });

    const rendered = renderInput('Alder');

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Alderhaven, Japan (アルダーヘイヴン)',
      }),
    );

    expect(locationApi.locatePlace).toHaveBeenCalledWith(feature);
    expect(onPlaceSearch).toHaveBeenCalledWith(
      { lat: 35, lng: 135 },
      'center',
      expect.objectContaining({
        name: 'Alderhaven, Japan',
        centre: { lat: 35, lng: 135 },
      }),
    );
    expect(setSearchQuery).toHaveBeenCalledWith('Alderhaven, Japan');
    expect(analytics.track).toHaveBeenCalledWith('search_place_selected', {
      source: 'suggestion',
    });

    rendered.rerender(
      <SearchPlaceInput
        onPlaceSearch={onPlaceSearch}
        searchQuery="Alderhaven, Japan"
        setSearchQuery={setSearchQuery}
      />,
    );
    expect(locationApiMock.fetchLocationSuggestions).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('list', { name: 'Place suggestions' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the query when a suggestion cannot be located', async () => {
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([
      { id: 'place-unlocated', trTitle: 'Unknown place' },
    ]);
    locationApiMock.locatePlace.mockReturnValue(null);

    renderInput('Unk');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Unknown place' }),
    );

    expect(onPlaceSearch).not.toHaveBeenCalled();
    expect(analytics.track).not.toHaveBeenCalled();
    expect(setSearchQuery).toHaveBeenCalledWith('Unknown place');
  });

  it('auto-selects the first suggestion when Enter is pressed', async () => {
    const feature: PlaceSuggestion = {
      id: 'place-2',
      trTitle: 'Helsinki, Finland',
    };
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([feature]);
    locationApiMock.locatePlace.mockReturnValue({
      data: { lat: 60.17, lng: 24.94 },
      type: 'center',
    });

    renderInput('Hel');

    const input = screen.getByLabelText('Search places');
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onPlaceSearch).toHaveBeenCalledWith(
        { lat: 60.17, lng: 24.94 },
        'center',
      );
    });
    expect(setSearchQuery).toHaveBeenCalledWith('Helsinki, Finland');
    expect(analytics.track).toHaveBeenCalledWith('search_place_selected', {
      source: 'query',
    });
  });

  it('shows a warning when Enter cannot find a location', async () => {
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([]);

    renderInput('Nowhereville');

    await waitFor(() => {
      expect(locationApi.fetchLocationSuggestions).toHaveBeenCalledWith(
        'Nowhereville',
        { includeLocalName: true },
      );
    });

    locationApiMock.fetchLocationSuggestions.mockResolvedValue([]);

    fireEvent.keyDown(screen.getByLabelText('Search places'), {
      key: 'Enter',
    });

    expect(await screen.findByText(/we could not find/i)).toBeInTheDocument();
    expect(screen.getByText('Nowhereville')).toBeInTheDocument();
  });

  it('closes suggestions when clicking outside the input', async () => {
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([
      { id: 'place-3', trTitle: 'Berlin, Germany' },
    ]);

    renderInput('Ber');

    expect(
      await screen.findByRole('button', { name: 'Berlin, Germany' }),
    ).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Berlin, Germany' }),
      ).not.toBeInTheDocument();
    });
  });

  it('reopens suggestions on focus when results already exist', async () => {
    locationApiMock.fetchLocationSuggestions.mockResolvedValue([
      { id: 'place-4', trTitle: 'Oslo, Norway' },
    ]);

    renderInput('Osl');

    const input = screen.getByLabelText('Search places');
    await screen.findByRole('button', { name: 'Oslo, Norway' });

    fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Oslo, Norway' }),
      ).not.toBeInTheDocument();
    });

    fireEvent.focus(input);

    expect(
      await screen.findByRole('button', { name: 'Oslo, Norway' }),
    ).toBeInTheDocument();
  });

  it('keeps an empty suggestion list closed for non-search interactions', () => {
    renderInput();

    const input = screen.getByLabelText('Search places');
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.mouseDown(input);

    expect(
      screen.queryByRole('list', { name: 'Place suggestions' }),
    ).not.toBeInTheDocument();
  });
});
