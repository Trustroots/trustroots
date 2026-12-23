import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import '@/config/client/i18n';
import Avatar from '@/modules/users/client/components/Avatar.component';

type AvatarUser = React.ComponentProps<typeof Avatar>['user'] & {
  additionalProvidersData?: { facebook: { id?: string } };
};

const user: AvatarUser = {
  _id: 'user-1',
  username: 'alice',
  displayName: 'Alice',
  avatarSource: 'none',
  avatarUploaded: true,
  updated: '2026-01-02T03:04:05.000Z',
  emailHash: 'abc123',
  additionalProvidersData: {
    facebook: { id: 'fb-123' },
  },
};

describe('<Avatar />', () => {
  it('uses the default avatar when no source has been selected', () => {
    render(<Avatar user={{ username: 'fictional-member' }} link={false} />);
    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );
  });

  it('links to the user profile by default', () => {
    render(<Avatar user={user} />);

    expect(
      screen.getByRole('link', { name: 'Open user profile for Alice' }),
    ).toHaveAttribute('href', '/profile/alice');
    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );
  });

  it('uses the username when the display name is unavailable', () => {
    render(<Avatar user={{ ...user, displayName: '' }} />);

    expect(
      screen.getByRole('link', { name: 'Open user profile for alice' }),
    ).toBeInTheDocument();
  });

  it('uses the next generated local avatar size with a cache buster', () => {
    render(<Avatar user={user} source="local" size={36} link={false} />);

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/uploads-profile/user-1/avatar/64.jpg?1767323045000',
    );
  });

  it('uses local avatar URLs without cache busters when updated time is absent', () => {
    const userWithoutUpdate: AvatarUser = { ...user };
    delete userWithoutUpdate.updated;

    render(
      <Avatar user={userWithoutUpdate} source="local" size={64} link={false} />,
    );

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/uploads-profile/user-1/avatar/64.jpg?',
    );
  });

  it('uses the server-generated version for a newly published avatar set', () => {
    render(
      <Avatar
        user={{ ...user, avatarVersion: '0123456789abcdef0123456789abcdef' }}
        source="local"
        size={64}
        link={false}
      />,
    );

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/uploads-profile/user-1/avatar/0123456789abcdef0123456789abcdef/64.jpg?1767323045000',
    );
  });

  it('uses the legacy avatar path for an invalid version value', () => {
    render(
      <Avatar
        user={{ ...user, avatarVersion: '../other-user' }}
        source="local"
        size={64}
        link={false}
      />,
    );

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/uploads-profile/user-1/avatar/64.jpg?1767323045000',
    );
  });

  it('falls back to the largest generated local avatar size', () => {
    render(<Avatar user={user} source="local" size={4096} link={false} />);

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/uploads-profile/user-1/avatar/2048.jpg?1767323045000',
    );
  });

  it('uses the default avatar when local upload data is incomplete', () => {
    render(
      <Avatar
        user={{ ...user, avatarUploaded: false }}
        source="local"
        link={false}
      />,
    );

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );
  });

  it('uses gravatar with an encoded fallback image', () => {
    render(<Avatar user={user} source="gravatar" size={128} link={false} />);

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      'https://gravatar.com/avatar/abc123?s=128&d=https%3A%2F%2Ftrustroots.org%2Fimg%2Favatar.png',
    );
  });

  it('uses the public host only for a retained Gravatar', () => {
    const settings = window.settings;
    window.settings = { gravatarFallbackHost: 'photos.example.org' };
    try {
      const { rerender } = render(
        <Avatar user={{ ...user, avatarSource: 'gravatar' }} link={false} />,
      );
      const image = screen.getByRole('presentation', { hidden: true });
      expect(image).toHaveAttribute(
        'src',
        'https://gravatar.com/avatar/abc123?s=256&d=https%3A%2F%2Fphotos.example.org%2Fimg%2Favatar.png',
      );

      rerender(<Avatar user={user} link={false} />);
      expect(image).toHaveAttribute('src', '/img/avatar.png?none');
    } finally {
      window.settings = settings;
    }
  });

  it.each([
    'localhost',
    '127.0.0.1',
    'photos.internal',
    'photos.example.org:3000',
    'photos.example.org/other?query',
  ])('keeps the public default for an unsuitable host %s', host => {
    const settings = window.settings;
    window.settings = { gravatarFallbackHost: host };
    try {
      render(<Avatar user={user} source="gravatar" link={false} />);
      const image = screen.getByRole('presentation', { hidden: true });
      expect(image).toHaveAttribute(
        'src',
        'https://gravatar.com/avatar/abc123?s=256&d=https%3A%2F%2Ftrustroots.org%2Fimg%2Favatar.png',
      );
    } finally {
      window.settings = settings;
    }
  });

  it('uses the default avatar for retired Facebook sources even with an id', () => {
    render(<Avatar user={user} source="facebook" size={64} link={false} />);

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );
    expect(screen.getByRole('presentation', { hidden: true })).toHaveClass(
      'avatar-none',
    );
  });

  it('uses the default avatar for a stored Facebook selection', () => {
    render(<Avatar user={{ ...user, avatarSource: 'facebook' }} />);
    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );
  });

  it('uses the default avatar when remote avatar identifiers are missing', () => {
    const remoteUser: AvatarUser = {
      ...user,
      additionalProvidersData: { facebook: {} },
      emailHash: '',
    };

    const { rerender } = render(
      <Avatar user={remoteUser} source="facebook" link={false} />,
    );

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );

    rerender(<Avatar user={remoteUser} source="gravatar" link={false} />);

    expect(screen.getByRole('presentation', { hidden: true })).toHaveAttribute(
      'src',
      '/img/avatar.png?none',
    );
  });

  it('omits the profile link and forwards click handlers', () => {
    const onClick = vi.fn();

    const { container } = render(
      <Avatar user={user} link={false} onClick={onClick} />,
    );

    expect(container.querySelector('a')).not.toBeInTheDocument();
    const avatar = screen.getByRole('button', {
      name: /open profile picture/i,
    });
    fireEvent.click(avatar);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('names an interactive avatar using the username when the display name is missing', () => {
    const onClick = vi.fn();
    render(
      <Avatar
        user={{ username: 'fictional-member' }}
        link={false}
        onClick={onClick}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Open profile picture of fictional-member',
      }),
    );
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
