import React from 'react';
import { render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import Monkeybox from '@/modules/users/client/components/Monkeybox';
import type LanguageList from '@/modules/users/client/components/LanguageList';

vi.mock('@/modules/users/client/components/LanguageList', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockLanguageList({
    languages = [],
  }: React.ComponentProps<typeof LanguageList>) {
    return (
      <ul>
        {languages.map(language => (
          <li key={language}>{`language-${language}`}</li>
        ))}
      </ul>
    );
  }

  return { default: MockLanguageList };
});

type MonkeyboxUser = React.ComponentProps<typeof Monkeybox>['user'];

type MonkeyboxTribe = MonkeyboxUser['member'][number]['tribe'];
const tribeWithoutCount: Omit<MonkeyboxTribe, 'count'> = {
  _id: 'tribe-1',
  slug: 'hitchhikers',
  label: 'Hitchhikers',
};
// Preserve the original sparse API fixture: this component only reads these
// fields, and the missing count is part of the runtime shape under test.
const tribe = tribeWithoutCount as MonkeyboxTribe;

function makeUser(overrides: Partial<MonkeyboxUser> = {}): MonkeyboxUser {
  return {
    _id: 'alice',
    username: 'alice',
    displayName: 'Alice Example',
    languages: ['en'],
    member: [{ tribe, joinReason: 'To meet fellow travellers.' }],
    memberIds: [],
    ...overrides,
  };
}

describe('<Monkeybox />', () => {
  it('renders the user, living location, languages, and tribes in common', () => {
    const otherUser: MonkeyboxUser = {
      _id: 'bob',
      username: 'bob',
      displayName: 'Bob Example',
      memberIds: ['tribe-1'],
      member: [],
      languages: [],
    };

    render(
      <Monkeybox
        user={makeUser({ locationLiving: 'Example Harbour' })}
        otherUser={otherUser}
      />,
    );

    expect(
      screen.getByRole('link', { name: /^Alice Example\s*@alice$/ }),
    ).toHaveAttribute('href', '/profile/alice');
    expect(screen.getByText('Lives in Example Harbour')).toBeInTheDocument();
    expect(screen.getByText('Languages')).toBeInTheDocument();
    expect(screen.getByText('language-en')).toBeInTheDocument();
    expect(screen.getByText('Circles in common')).toBeInTheDocument();
    expect(screen.getByText('To meet fellow travellers.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Hitchhikers' })).toHaveAttribute(
      'href',
      '/circles/hitchhikers',
    );
  });

  it.each([undefined, '   '])(
    'hides absent details when the living location is %j',
    locationLiving => {
      const otherUser: MonkeyboxUser = {
        _id: 'charlie',
        username: 'charlie',
        displayName: 'Charlie Example',
        memberIds: [],
        member: [],
        languages: [],
      };

      render(
        <Monkeybox
          user={makeUser({
            languages: [],
            member: [{ tribe }],
            locationLiving,
          })}
          otherUser={otherUser}
        />,
      );

      expect(screen.queryByText('Circles in common')).not.toBeInTheDocument();
      expect(screen.queryByText('Languages')).not.toBeInTheDocument();
      expect(screen.queryByText(/Lives in/)).not.toBeInTheDocument();
    },
  );
});
