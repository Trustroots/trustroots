import React from 'react';
import { render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import ContactPresentational from '@/modules/contacts/client/components/ContactPresentational';
import type { ContactListEntry } from '@/modules/contacts/client/types';

function makeContact(
  overrides: Partial<ContactListEntry> = {},
): ContactListEntry {
  return {
    _id: 'contact-1',
    confirmed: true,
    created: '2020-01-01T00:00:00.000Z',
    user: {
      _id: 'member-1',
      username: 'alice',
      displayName: 'Alice Example',
      locationFrom: 'Lisbon',
      locationLiving: 'Helsinki',
    },
    ...overrides,
  };
}

describe('<ContactPresentational />', () => {
  it('renders contact name and locations', () => {
    render(
      <ContactPresentational
        contact={makeContact({ metInRealLife: true })}
        situation="confirmed"
        onClickRemove={() => {}}
      />,
    );

    expect(screen.getByRole('link', { name: 'Alice Example' })).toHaveAttribute(
      'href',
      '/profile/alice',
    );
    expect(screen.getByText('@alice')).toBeVisible();
    expect(screen.getByText('Met in real life')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Helsinki' })).toHaveAttribute(
      'href',
      '/search?location=Helsinki',
    );
    expect(screen.getByRole('link', { name: 'Lisbon' })).toHaveAttribute(
      'href',
      '/search?location=Lisbon',
    );
  });

  it('shows a revoke action for a request the user sent', () => {
    const onClickRemove = vi.fn();
    render(
      <ContactPresentational
        contact={makeContact({ confirmed: false })}
        situation="unconfirmedFromMe"
        onClickRemove={onClickRemove}
      />,
    );

    expect(
      screen.getByText('Contact request sent and pending.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Revoke Request')).toBeInTheDocument();
    expect(screen.queryByText('Met in real life')).toBeNull();
  });

  it('shows confirm and decline actions for a request the user received', () => {
    render(
      <ContactPresentational
        contact={makeContact({ confirmed: false })}
        situation="unconfirmedToMe"
        onClickRemove={() => {}}
      />,
    );

    expect(
      screen.getByText('You received a contact request.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Confirm Request' }),
    ).toHaveAttribute('href', '/contact-confirm/contact-1');
    expect(screen.getByText('Decline Request')).toBeInTheDocument();
  });

  it('renders contacts whose creation timestamp is unavailable', () => {
    const { rerender } = render(
      <ContactPresentational
        contact={makeContact({ created: undefined })}
        situation="confirmed"
        onClickRemove={() => {}}
      />,
    );
    expect(
      screen.getByRole('link', { name: 'Alice Example' }),
    ).toBeInTheDocument();

    rerender(
      <ContactPresentational
        contact={makeContact({ confirmed: false, created: undefined })}
        situation="unconfirmedFromMe"
        onClickRemove={() => {}}
      />,
    );
    expect(
      screen.getByText('Contact request sent and pending.'),
    ).toBeInTheDocument();
  });
});
