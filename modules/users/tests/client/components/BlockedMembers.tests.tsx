import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import BlockedMembers from '@/modules/users/client/components/BlockedMembers';
import { list } from '@/modules/users/client/api/block.api';

vi.mock('@/modules/users/client/api/block.api');
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('Blocked members', () => {
  it('keeps names hidden until expanded and links only to existing history', async () => {
    vi.mocked(list).mockResolvedValueOnce([
      {
        _id: '1',
        username: 'guest',
        displayName: 'Guest',
        hasConversation: true,
      },
      { _id: '2', username: 'other', hasConversation: false },
    ]);
    renderWithQueries(<BlockedMembers viewerId="viewer" />);
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Blocked members'));
    const link = await screen.findByRole('link', {
      name: 'View past messages',
    });
    expect(link).toHaveAttribute('href', '/messages/guest');
    expect(screen.getByText('@other')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    fireEvent.click(screen.getByText('Blocked members'));
    await waitFor(() => expect(link).not.toBeInTheDocument());
  });
  it('allows retry and shows an empty list', async () => {
    vi.mocked(list)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([]);
    renderWithQueries(<BlockedMembers viewerId="viewer" />);
    fireEvent.click(screen.getByText('Blocked members'));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('You have not blocked anyone.'),
    ).toBeVisible();
  });
});
