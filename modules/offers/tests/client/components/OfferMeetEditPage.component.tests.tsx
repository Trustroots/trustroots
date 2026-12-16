import React from 'react';
import '@/config/client/i18n';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries as render } from '@/testutils/client/query.testutil';

import OfferMeetEditPage from '@/modules/offers/client/components/OfferMeetEditPage.component';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';
import * as offersApi from '@/modules/offers/client/api/offers.api';
import type OfferLocationEditor from '@/modules/offers/client/components/OfferLocationEditor.component';

const offersApiMock = vi.mocked(offersApi);

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/offers/client/api/offers.api');
vi.mock(
  '@/modules/offers/client/components/MeetsExplanation.component',
  () => ({
    __esModule: true,
    default: () => <div>Meets explanation</div>,
  }),
);
vi.mock(
  '@/modules/offers/client/components/OfferLocationEditor.component',
  () => ({
    __esModule: true,
    default: ({
      location,
      onLocationChange,
    }: React.ComponentProps<typeof OfferLocationEditor>) => (
      <div
        data-testid="location-editor"
        data-location={location?.join(',') ?? ''}
      >
        <button type="button" onClick={() => onLocationChange([52, 4])}>
          Change location
        </button>
      </div>
    ),
  }),
);

const analytics = fakeAnalytics();

describe('OfferMeetEditPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState({}, '', '/offer/meet/add');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([2, 30])(
    'respects a configured %i-day UTC limit without extending the default',
    async limit => {
      vi.setSystemTime(new Date('2028-02-28T23:30:00Z'));
      const settings = {
        ...window.settings,
        limits: { maxOfferValidFromNow: { days: limit } },
      };
      vi.stubGlobal('settings', settings);
      render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });
      const field = await screen.findByLabelText(
        'How long should this be visible?',
      );
      expect(field).toHaveValue(limit === 2 ? '2028-03-01' : '2028-03-06');
      const latest = limit === 2 ? '2028-03-01' : '2028-03-29';
      expect(
        screen.getByText(`Latest expiry date: ${latest} (UTC)`),
      ).toBeVisible();
      fireEvent.change(field, { target: { value: latest } });
      expect(screen.getByText(`Visible through ${latest} (UTC)`)).toBeVisible();
      fireEvent.change(field, {
        target: { value: limit === 2 ? '2028-03-02' : '2028-03-30' },
      });
      expect(screen.getByRole('alert')).toBeVisible();
    },
  );

  it('keeps an empty expiry editable and prevents saving until it is valid', async () => {
    offersApiMock.createOffer.mockResolvedValue({ message: 'Offer saved.' });
    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });
    const expiry = await screen.findByLabelText(
      'How long should this be visible?',
    );
    fireEvent.change(screen.getByPlaceholderText('Write here...'), {
      target: { value: 'Meet for a walk.' },
    });
    const outsideRange = new Date(Date.now() + 31 * 86400000)
      .toISOString()
      .slice(0, 10);
    fireEvent.change(expiry, { target: { value: outsideRange } });
    expect(expiry).toHaveValue(outsideRange);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please choose a valid expiry date.',
    );
    fireEvent.change(expiry, { target: { value: '' } });
    expect(expiry).toHaveValue('');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please choose a valid expiry date.',
    );
    fireEvent.submit(document.querySelector('form')!);
    expect(offersApiMock.createOffer).not.toHaveBeenCalled();
    const date = new Date().toISOString().slice(0, 10);
    fireEvent.change(expiry, { target: { value: date } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Location' }));
    fireEvent.click(
      document.querySelector('[data-testid="location-editor"] button')!,
    );
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() =>
      expect(offersApiMock.createOffer).toHaveBeenCalledWith(
        expect.objectContaining({ validUntil: `${date}T23:59:59.999Z` }),
      ),
    );
  });

  it('renders a new meet offer form', async () => {
    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    expect(await screen.findByText('What is this about?')).toBeVisible();
    expect(screen.getByText('Meets explanation')).toBeInTheDocument();
    expect(
      screen.getByLabelText('How long should this be visible?'),
    ).toBeInTheDocument();
  });

  it('keeps the Location tab closed until the description is long enough', async () => {
    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    expect(await screen.findByText('What is this about?')).toBeVisible();
    const location = screen.getByRole('tab', { name: 'Location' });
    expect(location).toHaveAttribute('aria-disabled', 'true');
    expect(location).toHaveAttribute('tabindex', '-1');
    fireEvent.click(location);

    const details = screen.getByRole('tab', { name: 'Details' });
    expect(details).toHaveAttribute('aria-selected', 'true');

    // Arrow keys skip the disabled tab; other keys are left alone.
    details.focus();
    fireEvent.keyDown(details, { key: 'ArrowRight' });
    fireEvent.keyDown(details, { key: 'Enter' });
    expect(details).toHaveFocus();
    expect(details).toHaveAttribute('aria-selected', 'true');
  });

  it('creates a new meet offer after filling details', async () => {
    offersApiMock.createOffer.mockResolvedValue({ message: 'Offer saved.' });
    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    fireEvent.change(await screen.findByPlaceholderText('Write here...'), {
      target: { value: 'Coffee in the park.' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Location' }));
    expect(await screen.findByTestId('location-editor')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Finish editing and save' }),
    ).toBeDisabled();
    fireEvent.submit(document.querySelector('form')!);
    expect(offersApiMock.createOffer).not.toHaveBeenCalled();
    fireEvent.click(
      document.querySelector('[data-testid="location-editor"] button')!,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Finish editing and save' }),
    );

    await waitFor(() => {
      expect(offersApiMock.createOffer).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Coffee in the park.',
          type: 'meet',
          location: [52, 4],
        }),
      );
    });
    expect(analytics.track).toHaveBeenCalledWith('offer_saved', {
      type: 'meet',
      action: 'create',
    });
  });

  it('loads and updates an existing meet offer', async () => {
    const existingExpiry = new Date(Date.now() + 14 * 86400000).toISOString();
    window.history.pushState({}, '', '/offer/meet/offer-1');
    offersApiMock.getOffer.mockResolvedValue({
      _id: 'offer-1',
      type: 'meet',
      user: { _id: 'user-1', username: 'fictional-user' },
      description: 'Existing meet.',
      location: [51.5, -0.12],
      validUntil: existingExpiry,
    });
    offersApiMock.updateOffer.mockResolvedValue({ message: 'Offer updated.' });

    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    fireEvent.change(await screen.findByPlaceholderText('Write here...'), {
      target: { value: 'Updated meet description.' },
    });
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => {
      expect(offersApiMock.updateOffer).toHaveBeenCalledWith(
        'offer-1',
        expect.objectContaining({
          description: 'Updated meet description.',
          validUntil: existingExpiry,
        }),
      );
    });
    expect(analytics.track).toHaveBeenCalledWith('offer_saved', {
      type: 'meet',
      action: 'update',
    });
  });

  it('fills missing description and location on a legacy offer', async () => {
    window.history.pushState({}, '', '/offer/meet/legacy-offer');
    offersApiMock.getOffer.mockResolvedValue({
      _id: 'legacy-offer',
      type: 'meet',
      user: { _id: 'user-1', username: 'fictional-user' },
      location: [0, 0],
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    });

    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    expect(await screen.findByPlaceholderText('Write here...')).toHaveValue('');
    fireEvent.click(screen.getByRole('tab', { name: 'Location' }));
    expect(await screen.findByTestId('location-editor')).toBeInTheDocument();
  });

  it('uses the default location when a legacy offer has no location', async () => {
    window.history.pushState({}, '', '/offer/meet/legacy-offer');
    const legacyOffer = {
      _id: 'legacy-offer',
      type: 'meet',
      user: { _id: 'user-1', username: 'fictional-user' },
      description: 'Coffee in the park.',
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    };
    Reflect.apply(
      offersApiMock.getOffer.mockResolvedValueOnce,
      offersApiMock.getOffer,
      [legacyOffer],
    );

    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    fireEvent.click(await screen.findByRole('tab', { name: 'Location' }));
    expect(await screen.findByTestId('location-editor')).toHaveAttribute(
      'data-location',
      '48.6908333333,9.14055555556',
    );
  });

  it('falls back to the route id when a loaded legacy offer lacks its id', async () => {
    window.history.pushState({}, '', '/offer/meet/route-offer');
    const legacyOffer = {
      type: 'meet',
      user: { _id: 'user-1', username: 'fictional-user' },
      description: 'Coffee in the park.',
      location: [51.5, -0.12],
      validUntil: new Date(Date.now() + 86400000).toISOString(),
    };
    Reflect.apply(
      offersApiMock.getOffer.mockResolvedValueOnce,
      offersApiMock.getOffer,
      [legacyOffer],
    );
    offersApiMock.updateOffer.mockResolvedValue({ message: 'Offer updated.' });

    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });
    await screen.findByPlaceholderText('Write here...');
    fireEvent.submit(document.querySelector('form')!);

    await waitFor(() => {
      expect(offersApiMock.updateOffer).toHaveBeenCalledWith(
        'route-offer',
        expect.objectContaining({ description: 'Coffee in the park.' }),
      );
    });
  });

  it('keeps loading when an existing meet offer cannot be loaded', async () => {
    window.history.pushState({}, '', '/offer/meet/missing-offer');
    offersApiMock.getOffer.mockRejectedValue(new Error('not found'));

    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    expect(await screen.findByText('Wait a moment…')).toBeInTheDocument();
  });

  it.each([
    ['validation', { response: { status: 400 } }],
    ['server', { response: { status: 500 } }],
    ['server', new Error('offline')],
  ])(
    'stays on the form when saving a new meet offer fails (reason %s)',
    async (reason, rejection) => {
      offersApiMock.createOffer.mockRejectedValue(rejection);
      render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

      fireEvent.change(await screen.findByPlaceholderText('Write here...'), {
        target: { value: 'Coffee in the park.' },
      });
      fireEvent.click(screen.getByRole('tab', { name: 'Location' }));
      fireEvent.click(
        document.querySelector('[data-testid="location-editor"] button')!,
      );
      fireEvent.submit(document.querySelector('form')!);

      await waitFor(() => {
        expect(offersApiMock.createOffer).toHaveBeenCalled();
      });
      expect(screen.getByText('What is this about?')).toBeInTheDocument();
      expect(analytics.track).toHaveBeenCalledWith('offer_save_failed', {
        type: 'meet',
        reason,
      });
      expect(analytics.track).not.toHaveBeenCalledWith(
        'offer_saved',
        expect.anything(),
      );
    },
  );

  it('uses a default expiry date for loaded meet offers without one', async () => {
    window.history.pushState({}, '', '/offer/meet/offer-without-expiry');
    offersApiMock.getOffer.mockResolvedValue({
      _id: 'offer-without-expiry',
      type: 'meet',
      user: { _id: 'user-1', username: 'fictional-user' },
      description: 'Coffee in the park.',
      location: [51.5, -0.12],
    });

    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    expect(
      (
        (await screen.findByLabelText(
          'How long should this be visible?',
        )) as HTMLInputElement
      ).value,
    ).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('does not submit an empty meet offer', async () => {
    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    expect(await screen.findByText('What is this about?')).toBeVisible();
    fireEvent.submit(document.querySelector('form')!);

    expect(offersApiMock.createOffer).not.toHaveBeenCalled();
  });

  it('edits the expiry date and navigates between sections', async () => {
    render(<OfferMeetEditPage />, { wrapper: analytics.wrapper });

    fireEvent.change(await screen.findByPlaceholderText('Write here...'), {
      target: { value: 'Coffee in the park.' },
    });
    fireEvent.change(
      screen.getByLabelText('How long should this be visible?'),
      {
        target: { value: '2030-01-01' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next section' }));
    expect(await screen.findByTestId('location-editor')).toBeInTheDocument();
    fireEvent.click(
      document.querySelector('[data-testid="location-editor"] button')!,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Previous section' }));
    expect(screen.getByText('What is this about?')).toBeVisible();
  });
});
