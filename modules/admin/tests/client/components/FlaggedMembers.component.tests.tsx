import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import FlaggedMembers from '../../../client/components/FlaggedMembers.component';
import * as api from '../../../client/api/support.api';
vi.mock('../../../client/components/AdminHeader.component', () => ({
  default: () => null,
}));
vi.mock('../../../client/api/support.api');
const load = vi.mocked(api.load);
const data = {
  items: [
    {
      _id: 'member-1',
      username: 'fictional-member',
      displayName: 'Fictional Member',
      public: true,
      roles: ['user', 'flagged'],
    },
  ],
  page: 1,
  hasMore: true,
};
afterEach(() => vi.resetAllMocks());
it('shows flagged member links and pages through results', async () => {
  load.mockResolvedValueOnce(data);
  renderWithQueries(<FlaggedMembers />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading flagged members',
  );
  const table = await screen.findByRole('table');
  expect(table).toHaveTextContent('Flagged for follow-up');
  expect(
    screen.getByRole('link', { name: 'fictional-member (Fictional Member)' }),
  ).toHaveAttribute('href', '/admin/support/member/fictional-member');
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  load.mockResolvedValueOnce({ ...data, page: 2, hasMore: false });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText('Page 2');
  expect(load).toHaveBeenLastCalledWith(
    '/api/admin/support-flagged-members?page=2',
  );
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  load.mockResolvedValueOnce(data);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await screen.findByText('Page 1');
});
it('shows empty results', async () => {
  load.mockResolvedValue({ items: [], page: 1, hasMore: false });
  renderWithQueries(<FlaggedMembers />);
  expect(
    await screen.findByText('No flagged members on this page.'),
  ).toBeVisible();
});
it('shows failures', async () => {
  load.mockRejectedValue(new Error('offline'));
  renderWithQueries(<FlaggedMembers />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load flagged members.',
  );
});
