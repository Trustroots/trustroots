import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import MemberFlag from '../../../client/components/MemberFlag.component';
import * as api from '../../../client/api/support.api';
vi.mock('../../../client/api/support.api');
const setFlag = vi.mocked(api.setMemberFlag);
afterEach(() => vi.resetAllMocks());
it('waits for persistence and preserves all other roles when removing a flag', async () => {
  let resolve!: () => void;
  setFlag.mockReturnValue(
    new Promise<void>(yes => {
      resolve = yes;
    }),
  );
  const changed = vi.fn();
  renderWithQueries(
    <MemberFlag
      member={{ _id: 'member-1', roles: ['user', 'flagged', 'support-team'] }}
      onChanged={changed}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove flag' }));
  await waitFor(() => expect(screen.getByRole('button')).toBeDisabled());
  expect(changed).not.toHaveBeenCalled();
  await act(async () => resolve());
  expect(setFlag).toHaveBeenCalledWith('member-1', false);
  expect(changed).toHaveBeenCalledWith(['user', 'support-team']);
});
it('adds a follow-up flag', async () => {
  setFlag.mockResolvedValue(undefined);
  const changed = vi.fn();
  renderWithQueries(
    <MemberFlag
      member={{ _id: 'member-1', roles: ['user'] }}
      onChanged={changed}
    />,
  );
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Flag for follow-up' })),
  );
  expect(changed).toHaveBeenCalledWith(['user', 'flagged']);
});
it('keeps the prior state on failure and permits retry', async () => {
  setFlag
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(undefined);
  const changed = vi.fn();
  renderWithQueries(
    <MemberFlag
      member={{ _id: 'member-1', roles: ['user'] }}
      onChanged={changed}
    />,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not update the flag.',
  );
  expect(changed).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole('button')));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
