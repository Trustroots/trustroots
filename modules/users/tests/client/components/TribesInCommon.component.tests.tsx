import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';

import '@/config/client/i18n';
import TribesInCommon from '@/modules/users/client/components/TribesInCommon.component';
import type { TribeMembership } from '@/modules/users/client/types';

const memberships: TribeMembership[] = [
  {
    tribe: { _id: 'tribe-1', slug: 'cyclists', label: 'Cyclists', count: 1 },
    joinReason: 'To share quiet routes.',
  },
  {
    tribe: { _id: 'tribe-2', slug: 'hikers', label: 'Hikers', count: 1 },
    joinReason: 'To find local trails.',
  },
  { tribe: { _id: 'tribe-3', slug: 'artists', label: 'Artists', count: 1 } },
];

describe('TribesInCommon', () => {
  it('uses empty lists by default', () => {
    const { container } = render(<TribesInCommon />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when there are no circles in common', () => {
    const { container } = render(
      <TribesInCommon memberIds={['tribe-9']} memberships={memberships} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('lists shared circles with links', () => {
    const { container } = render(
      <TribesInCommon
        memberIds={['tribe-1', 'tribe-3']}
        memberships={memberships}
      />,
    );

    const [cyclists] = screen.getAllByRole('listitem');
    expect(within(cyclists).getByText('To share quiet routes.')).toBeVisible();
    expect(screen.queryByText('To find local trails.')).not.toBeInTheDocument();
    expect(container.firstChild).toHaveClass('profile-tribes-common');
    expect(screen.getByText('Circles in common')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cyclists' })).toHaveAttribute(
      'href',
      '/circles/cyclists',
    );
    expect(screen.getByRole('link', { name: 'Artists' })).toHaveAttribute(
      'href',
      '/circles/artists',
    );
    expect(
      screen.queryByRole('link', { name: 'Hikers' }),
    ).not.toBeInTheDocument();
  });

  it('expands and collapses a long list of shared circles', () => {
    const circles = Array.from({ length: 9 }, (_, i) => ({
      tribe: {
        _id: String(i),
        slug: 'circle-' + i,
        label: 'Circle ' + i,
        count: 1,
      },
    }));
    render(
      <TribesInCommon
        memberships={circles}
        memberIds={circles.map(({ tribe }) => tribe._id)}
      />,
    );
    expect(screen.getAllByRole('link')).toHaveLength(4);
    const toggle = screen.getByRole('button', {
      name: 'Show 5 more',
      expanded: false,
    });
    fireEvent.click(toggle);
    expect(screen.getAllByRole('link')).toHaveLength(9);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show less', expanded: true }),
    );
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });
});
