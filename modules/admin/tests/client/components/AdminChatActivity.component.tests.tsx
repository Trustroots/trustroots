import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import http from '@trustroots/core/http-client';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import AdminChatActivity from '../../../client/components/AdminChatActivity.component';

afterEach(() => vi.restoreAllMocks());

it('refreshes after a failed request and distinguishes messages, empty rooms and relay failures', async () => {
  vi.spyOn(http, 'get')
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({
      data: [
        { room: 'hackers', activity: { count: 2, latest: 1700000000 } },
        { room: 'volunteering', activity: { count: 0, latest: null } },
        { room: 'radio', activity: null },
      ],
    });
  renderWithQueries(<AdminChatActivity />);
  expect(screen.getByText('Loading chat activity…')).toBeVisible();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load chat activity',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Refresh chat activity' }),
  );
  expect(
    await screen.findByRole('link', { name: 'Volunteers' }),
  ).toHaveAttribute('href', '/volunteers');
  expect(screen.getByRole('link', { name: 'Hackers' })).toHaveAttribute(
    'href',
    '/circles/hackers',
  );
  expect(screen.getByText('2')).toBeVisible();
  expect(screen.getByRole('time')).toHaveAttribute(
    'datetime',
    '2023-11-14T22:13:20.000Z',
  );
  expect(screen.getByText('No messages')).toBeVisible();
  expect(screen.getByText('Unavailable')).toBeVisible();
});
