import React from 'react';
import { act, screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import '@/config/client/i18n';
import { read as readCircles } from '@/modules/tribes/client/api/tribes.api';
import AboutMe from '@/modules/users/client/components/AboutMe.component';
import type { UserProfile } from '@/modules/users/client/types';

vi.mock('@/modules/tribes/client/api/tribes.api', () => ({
  read: vi.fn(),
}));

const readCirclesMock = vi.mocked(readCircles);

type AboutMeProfile = Pick<UserProfile, 'description'>;
const describedProfile: AboutMeProfile = {
  description:
    '<p>I host travelers, share meals, and like showing people around.</p>',
};

describe('<AboutMe readCircles={readCirclesMock} />', () => {
  afterEach(() => readCirclesMock.mockReset());

  it('renders the profile description without the completion prompt', () => {
    renderWithQueries(
      <AboutMe
        readCircles={readCirclesMock}
        isSelf
        profile={describedProfile}
        profileMinimumLength={20}
      />,
    );

    expect(
      screen.getByText(
        'I host travelers, share meals, and like showing people around.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        'Your profile description should be longer so that you can send messages.',
      ),
    ).not.toBeInTheDocument();
    expect(readCirclesMock).not.toHaveBeenCalled();
  });

  it('links matching circle hashtags and keeps other text and formatting', async () => {
    const slugs = ['hackers', 'hitchhikers', 'musicians', 'remote-workers'];
    readCirclesMock.mockResolvedValue(
      slugs.map(slug => ({ _id: slug, slug, label: slug, count: 0 })),
    );
    renderWithQueries(
      <AboutMe
        readCircles={readCirclesMock}
        isSelf={false}
        profile={{
          description:
            '<p><b>#hackers</b> #hitchhikers and #musicians very welcome. (#Remote-workers), #unknown, #hackerspace, https://example.org/#hackers <a href="/safety">Existing link</a></p>',
        }}
        profileMinimumLength={20}
      />,
    );

    await screen.findByRole('link', { name: '#hackers' });
    expect(readCirclesMock).toHaveBeenCalledWith({ limit: 0 });
    expect(screen.getAllByRole('link')).toHaveLength(4);
    for (const [index, name] of [
      '#hackers',
      '#hitchhikers',
      '#musicians',
      '#Remote-workers',
    ].entries()) {
      expect(screen.getByRole('link', { name })).toHaveAttribute(
        'href',
        `/circles/${slugs[index]}`,
      );
    }
    expect(
      screen.getByRole('link', { name: '#hackers' }).closest('b'),
    ).toBeInTheDocument();
    expect(screen.getByText(/#unknown, #hackerspace/)).toBeInTheDocument();
    expect(screen.getByText(/Existing link/)).toBeInTheDocument();
  });

  it('links matching hashtags throughout a long description on initial view', async () => {
    readCirclesMock.mockResolvedValue(
      ['hackers', 'hackerspace'].map(slug => ({
        _id: slug,
        slug,
        label: slug,
        count: 0,
      })),
    );
    renderWithQueries(
      <AboutMe
        readCircles={readCirclesMock}
        isSelf={false}
        profile={{
          description: `<p>#hackers ${'Fictional filler. '.repeat(120)}</p><p>#hackerspace</p>`,
        }}
        profileMinimumLength={20}
      />,
    );

    await screen.findByRole('link', { name: '#hackers' });
    expect(screen.getByRole('link', { name: '#hackerspace' })).toHaveAttribute(
      'href',
      '/circles/hackerspace',
    );
  });

  it('keeps hashtags readable if the circle directory is unavailable', async () => {
    readCirclesMock.mockRejectedValue(new Error('Directory unavailable'));
    await act(async () => {
      renderWithQueries(
        <AboutMe
          readCircles={readCirclesMock}
          isSelf={false}
          profile={{ description: '<p>Welcome, #hackers.</p>' }}
          profileMinimumLength={20}
        />,
      );
    });
    expect(screen.getByText('Welcome, #hackers.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the empty description placeholder', () => {
    renderWithQueries(
      <AboutMe
        readCircles={readCirclesMock}
        isSelf
        profile={{}}
        profileMinimumLength={20}
      />,
    );

    expect(
      screen.getByLabelText(
        'Member has not written description about themself.',
      ),
    ).toBeInTheDocument();
  });

  it('reminds the current member that a short description limits messaging', () => {
    renderWithQueries(
      <AboutMe
        readCircles={readCirclesMock}
        isSelf
        profile={{ description: 'I like trains.' }}
        profileMinimumLength={20}
      />,
    );
    expect(
      screen.getByText(
        'Your profile description should be longer so that you can send messages.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Fill your profile' }),
    ).toHaveAttribute('href', '/profile/edit');
  });

  it("does not prompt visitors to fill someone else's profile", () => {
    const profile: AboutMeProfile = {};
    renderWithQueries(
      <AboutMe
        readCircles={readCirclesMock}
        isSelf={false}
        profile={profile}
        profileMinimumLength={20}
      />,
    );

    expect(
      screen.queryByText(
        'Your profile description should be longer so that you can send messages.',
      ),
    ).not.toBeInTheDocument();
  });
});
