import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import RemoveProfilePage from '@/modules/users/client/components/RemoveProfilePage.component';
import * as authApi from '@/modules/users/client/api/auth.api';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';

const analytics = fakeAnalytics();
const render = (ui: React.ReactElement) =>
  renderWithQueries(ui, { wrapper: analytics.wrapper });

type BoardProps = { children?: React.ReactNode };

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/users/client/api/auth.api');
vi.mock('@/modules/core/client/components/Board', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ children }: BoardProps) => <section>{children}</section>,
  };
});
vi.mock('@/modules/core/client/components/LoadingIndicator', () => ({
  __esModule: true,
  default: () => <div data-testid="loading-indicator" />,
}));

const removeProfile = vi.mocked(authApi.removeProfile);

describe('RemoveProfilePage', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/remove/remove-token');
    vi.clearAllMocks();
  });

  it('shows success after the profile is removed', async () => {
    let resolveRemoval!: (result: { message: string }) => void;
    removeProfile.mockReturnValue(
      new Promise(resolve => {
        resolveRemoval = resolve;
      }),
    );

    render(<RemoveProfilePage />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Permanently delete my account' }),
    );

    expect(await screen.findByTestId('loading-indicator')).toBeInTheDocument();
    resolveRemoval({ message: 'Removed.' });

    expect(
      await screen.findByText('Your profile was removed.'),
    ).toBeInTheDocument();
    expect(removeProfile).toHaveBeenCalledWith('remove-token');
    expect(analytics.track).toHaveBeenCalledWith('account_removed');
  });

  it('shows failure when removal fails', async () => {
    removeProfile.mockRejectedValue(new Error('Failed.'));

    render(<RemoveProfilePage />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Permanently delete my account' }),
    );

    expect(
      await screen.findByText('Your profile was not removed.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /get a new confirmation email/i }),
    ).toHaveAttribute('href', '/profile/edit/account#remove');
    expect(analytics.track).not.toHaveBeenCalled();
    expect(analytics.track).not.toHaveBeenCalledWith('account_removed');
  });
});

it('requires explicit confirmation before removing an account', () => {
  vi.clearAllMocks();
  render(<RemoveProfilePage />);
  expect(screen.getByText('Delete your account?')).toBeVisible();
  expect(removeProfile).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: 'Cancel and keep my account' }),
  ).toHaveAttribute('href', '/profile/edit/account#remove');
});
