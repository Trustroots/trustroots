import React, { type PropsWithChildren } from 'react';
import { screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import '@/config/client/i18n';
import Team from '@/modules/pages/client/components/Team.component';
import { getVolunteers } from '@/modules/pages/client/api/volunteers.api';

vi.mock('@/modules/pages/client/api/volunteers.api');

vi.mock('@/modules/core/client/components/Board', async () => {
  const actualReact = await vi.importActual<typeof import('react')>('react');
  function MockBoard({ children }: PropsWithChildren) {
    return actualReact.createElement('div', null, children);
  }
  return { default: MockBoard };
});

const loggedInUser: NonNullable<React.ComponentProps<typeof Team>['user']> = {
  _id: 'member-1',
  username: 'sample-member',
  displayName: 'Sample Member',
};
const getVolunteersMock = vi.mocked(getVolunteers);

afterEach(() => {
  vi.clearAllMocks();
});

describe('<Team />', () => {
  it('renders fetched volunteers and alumni', async () => {
    getVolunteersMock.mockResolvedValueOnce({
      volunteers: [
        { _id: 'v1', username: 'sample-volunteer', firstName: 'Alex' },
      ],
      alumni: [
        { _id: 'alumni-1', username: 'sample-alumnus', firstName: 'Sam' },
      ],
    });

    renderWithQueries(<Team user={loggedInUser} />);

    expect(await screen.findByRole('link', { name: /Alex/ })).toHaveAttribute(
      'href',
      '/profile/sample-volunteer',
    );
    expect(screen.getByRole('link', { name: 'Sam' })).toHaveAttribute(
      'href',
      '/profile/sample-alumnus',
    );
    expect(screen.getByText('Trustroots Team')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Alex' })).toHaveAttribute(
      'src',
      expect.stringContaining('/api/users/v1/avatar?size=256'),
    );
  });

  it('shows loading state while volunteers are being fetched', async () => {
    let resolveVolunteers!: (
      response: Awaited<ReturnType<typeof getVolunteers>>,
    ) => void;
    const pending = new Promise<Awaited<ReturnType<typeof getVolunteers>>>(
      resolve => {
        resolveVolunteers = resolve;
      },
    );
    getVolunteersMock.mockReturnValueOnce(pending);

    renderWithQueries(<Team user={loggedInUser} />);

    expect(await screen.findByText('Wait a moment…')).toBeInTheDocument();

    resolveVolunteers({
      volunteers: [
        { _id: 'volunteer-1', username: 'sample-volunteer', firstName: 'Alex' },
      ],
      alumni: [],
    });

    expect(await screen.findByRole('link', { name: /Alex/ })).toHaveAttribute(
      'href',
      '/profile/sample-volunteer',
    );
  });

  it('shows a join button for logged-out visitors', async () => {
    getVolunteersMock.mockResolvedValueOnce({ volunteers: [], alumni: [] });

    renderWithQueries(<Team user={null} />);

    await waitFor(() => expect(getVolunteersMock).toHaveBeenCalled());

    expect(
      screen.getByRole('link', { name: 'Join Trustroots' }),
    ).toHaveAttribute('href', '/signup');
  });

  it('uses username and fallback avatar for logged-out volunteer and alumni entries', async () => {
    getVolunteersMock.mockResolvedValueOnce({
      volunteers: [{ _id: 'volunteer-2', username: 'sample-helper' }],
      alumni: [{ _id: 'alumni-2', username: 'sample-alumnus' }],
    });

    renderWithQueries(<Team user={null} />);

    expect(
      await screen.findByRole('link', { name: /sample-helper/ }),
    ).toHaveAttribute('href', '/profile/sample-helper');
    expect(screen.getByRole('img', { name: 'sample-helper' })).toHaveAttribute(
      'src',
      '/img/avatar.png',
    );
    expect(
      screen.getByRole('link', { name: 'sample-alumnus' }),
    ).toHaveAttribute('href', '/profile/sample-alumnus');
  });
});
