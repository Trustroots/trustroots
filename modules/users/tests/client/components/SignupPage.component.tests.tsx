import { memberCircles } from '@/modules/tribes/client/member-circles';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '@/testutils/client/render.testutil';
import SignupPage from '@/modules/users/client/components/SignupPage.component';
import * as authApi from '@/modules/users/client/api/auth.api';
import * as tribesApi from '@/modules/tribes/client/api/tribes.api';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';
import { useAuth, type AuthUser } from '@trustroots/core/auth';
import type JoinButton from '@/modules/tribes/client/components/JoinButton';
import type { TribeSummary } from '@/modules/tribes/client/api/tribes.api';
import { resolveMalformed } from '@/testutils/client/malformed-fixtures';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/users/client/api/auth.api');
vi.mock('@/modules/tribes/client/api/tribes.api');
const signup = vi.mocked(authApi.signup);
const validateSignup = vi.mocked(authApi.validateSignup);
const readTribes = vi.mocked(tribesApi.read);
const getTribe = vi.mocked(tribesApi.get);
const joinTribe = vi.mocked(tribesApi.join);
vi.mock('@/modules/core/client/services/client-runtime', () => ({
  broadcastClientEvent: vi.fn(),
}));
vi.mock('@/modules/tribes/client/components/JoinButton', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockJoinButton({
    tribe,
    onUpdated,
  }: Pick<React.ComponentProps<typeof JoinButton>, 'tribe' | 'onUpdated'>) {
    return (
      <>
        <button
          type="button"
          onClick={() =>
            onUpdated?.({
              user: {
                _id: 'user-1',
                username: 'ada',
                email: 'ada@example.test',
                displayName: 'Ada Example',
              },
            })
          }
        >
          Join {tribe.label}
        </button>
        <button type="button" onClick={() => onUpdated?.({})}>
          Ignore circle update
        </button>
      </>
    );
  }

  return { default: MockJoinButton };
});

const analytics = fakeAnalytics();

describe('SignupPage', () => {
  const suggestedTribes: TribeSummary[] = [
    { _id: 'tribe-1', label: 'Cyclists', count: 0, slug: 'cyclists' },
    { _id: 'tribe-2', label: 'Hikers', count: 1, slug: 'hikers' },
    { _id: 'tribe-3', label: 'Climbers', count: 42, slug: 'climbers' },
    { _id: 'tribe-4', label: 'Runners', count: 100, slug: 'runners' },
    { _id: 'tribe-5', label: 'Swimmers', count: 250, slug: 'swimmers' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    // A constant comparator result keeps the order of the shuffled circles
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    window.history.pushState({}, '', '/signup');
    readTribes.mockResolvedValue(suggestedTribes);
    // Keep the default missing-circle response persistent so per-test circle
    // results are not preceded by a stale one-time response.
    Reflect.apply(getTribe.mockResolvedValue, getTribe, [null]);
    validateSignup.mockResolvedValue({ valid: true });
  });

  let signedInUser: AuthUser | null = null;
  function CaptureSignedInUser() {
    signedInUser = useAuth().user;
    return null;
  }

  function renderPage({ user = null }: { user?: AuthUser | null } = {}) {
    return renderWithProviders(
      <>
        <SignupPage circles={memberCircles} />
        <CaptureSignedInUser />
      </>,
      { analyticsTracker: analytics.tracker, bootstrapData: { user } },
    );
  }

  it('focuses the primary field on desktop', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    try {
      renderPage();
      expect(screen.getByLabelText('First Name')).toHaveFocus();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  function fillStepOne({
    acquisitionStory = '',
    ageConfirmed = true,
    email = 'ada@example.test',
    firstName = 'Ada',
    lastName = 'Lovelace',
    newsletter = false,
    password = 'password-123',
    username = 'ada',
  }: {
    acquisitionStory?: string;
    ageConfirmed?: boolean;
    email?: string;
    firstName?: string;
    lastName?: string;
    newsletter?: boolean;
    password?: string;
    username?: string;
  } = {}) {
    fireEvent.change(screen.getByLabelText('First Name'), {
      target: { value: firstName },
    });
    fireEvent.change(screen.getByLabelText('Last name (optional)'), {
      target: { value: lastName },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: email },
    });
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: username },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: password },
    });

    if (ageConfirmed) {
      fireEvent.click(screen.getByLabelText('I am 18 years old or older.'));
    }

    if (newsletter) {
      fireEvent.click(screen.getByLabelText('Subscribe to community news'));
    }

    if (acquisitionStory) {
      fireEvent.change(screen.getByLabelText('How did you hear about us?'), {
        target: { value: acquisitionStory },
      });
    }
  }

  it('requires explicit adult confirmation before submitting', async () => {
    signup.mockResolvedValue({ _id: 'adult-member', username: 'ada' });
    const { container } = renderPage();
    const checkbox = screen.getByRole('checkbox', {
      name: 'I am 18 years old or older.',
    });
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeRequired();
    fireEvent.click(checkbox);
    fireEvent.submit(container.querySelector('form')!);
    expect(signup).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    fillStepOne({ ageConfirmed: false });
    expect(
      screen.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    fireEvent.submit(container.querySelector('form')!);
    expect(signup).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'You must confirm that you are 18 years old or older to sign up.',
    );
    expect(analytics.track).toHaveBeenCalledWith('signup_failed', {
      reason: 'age_not_confirmed',
    });
    fireEvent.click(checkbox);
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(checkbox).toBeDisabled());
    fireEvent.submit(container.querySelector('form')!);
    expect(signup).toHaveBeenCalledTimes(1);
    const skip = await screen.findByRole('button', { name: 'Skip' });
    fireEvent.focus(skip);
    expect(skip).toBeEnabled();
    expect(signup).toHaveBeenCalledWith(
      expect.objectContaining({ ageConfirmed: true }),
    );
    fireEvent.submit(container.querySelector('form')!);
    expect(signup).toHaveBeenCalledTimes(1);
  });

  it('recognises fields filled without change events when the member confirms their age', async () => {
    signup.mockResolvedValue({ _id: 'member', username: 'ada' });
    renderPage();
    // A password manager can populate several inputs without firing React changes.
    for (const [label, value] of Object.entries({
      'First Name': 'Ada',
      Email: 'ada@example.test',
      Username: 'ada',
      Password: 'password-123',
    })) {
      screen.getByLabelText<HTMLInputElement>(label).value = value;
    }
    fireEvent.click(screen.getByLabelText('I am 18 years old or older.'));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Skip' });
    expect(signup).toHaveBeenCalledWith(
      expect.objectContaining({
        ageConfirmed: true,
        firstName: 'Ada',
        username: 'ada',
        email: 'ada@example.test',
        password: 'password-123',
      }),
    );
  });

  it('rechecks the visible values if autofill changes them just before submission', async () => {
    signup.mockResolvedValue({ _id: 'member', username: 'ada2' });
    renderPage();
    fillStepOne();
    const username = screen.getByLabelText<HTMLInputElement>('Username');
    username.value = 'invalid_name';
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(signup).not.toHaveBeenCalled();
    expect(
      screen.getByRole('link', { name: 'Check your username.' }),
    ).toBeVisible();
    username.value = 'ada2';
    fireEvent.blur(username);
    screen.getByLabelText<HTMLInputElement>('Password').value = 'new-password';
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Skip' });
    expect(signup).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'ada2', password: 'new-password' }),
    );
  });

  it('does not send a stale password if the password input is unavailable', () => {
    renderPage();
    fillStepOne();
    screen.getByLabelText<HTMLInputElement>('Password').disabled = true;
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(signup).not.toHaveBeenCalled();
    expect(
      screen.getByRole('link', {
        name: 'Use at least 8 characters for your password.',
      }),
    ).toBeVisible();
  });

  it('refreshes a silently filled password on focus even if age was confirmed first', () => {
    renderPage();
    fillStepOne({ password: '' });
    screen.getByLabelText<HTMLInputElement>('Password').value = 'password-123';
    fireEvent.focus(screen.getByLabelText('How did you hear about us?'));
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('points to the first field blocking signup as the form changes', () => {
    renderPage();
    const hint = () =>
      screen.getByText(/^(Enter your|Check your|Use at least|Confirm that)/);
    expect(hint()).toHaveAttribute('href', '#firstName');
    fireEvent.change(screen.getByLabelText('First Name'), {
      target: { value: 'Ada' },
    });
    expect(hint()).toHaveAttribute('href', '#email');
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'ada@example.test' },
    });
    expect(hint()).toHaveAttribute('href', '#username');
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'ada' },
    });
    expect(hint()).toHaveAttribute('href', '#password');
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'password-123' },
    });
    expect(hint()).toHaveAttribute('href', '#ageConfirmed');
    fireEvent.click(hint());
    expect(screen.getByLabelText('I am 18 years old or older.')).toHaveFocus();
    fireEvent.click(screen.getByLabelText('I am 18 years old or older.'));
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('ignores outer username spaces from a keyboard or paste when validating and submitting', async () => {
    signup.mockResolvedValue({ _id: 'member', username: 'ada' });
    renderPage();
    fillStepOne({ username: ' ada ' });
    fireEvent.blur(screen.getByLabelText('Username'));
    await waitFor(
      () => expect(validateSignup).toHaveBeenCalledWith({ username: 'ada' }),
      { timeout: 2500 },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Skip' });
    expect(signup).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'ada' }),
    );
  });

  it('renders the signup form with step indicators', () => {
    renderPage();

    expect(screen.getByText('Join Trustroots')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Login' })).toHaveAttribute(
      'href',
      '/signin',
    );
  });

  it('allows signing up without a last name', async () => {
    signup.mockResolvedValue({
      _id: 'member-without-surname',
      username: 'ada',
    });
    renderPage();
    fillStepOne({ lastName: '' });

    const lastName = screen.getByLabelText('Last name (optional)');
    expect(lastName).not.toBeRequired();
    expect(lastName).toHaveAccessibleDescription(
      'You can use a nickname. You don’t need to share your full name.',
    );
    expect(screen.getByLabelText('First Name')).toBeRequired();
    expect(
      screen.getByText(
        'You can use a nickname. You don’t need to share your full name.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Skip' });
    expect(signup).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Ada', lastName: '' }),
    );
  });

  it('redirects authenticated users away from signup step one', () => {
    renderPage({
      user: { _id: 'user-1', username: 'ada', email: 'ada@example.test' },
    });

    expect(window.location.pathname).toBe('/search');
    expect(analytics.track).not.toHaveBeenCalledWith(
      'signup_step_viewed',
      expect.anything(),
    );
  });

  it('loads a referred circle from route params', async () => {
    window.history.pushState({}, '', '/signup?tribe=hitchhikers');
    getTribe.mockResolvedValue({
      _id: 'tribe-ref',
      label: 'Hitchhikers',
      slug: 'hitchhikers',
      count: 5,
    });

    renderPage();

    expect(await screen.findByText('+ Circle Hitchhikers')).toBeInTheDocument();
    expect(tribesApi.get).toHaveBeenCalledWith('hitchhikers');
    expect(tribesApi.read).toHaveBeenCalledWith({ limit: 40 });
  });

  it('continues without a missing referred circle', async () => {
    window.history.pushState({}, '', '/signup?tribe=missing-circle');
    resolveMalformed(getTribe, null);

    renderPage();

    await waitFor(() => {
      expect(tribesApi.read).toHaveBeenCalledWith({ limit: 40 });
    });
    expect(screen.queryByText(/\+ Circle/)).not.toBeInTheDocument();
  });

  it('keeps a newly signed-up member in the circles step', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('button', { name: 'Skip' })).toBeVisible();
    expect(window.location.pathname).toBe('/signup');
  });

  it('renders circle suggestions when signup leaves the current user unavailable', async () => {
    // Signup may complete while the browser has no current-user payload.
    resolveMalformed(signup, null);

    renderPage();
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByRole('button', { name: 'Join Cyclists' }),
    ).toBeVisible();
  });

  it('joins a referred circle after successful signup', async () => {
    window.history.pushState({}, '', '/signup?tribe=hitchhikers');
    getTribe.mockResolvedValue({
      _id: 'tribe-ref',
      label: 'Hitchhikers',
      slug: 'hitchhikers',
      count: 5,
    });
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });
    joinTribe.mockResolvedValue({
      user: {
        _id: 'user-1',
        username: 'ada',
        email: 'ada@example.test',
        displayName: 'Ada Example',
        tribes: ['tribe-ref'],
      },
    });

    renderPage();

    await screen.findByText('+ Circle Hitchhikers');
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(tribesApi.join).toHaveBeenCalledWith('tribe-ref');
    });
    expect(
      await screen.findByRole('button', { name: 'Join Hitchhikers' }),
    ).toBeVisible();
    expect(analytics.track).toHaveBeenCalledWith('signup_completed', {
      referred_circle: 'yes',
    });
    expect(analytics.track).toHaveBeenCalledWith('circle_joined', {
      source: 'signup',
    });
  });

  it('does not report signup as failed when the referred circle join fails', async () => {
    window.history.pushState({}, '', '/signup?tribe=hitchhikers');
    getTribe.mockResolvedValue({
      _id: 'tribe-ref',
      label: 'Hitchhikers',
      slug: 'hitchhikers',
      count: 5,
    });
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });
    joinTribe.mockRejectedValue(new Error('join failed'));

    renderPage();

    await screen.findByText('+ Circle Hitchhikers');
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => expect(joinTribe).toHaveBeenCalledWith('tribe-ref'));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Something went wrong while signing you up. Try again!',
      ),
    );
    expect(analytics.track).toHaveBeenCalledWith('signup_completed', {
      referred_circle: 'yes',
    });
    expect(analytics.track).not.toHaveBeenCalledWith(
      'signup_failed',
      expect.anything(),
    );
    expect(analytics.track).not.toHaveBeenCalledWith(
      'circle_joined',
      expect.anything(),
    );
  });

  it('renders a referred circle when no current user is available', async () => {
    window.history.pushState({}, '', '/signup?tribe=hitchhikers');
    getTribe.mockResolvedValue({
      _id: 'tribe-ref',
      label: 'Hitchhikers',
      slug: 'hitchhikers',
      count: 5,
    });
    // These responses exercise legacy endpoints that omit their user payload.
    resolveMalformed(signup, null);
    resolveMalformed(joinTribe, { user: null });

    renderPage();
    await screen.findByText('+ Circle Hitchhikers');
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByRole('button', { name: 'Join Hitchhikers' }),
    ).toBeVisible();
  });

  it('keeps the signup user when a referred circle join has no user payload', async () => {
    window.history.pushState({}, '', '/signup?tribe=hitchhikers');
    getTribe.mockResolvedValue({
      _id: 'tribe-ref',
      label: 'Hitchhikers',
      slug: 'hitchhikers',
      count: 5,
    });
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });
    joinTribe.mockResolvedValue({});

    renderPage();

    await screen.findByText('+ Circle Hitchhikers');
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('button', { name: 'Skip' })).toBeVisible();
    expect(signedInUser).toEqual(expect.objectContaining({ username: 'ada' }));
  });

  it('shows the welcome step after skipping circles', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));

    expect(await screen.findByText('Welcome to Trustroots!')).toBeVisible();
    expect(screen.getByText('ada@example.test')).toBeInTheDocument();
    expect(
      analytics.track.mock.calls.filter(
        ([name]) => name === 'signup_step_viewed',
      ),
    ).toEqual([
      ['signup_step_viewed', { step: 1 }],
      ['signup_step_viewed', { step: 2 }],
      ['signup_step_viewed', { step: 3 }],
    ]);
    expect(analytics.track).toHaveBeenCalledWith('signup_completed', {
      referred_circle: 'no',
    });
    expect(analytics.track).not.toHaveBeenCalledWith(
      'circle_joined',
      expect.anything(),
    );
    expect(
      screen.getByRole('link', { name: 'Fill your profile' }),
    ).toHaveAttribute('href', '/profile/edit');
  });

  it('shows the welcome step after continuing from the circles step', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('button', { name: 'Skip' });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText('Welcome to Trustroots!')).toBeVisible();
  });

  it('shows an error when signup fails with a taken email', async () => {
    signup.mockRejectedValue({
      response: {
        data: { message: 'Account with this email exists already.' },
      },
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText('Account with this email exists already.'),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Try recover password?' }),
    ).toHaveAttribute('href', '/password/forgot?userhandle=ada%40example.test');
    expect(analytics.track).toHaveBeenCalledWith('signup_failed', {
      reason: 'email_taken',
    });
  });

  it('clears the taken email alert when the email field changes', async () => {
    signup.mockRejectedValue({
      response: {
        data: { message: 'Account with this email exists already.' },
      },
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(
      await screen.findByText('Account with this email exists already.'),
    ).toBeVisible();

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'other@example.test' },
    });

    expect(
      screen.queryByText('Account with this email exists already.'),
    ).not.toBeInTheDocument();
  });

  it('shows a generic error when signup fails for another reason', async () => {
    signup.mockRejectedValue({
      response: { data: { message: 'Signup is temporarily unavailable.' } },
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText('Signup is temporarily unavailable.'),
    ).toBeVisible();
    expect(analytics.track).toHaveBeenCalledWith('signup_failed', {
      reason: 'other',
    });
    expect(analytics.track).not.toHaveBeenCalledWith(
      'signup_completed',
      expect.anything(),
    );
  });

  it('shows a fallback error when signup fails without a message', async () => {
    signup.mockRejectedValue(new Error('network failure'));

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText(
        'Something went wrong while signing you up. Try again!',
      ),
    ).toBeVisible();
  });

  it('shows username validation messages after the field is touched', async () => {
    renderPage();

    const usernameInput = screen.getByLabelText('Username');

    fireEvent.blur(usernameInput);
    expect(await screen.findByText('Username is required.')).toBeVisible();

    fireEvent.change(usernameInput, { target: { value: 'ab' } });
    fireEvent.blur(usernameInput);
    expect(
      await screen.findByText('Too short, minimum length is 3 characters.'),
    ).toBeVisible();

    fireEvent.change(usernameInput, {
      target: { value: 'a'.repeat(35) },
    });
    fireEvent.blur(usernameInput);
    expect(
      await screen.findByText('Too long, maximum length is 34 characters.'),
    ).toBeVisible();

    fireEvent.change(usernameInput, { target: { value: '---' } });
    fireEvent.blur(usernameInput);
    expect(
      await screen.findByText(
        'Use 3–34 letters and numbers, including at least one letter.',
      ),
    ).toBeVisible();
    fireEvent.change(usernameInput, { target: { value: 'sample_member' } });
    expect(
      screen.getByText(
        'Use 3–34 letters and numbers, including at least one letter.',
      ),
    ).toBeVisible();
  });

  it('shows the server explanation for a reserved username', async () => {
    vi.useFakeTimers();
    validateSignup.mockResolvedValue({
      valid: false,
      message: 'This name is reserved.',
    });
    try {
      renderPage();
      fireEvent.change(screen.getByLabelText('Username'), {
        target: { value: 'sampleservice' },
      });
      fireEvent.blur(screen.getByLabelText('Username'));
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(await screen.findByText('This name is reserved.')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops showing a cancelled username check when the input becomes invalid', async () => {
    vi.useFakeTimers();
    try {
      validateSignup.mockReturnValueOnce(new Promise(() => {}));
      renderPage();
      fillStepOne();
      const username = screen.getByLabelText('Username');
      fireEvent.blur(username);
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(
        screen.getByRole('button', { name: 'Checking username…' }),
      ).toBeDisabled();
      fireEvent.change(username, { target: { value: 'ab' } });
      expect(
        screen.getByRole('link', { name: 'Check your username.' }),
      ).toHaveAttribute('href', '#username');
      fireEvent.change(username, { target: { value: 'ada2' } });
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('checks username availability after debounce', async () => {
    vi.useFakeTimers();

    try {
      renderPage();

      fireEvent.change(screen.getByLabelText('Username'), {
        target: { value: 'validuser1' },
      });
      fireEvent.blur(screen.getByLabelText('Username'));

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      await waitFor(() => {
        expect(authApi.validateSignup).toHaveBeenCalledWith({
          username: 'validuser1',
        });
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a taken username message after validation', async () => {
    vi.useFakeTimers();
    validateSignup.mockResolvedValue({ valid: false });

    try {
      renderPage();

      fireEvent.change(screen.getByLabelText('Username'), {
        target: { value: 'takenuser' },
      });
      fireEvent.blur(screen.getByLabelText('Username'));

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      expect(
        await screen.findByText('This username is already in use.'),
      ).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows signup when username validation fails unexpectedly', async () => {
    vi.useFakeTimers();
    validateSignup.mockRejectedValue(new Error('validation offline'));
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'validuser1',
      email: 'ada@example.test',
    });

    try {
      renderPage();

      fillStepOne({ username: 'validuser1' });
      fireEvent.blur(screen.getByLabelText('Username'));

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      await waitFor(() => {
        expect(authApi.validateSignup).toHaveBeenCalledWith({
          username: 'validuser1',
        });
      });

      vi.useRealTimers();

      fireEvent.click(screen.getByRole('button', { name: 'Next' }));

      expect(await screen.findByRole('button', { name: 'Skip' })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('toggles password visibility', () => {
    renderPage();

    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput).toHaveAttribute('type', 'password');

    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle password visibility' }),
    );
    expect(passwordInput).toHaveAttribute('type', 'text');

    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle password visibility' }),
    );
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('shows password length guidance for short passwords', () => {
    renderPage();

    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'short' },
    });

    expect(
      screen.getByText('Minimum length 8 characters.'),
    ).toBeInTheDocument();
  });

  it('tracks rules link clicks and navigates to the rules page', () => {
    renderPage();

    fireEvent.click(screen.getByRole('link', { name: 'rules' }));

    expect(analytics.track).toHaveBeenCalledWith('signup_rules_opened');
  });

  it('submits optional signup fields', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne({
      acquisitionStory: 'A friend told me',
      newsletter: true,
    });
    const hosting = screen.getByRole('combobox', {
      name: 'How much experience do you have hosting people you haven’t met before?',
    });
    const staying = screen.getByRole('combobox', {
      name: 'How much experience do you have staying with people you haven’t met before?',
    });
    expect(hosting).toHaveValue('');
    expect(staying).toHaveValue('');
    expect(hosting).not.toBeRequired();
    expect(staying).not.toBeRequired();
    expect(
      screen.getAllByRole('option', { name: 'No experience yet' }),
    ).toHaveLength(2);
    fireEvent.change(hosting, { target: { value: 'none' } });
    fireEvent.change(staying, { target: { value: 'few' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(authApi.signup).toHaveBeenCalledWith(
        expect.objectContaining({
          acquisitionStory: 'A friend told me',
          email: 'ada@example.test',
          firstName: 'Ada',
          hostingExperience: 'none',
          lastName: 'Lovelace',
          newsletter: true,
          password: 'password-123',
          stayingExperience: 'few',
          username: 'ada',
        }),
      );
    });
  });

  it('shows suggested circles without a referred circle', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText('Do you want to join any Circles?'),
    ).toBeVisible();
    expect(screen.getByText('No members yet')).toBeInTheDocument();
    expect(screen.getByText('One member')).toBeInTheDocument();
    expect(screen.getByText('42 members')).toBeInTheDocument();
  });

  it('shows other suggested circles when signing up via a circle link', async () => {
    window.history.pushState({}, '', '/signup?tribe=hitchhikers');
    getTribe.mockResolvedValue({
      _id: 'tribe-ref',
      label: 'Hitchhikers',
      slug: 'hitchhikers',
      count: 5,
    });
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    await screen.findByText('+ Circle Hitchhikers');
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText('Other suggested circles for you'),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Join Hitchhikers' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Join Cyclists' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Join Hitchhikers' }),
    ).toBeInTheDocument();
  });

  it('loads more suggested circles without suggesting Trustroots Volunteers', async () => {
    readTribes.mockResolvedValue([
      ...suggestedTribes,
      {
        _id: 'tribe-volunteers',
        label: 'Trustroots Volunteers',
        slug: 'trustroots-volunteers',
        count: 10,
      },
    ]);
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    const showMoreButton = await screen.findByRole('button', {
      name: 'Show more circles',
    });
    expect(showMoreButton).toBeEnabled();

    fireEvent.click(showMoreButton);

    expect(screen.getByRole('button', { name: 'Join Swimmers' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Join Trustroots Volunteers' }),
    ).not.toBeInTheDocument();
    expect(showMoreButton).toBeDisabled();
  });

  it('updates auth state when circle membership changes', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });

    renderPage();

    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Join Cyclists' }),
    );

    await waitFor(() => {
      expect(signedInUser).toEqual(
        expect.objectContaining({
          _id: 'user-1',
          email: 'ada@example.test',
          username: 'ada',
        }),
      );
    });
  });

  it('ignores circle membership updates without a user', async () => {
    signup.mockResolvedValue({
      _id: 'user-1',
      username: 'ada',
      email: 'ada@example.test',
    });
    renderPage();
    fillStepOne();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    fireEvent.click(
      (
        await screen.findAllByRole('button', {
          name: 'Ignore circle update',
        })
      )[0],
    );
    expect(screen.getByRole('button', { name: 'Skip' })).toBeVisible();
  });

  it('ignores suggested circle updates after unmount', async () => {
    let resolveRead!: (value: TribeSummary[]) => void;
    readTribes.mockReturnValue(
      new Promise(resolve => {
        resolveRead = resolve;
      }),
    );

    const { unmount } = renderPage();
    unmount();

    resolveRead(suggestedTribes);
    await act(async () => {
      await Promise.resolve();
    });
  });

  it('ignores username validation updates after unmount', async () => {
    vi.useFakeTimers();

    let resolveValidation!: (
      value: Awaited<ReturnType<typeof authApi.validateSignup>>,
    ) => void;
    validateSignup.mockReturnValue(
      new Promise(resolve => {
        resolveValidation = resolve;
      }),
    );

    try {
      const { unmount } = renderPage();

      fireEvent.change(screen.getByLabelText('Username'), {
        target: { value: 'validuser1' },
      });
      fireEvent.blur(screen.getByLabelText('Username'));

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      unmount();
      resolveValidation({ valid: true });

      await act(async () => {
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores validation failures after unmount', async () => {
    vi.useFakeTimers();
    let rejectValidation!: (error: Error) => void;
    validateSignup.mockReturnValue(
      new Promise((resolve, reject) => {
        rejectValidation = reject;
      }),
    );

    try {
      const { unmount } = renderPage();
      fireEvent.change(screen.getByLabelText('Username'), {
        target: { value: 'validuser1' },
      });
      fireEvent.blur(screen.getByLabelText('Username'));
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      unmount();
      rejectValidation(new Error('late failure'));
      await act(async () => {
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
