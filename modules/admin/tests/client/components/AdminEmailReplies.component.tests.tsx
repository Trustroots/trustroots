import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import axios from '@trustroots/core/http-client';
import AdminEmailReplies from '@/modules/admin/client/components/AdminEmailReplies.component';

vi.mock('@trustroots/core/http-client', () => ({
  __esModule: true,
  default: { get: vi.fn() },
}));
vi.mock('@/modules/admin/client/components/AdminHeader.component', () => ({
  __esModule: true,
  default: () => null,
}));

const get = vi.mocked(axios.get);
const checkedAt = '2026-10-31T12:00:00Z';

function checkMailbox() {
  fireEvent.click(screen.getByRole('button', { name: 'Check mailbox' }));
}

beforeEach(() => {
  get.mockReset();
});

it('checks the mailbox on demand and distinguishes missing configuration, failure and no mail', async () => {
  let finishFirst!: (value: { data: { status: 'unconfigured' } }) => void;
  get
    .mockReturnValueOnce(
      new Promise(resolve => {
        finishFirst = resolve;
      }),
    )
    .mockRejectedValueOnce(new Error('provider unavailable'))
    .mockResolvedValueOnce({
      data: { status: 'preview', checkedAt, replies: [] },
    });
  renderWithQueries(<AdminEmailReplies />);
  expect(get).not.toHaveBeenCalled();

  checkMailbox();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Check mailbox' }),
    ).toBeDisabled(),
  );
  finishFirst({ data: { status: 'unconfigured' } });
  expect(
    await screen.findByText('The reply mailbox is not configured.'),
  ).toBeVisible();
  checkMailbox();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not read the reply mailbox.',
  );
  checkMailbox();
  expect(
    await screen.findByText('No unprocessed email replies.'),
  ).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows a candidate and renders email markup as text', async () => {
  const text = '<img src="https://example.test/tracking">';
  get.mockResolvedValueOnce({
    data: {
      status: 'preview',
      checkedAt,
      replies: [
        {
          id: 'reply-1',
          sender: 'member@example.test',
          recipients: ['hello+[redacted]@example.test'],
          matching: 'candidate',
          candidates: ['member_one'],
          parseResult: 'Extracted',
          extractedText: 'Thanks!',
          sourceText: text,
        },
        {
          id: 'reply-2',
          sender: 'another@example.test',
          recipients: ['hello@example.test'],
          matching: 'unmatched',
          candidates: [],
          parseResult: 'Empty',
          extractedText: '',
          sourceText: '> quoted text',
        },
      ],
    },
  });
  renderWithQueries(<AdminEmailReplies />);
  checkMailbox();
  expect(
    await screen.findByText('Message links in email point to member_one.'),
  ).toBeVisible();
  expect(screen.getByText('unmatched')).toBeVisible();
  fireEvent.click(screen.getAllByText('Show reply')[0]);
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});
