import React from 'react';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import SupportInbox, {
  SupportMemberPage,
  SupportMemberSearchPage,
  SupportMessageReviewPage,
} from '../../../client/components/Support.component';
import * as api from '../../../client/api/support.api';
import { setUserRole } from '../../../client/api/users.api';
import type { SupportRequest } from '../../../client/api/support.api';
import { setViewer } from '@/testutils/client/auth.testutil';

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('../../../client/api/support.api', () => ({
  load: vi.fn(),
  resendSignupConfirmation: vi.fn(),
  setStatus: vi.fn(),
  listRequests: vi.fn(),
  loadConversation: vi.fn(),
  sendReply: vi.fn(),
  retryReply: vi.fn(),
  setMemberFlag: vi.fn(),
}));
vi.mock('../../../client/api/users.api');
vi.mock('../../../client/components/AdminHeader.component', () => ({
  default: function Header() {
    return <nav>Staff navigation</nav>;
  },
}));
vi.mock('../../../client/components/AdminNotes', () => ({
  default: function Notes({ id }: { id: string }) {
    return <div>Notes for {id}</div>;
  },
}));
vi.mock('../../../client/components/NetworkConnections.component', () => ({
  NetworkConnectionsPanel: () => <div>External connection history</div>,
}));

const load = vi.mocked(api.load);
const setStatus = vi.mocked(api.setStatus);
const listRequests = vi.mocked(api.listRequests);
const loadConversation = vi.mocked(api.loadConversation);
const sendReply = vi.mocked(api.sendReply);
const retryReply = vi.mocked(api.retryReply);
const report = {
  _id: 'report-1',
  category: 'reportMember',
  user: 'reporter-1',
  reportedUser: 'target-1',
  username: 'fictional-reporter',
  reportMember: 'fictional-target',
  email: 'reporter@example.test',
  sent: '2026-01-02T12:00:00Z',
  message: 'Fictional safety concern.',
  status: 'open',
};
const member = {
  _id: 'target-1',
  username: 'fictional-target',
  displayName: 'Fictional Member',
  roles: ['user', 'suspended', 'shadowban'],
  public: false,
  email: 'member@example.test',
  emailTemporary: 'member@example.test',
  pendingDeletion: true,
  description: '<p>Profile text</p>',
  locationLiving: 'Fictional place',
  locationFrom: 'Fictional origin',
  languages: ['eng'],
};

beforeEach(() => {
  vi.resetAllMocks();
  setStatus.mockResolvedValue(undefined);
  listRequests.mockImplementation(async filters => {
    const query = new URLSearchParams({
      status: filters.status,
      page: String(filters.page),
    });
    if (filters.category) query.set('category', filters.category);
    if (filters.q) query.set('q', filters.q);
    const value = (await load(`/api/admin/support?${query.toString()}`)) as {
      items: SupportRequest[];
      page?: number;
      hasMore?: boolean;
      total?: number;
      matchingTotal?: number;
      unconfirmedCount?: number;
      statusCounts?: Record<string, number>;
    };
    return {
      ...value,
      page: value.page || filters.page,
      hasMore: Boolean(value.hasMore),
      total: value.total ?? value.items?.length ?? 0,
      matchingTotal: value.matchingTotal ?? value.items?.length ?? 0,
      statusCounts: {
        new: 0,
        open: 0,
        pending: 0,
        hold: 0,
        solved: 0,
        closed: 0,
        ...value.statusCounts,
      },
      ...(value.unconfirmedCount !== undefined
        ? { unconfirmedCount: value.unconfirmedCount }
        : {}),
    };
  });
  loadConversation.mockResolvedValue({
    items: [
      {
        _id: 'initial-report-1',
        request: 'report-1',
        direction: 'inbound',
        kind: 'initial',
        body: report.message,
        createdAt: report.sent,
        deliveryState: 'received',
      },
    ],
    page: 1,
    hasMore: false,
  });
  sendReply.mockResolvedValue({
    _id: 'reply-1',
    request: 'report-1',
    direction: 'outbound',
    kind: 'reply',
    body: 'Fictional response',
    createdAt: report.sent,
    authorName: 'Fictional Support',
    deliveryState: 'queued',
  });
  retryReply.mockResolvedValue({
    _id: 'reply-1',
    request: 'report-1',
    direction: 'outbound',
    kind: 'reply',
    body: 'Fictional response',
    createdAt: report.sent,
    authorName: 'Fictional Support',
    deliveryState: 'queued',
  });
  window.history.replaceState({}, '', '/admin/support');
});
afterEach(() => {
  setViewer(null);
});

test('renders paginated outgoing messages and retries a failed review load', async () => {
  const windowStart = '2026-01-02T12:00:00.000Z';
  const windowEnd = '2026-01-02T13:00:00.000Z';
  load
    .mockRejectedValueOnce(new Error('Request failed'))
    .mockResolvedValueOnce({
      page: 1,
      hasMore: true,
      windowStart,
      windowEnd,
      items: [
        {
          _id: 'message-1',
          userTo: { username: 'fictional-recipient' },
          created: windowStart,
          content: '<p>Fictional message</p>',
          shadowHidden: true,
        },
        { _id: 'message-2', userTo: null, created: windowEnd },
      ],
    })
    .mockResolvedValueOnce({
      page: 2,
      hasMore: false,
      windowStart,
      windowEnd,
      items: [],
    });
  renderWithQueries(<SupportMessageReviewPage id="review-1" />);
  expect(await screen.findByRole('alert')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Fictional message')).toBeVisible();
  expect(screen.getByText(/To fictional-recipient/)).toBeVisible();
  expect(screen.getByText(/To Deleted member/)).toBeVisible();
  expect(screen.getByText('Hidden message')).toBeVisible();
  expect(
    screen.getAllByText('2026-01-02 12:00', { selector: 'time' }),
  ).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('No outgoing messages found.')).toBeVisible();
  expect(load).toHaveBeenLastCalledWith(
    '/api/admin/support-message-reviews/review-1?page=2',
  );
});

test('reviews repeat groups with counts, pagination and retry', async () => {
  const windowStart = '2026-01-02T12:00:00.000Z';
  const windowEnd = '2026-01-02T13:00:00.000Z';
  const emptyPage = { windowStart, windowEnd, items: [], hasMore: false };
  load
    .mockResolvedValueOnce({ ...emptyPage, page: 1 })
    .mockRejectedValueOnce(new Error('Request failed'))
    .mockResolvedValueOnce({
      ...emptyPage,
      page: 1,
      hasMore: true,
      items: [
        {
          content: '<p>Fictional repeated message</p>',
          sendCount: 5,
          recipientCount: 3,
          firstSent: windowStart,
          lastSent: windowEnd,
        },
      ],
    })
    .mockResolvedValueOnce({ ...emptyPage, page: 2 });

  renderWithQueries(<SupportMessageReviewPage id="review-1" />);
  await screen.findByText('No outgoing messages found.');
  fireEvent.click(screen.getByRole('button', { name: 'Repeated messages' }));
  const repeats = within(
    screen.getByRole('region', { name: 'Repeated messages' }),
  );
  expect(await repeats.findByRole('alert')).toBeVisible();
  fireEvent.click(repeats.getByRole('button', { name: 'Retry' }));
  expect(await repeats.findByText('Fictional repeated message')).toBeVisible();
  expect(repeats.getByText('5 sends · 3 recipients')).toBeVisible();
  fireEvent.click(repeats.getByRole('button', { name: 'Next' }));
  expect(await repeats.findByText('No repeated messages found.')).toBeVisible();
  expect(load).toHaveBeenLastCalledWith(
    '/api/admin/support-message-reviews/review-1/repeated-messages?page=2',
  );
  load.mockResolvedValueOnce({ ...emptyPage, page: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Outgoing messages' }));
  expect(await screen.findByText('No outgoing messages found.')).toBeVisible();
});

test('triages a report and opens the investigation views, including repeats after resolution', async () => {
  let resolved = false;
  const repeatedMessagesPath =
    '/api/admin/support/report-1/repeated-messages?page=1';
  load.mockImplementation(async path => {
    if (path === repeatedMessagesPath)
      return {
        items: [
          {
            content: '<p>Repeated fictional message</p>',
            sendCount: 4,
            recipientCount: 3,
            firstSent: report.sent,
            lastSent: report.sent,
          },
        ],
        hasMore: false,
      };
    if (path.includes('/messages'))
      return {
        items: [
          {
            _id: 'message',
            created: report.sent,
            userFrom: { username: 'fictional-target' },
            userTo: null,
            content: '<p>Hidden context</p>',
            shadowHidden: true,
          },
        ],
        hasMore: false,
      };
    if (path.includes('/experiences'))
      return {
        items: [
          {
            _id: 'experience',
            created: report.sent,
            userFrom: null,
            userTo: { username: 'fictional-reporter' },
            feedbackPublic: 'Unpublished feedback',
            recommend: 'no',
            public: false,
          },
        ],
        hasMore: false,
      };
    if (path === '/api/admin/support/report-1')
      return {
        ...report,
        status: resolved ? 'resolved' : 'open',
        subject: 'Fictional support subject',
        lastActivityAt: report.sent,
      };
    return { items: [report], hasMore: true };
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  expect(await screen.findByText(report.message)).toBeInTheDocument();
  expect(screen.getByText('Fictional support subject')).toBeInTheDocument();
  expect(screen.getByText('Last activity')).toBeInTheDocument();
  const queue = screen.getByRole('region', { name: 'Request queue' });
  expect(
    within(queue).getByRole('button', { name: /fictional-reporter/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  const details = screen.getByRole('region', { name: 'Support request' });
  expect(within(details).getByText(report.email)).toBeInTheDocument();
  expect(within(details).getByText('Received')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Reported account and notes' }),
  ).toHaveAttribute('href', '/admin/support/member/target-1');
  fireEvent.click(screen.getByRole('button', { name: 'View conversation' }));
  expect(await screen.findByText('Hidden context')).toBeInTheDocument();
  expect(screen.getByText('Hidden message')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View experiences' }));
  expect(await screen.findByText('Unpublished feedback')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'View experiences' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('button', { name: 'View conversation' }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(
    screen.getByText('Unpublished · Recommendation: no'),
  ).toBeInTheDocument();
  resolved = true;
  fireEvent.click(screen.getByRole('button', { name: 'Mark solved' }));
  await screen.findByRole('button', { name: 'Reopen request' });
  expect(setStatus).toHaveBeenCalledWith('report-1', 'solved');
  expect(load).not.toHaveBeenCalledWith(repeatedMessagesPath);
  const repeatedMessages = screen.getByRole('button', {
    name: 'Repeated messages',
  });
  fireEvent.click(repeatedMessages);
  const repeats = within(
    screen.getByRole('region', { name: 'Repeated messages' }),
  );
  expect(await repeats.findByText('Repeated fictional message')).toBeVisible();
  expect(repeats.getByText('4 sends · 3 recipients')).toBeVisible();
  expect(repeatedMessages).toHaveAttribute('aria-pressed', 'true');
  expect(load).toHaveBeenCalledWith(repeatedMessagesPath);
  resolved = false;
  fireEvent.click(screen.getByRole('button', { name: 'Reopen request' }));
  await screen.findByRole('button', { name: 'Mark solved' });
  expect(setStatus).toHaveBeenCalledWith('report-1', 'open');
  fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[0]);
  await waitFor(() =>
    expect(load).toHaveBeenCalledWith(
      '/api/admin/support?status=unresolved&page=2',
    ),
  );
  fireEvent.click(
    await within(queue).findByRole('button', { name: 'Previous' }),
  );
  fireEvent.change(document.getElementById('support-status')!, {
    target: { value: 'solved' },
  });
  fireEvent.change(screen.getByLabelText('Category'), {
    target: { value: 'reportMember' },
  });
  await waitFor(() =>
    expect(load).toHaveBeenCalledWith(
      '/api/admin/support?status=solved&page=1&category=reportMember',
    ),
  );
});

test('shows linked account roles and renders support dates in UTC', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    if (path === '/api/admin/support/report-1/messages?page=1')
      return {
        items: [
          {
            _id: 'message-1',
            created: report.sent,
            userFrom: { username: 'fictional-target' },
            userTo: { username: 'fictional-reporter' },
            content: 'Fictional conversation text',
          },
        ],
        hasMore: false,
      };
    if (path === '/api/admin/support-members/reporter-1')
      return {
        ...member,
        _id: 'reporter-1',
        username: 'renamed-current-reporter',
        roles: ['user', 'admin', 'support-team', 'welcome-team'],
      };
    if (path === '/api/admin/support-members/target-1')
      return { ...member, username: 'renamed-current-target' };
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await waitFor(() =>
    expect(screen.getAllByText('2026-01-02 12:00')).toHaveLength(2),
  );
  await screen.findByText('admin', { exact: true });
  expect(
    screen.getByRole('group', { name: 'Reporter account status' }),
  ).toHaveTextContent('admin');
  expect(
    screen.getByRole('group', { name: 'Reporter account status' }),
  ).toHaveTextContent('Support team');
  expect(
    screen.getByRole('group', { name: 'Reporter account status' }),
  ).toHaveTextContent('Greeter');
  expect(
    await screen.findByText('suspended', { exact: true }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Reported member account status' }),
  ).toHaveTextContent('shadowban');
  const details = screen.getByRole('region', { name: 'Support request' });
  expect(
    within(details).getAllByRole('link', { name: 'fictional-reporter' })[0],
  ).toHaveAttribute('href', '/admin/user/fictional-reporter');
  expect(
    within(details).getByRole('link', { name: 'fictional-target' }),
  ).toHaveAttribute('href', '/admin/user/fictional-target');
  expect(
    screen.getByRole('link', { name: 'Reporter account and notes' }),
  ).toHaveAttribute('href', '/admin/support/member/renamed-current-reporter');
  expect(
    screen.getByRole('link', { name: 'Reported account and notes' }),
  ).toHaveAttribute('href', '/admin/support/member/renamed-current-target');
  fireEvent.click(screen.getByRole('button', { name: 'View conversation' }));
  await waitFor(() =>
    expect(screen.getAllByText('2026-01-02 12:00')).toHaveLength(3),
  );
});

test('links the original request sender to their admin user page', async () => {
  const username = 'fictional/reporter name';
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return { ...report, username };
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );

  const conversation = await screen.findByRole('region', {
    name: 'Support conversation',
  });
  const senderLink = await within(conversation).findByRole('link', {
    name: username,
  });
  expect(senderLink).toHaveAttribute(
    'href',
    '/admin/user/fictional%2Freporter%20name',
  );
  expect(senderLink.closest('strong')).not.toBeNull();
  expect(
    within(conversation).getByText('2026-01-02 12:00'),
  ).toBeInTheDocument();
});

test('retries failed case status and falls back to the reporter id link', async () => {
  let reporterAttempts = 0;
  let failReporterLookup: ((error: Error) => void) | undefined;
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1')
      return { ...report, username: undefined };
    if (path === '/api/admin/support-members/reporter-1') {
      reporterAttempts += 1;
      if (reporterAttempts === 1)
        return new Promise((_, reject) => {
          failReporterLookup = reject;
        });
      return { ...member, _id: 'reporter-1', username: 'fictional-reporter' };
    }
    if (path === '/api/admin/support-members/target-1') return member;
    return { items: [{ ...report, username: undefined }], hasMore: false };
  });

  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /reporter@example\.test · Report a member/,
    }),
  );
  const conversation = await screen.findByRole('region', {
    name: 'Support conversation',
  });
  expect(
    await within(conversation).findByText('reporter@example.test', {
      selector: 'strong',
    }),
  ).toBeInTheDocument();
  expect(
    within(conversation).queryByRole('link', {
      name: 'reporter@example.test',
    }),
  ).not.toBeInTheDocument();
  const reporterStatus = await screen.findByRole('group', {
    name: 'Reporter account status',
  });
  expect(
    within(reporterStatus).getByRole('link', {
      name: 'Reporter account and notes',
    }),
  ).toHaveAttribute('href', '/admin/support/member/reporter-1');
  await act(async () => failReporterLookup?.(new Error('Unavailable')));
  await within(reporterStatus).findByText('Account status unavailable.');
  expect(
    screen.getByRole('link', { name: 'Reporter account and notes' }),
  ).toHaveAttribute('href', '/admin/support/member/reporter-1');

  fireEvent.click(
    within(reporterStatus).getByRole('button', { name: 'Retry' }),
  );
  await within(reporterStatus).findByText('suspended');
  expect(reporterAttempts).toBe(2);
  expect(
    within(reporterStatus).getByRole('link', {
      name: 'Reporter account and notes',
    }),
  ).toHaveAttribute('href', '/admin/support/member/fictional-reporter');
});

test('canonicalizes legacy member IDs and ignores a stale member response', async () => {
  window.history.pushState({}, '', '/admin/support/member/legacy-id');
  load.mockResolvedValue({ ...member, _id: 'legacy-id' });
  renderWithQueries(<SupportMemberPage id="legacy-id" />);
  await screen.findByText('Notes for legacy-id');
  await waitFor(() =>
    expect(window.location.pathname).toBe(
      '/admin/support/member/fictional-target',
    ),
  );

  let resolveRequest: (value: typeof member) => void = () => {};
  load.mockImplementation(
    () =>
      new Promise(resolve => {
        resolveRequest = resolve;
      }),
  );
  window.history.pushState({}, '', '/admin/support/member/stale-id');
  const view = renderWithQueries(<SupportMemberPage id="stale-id" />);
  view.unmount();
  window.history.pushState({}, '', '/admin/support');
  await act(async () => {
    resolveRequest(member);
  });
  expect(window.location.pathname).toBe('/admin/support');
});

test('handles missing verified member linkage', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1')
      return {
        ...report,
        reportedUser: undefined,
        user: undefined,
        username: undefined,
        status: undefined,
        statusProvenance: 'missing',
      };
    return {
      items: [
        {
          ...report,
          username: undefined,
          status: undefined,
          statusProvenance: 'missing',
        },
      ],
      hasMore: false,
    };
  });
  renderWithQueries(<SupportInbox />);
  const queue = screen.getByRole('region', { name: 'Request queue' });
  const queueItem = await within(queue).findByRole('button', {
    name: /reporter@example.test · Report a member/,
  });
  expect(
    within(queueItem).getByText('Unconfirmed legacy status'),
  ).toBeVisible();
  expect(
    screen.queryByRole('region', { name: 'Member search' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    await screen.findByRole('button', {
      name: /reporter@example.test · Report a member/,
    }),
  );
  const details = await screen.findByRole('region', {
    name: 'Support request',
  });
  expect(within(details).getByText('Unconfirmed legacy status')).toBeVisible();
  expect(
    await screen.findByText(/No verified member pair/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'View conversation' }),
  ).not.toBeInTheDocument();
});

test('searches for members on the dedicated support page', async () => {
  load.mockImplementation(async path => {
    if (path.startsWith('/api/admin/support-members')) return [member];
    return { items: [], hasMore: false };
  });
  renderWithQueries(<SupportMemberSearchPage />);
  expect(
    screen.getByRole('heading', { name: 'Member search', level: 1 }),
  ).toBeInTheDocument();
  const search = screen.getByRole('region', { name: 'Member search' });
  fireEvent.change(screen.getByLabelText('Name, username or email'), {
    target: { value: 'fictional' },
  });
  let finishSearch!: (members: (typeof member)[]) => void;
  load.mockReturnValueOnce(
    new Promise(resolve => {
      finishSearch = resolve;
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  expect(await within(search).findByRole('status')).toHaveTextContent(
    'Searching…',
  );
  expect(screen.getByRole('button', { name: 'Search members' })).toBeDisabled();
  finishSearch([member]);
  expect(
    await within(search).findByRole('link', {
      name: 'fictional-target (Fictional Member)',
    }),
  ).toHaveAttribute('href', '/admin/support/member/fictional-target');
  load.mockResolvedValueOnce({ unexpected: true });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  expect(
    await within(search).findByText('No members found.'),
  ).toBeInTheDocument();
  expect(
    within(search).queryByRole('link', {
      name: 'fictional-target (Fictional Member)',
    }),
  ).not.toBeInTheDocument();
  load.mockResolvedValue([]);
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  await within(search).findByText('No members found.');
  load.mockRejectedValue(new Error('Unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  await within(search).findByRole('alert');
});

test('shows recoverable inbox and investigation failures and failed status changes', async () => {
  load.mockRejectedValue(new Error('Unavailable'));
  renderWithQueries(<SupportInbox />);
  await screen.findByRole('alert');
  load.mockImplementation(async path => {
    if (path.includes('/messages')) throw new Error('Unavailable');
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'View conversation' }),
  );
  await screen.findByRole('alert');
  load.mockResolvedValue({ items: [], hasMore: false });
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText('No messages found.');
  setStatus.mockRejectedValue(new Error('Unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Mark solved' }));
  await screen.findByText('Unable to update this request. Please try again.');
});

test('renders empty inbox and request detail errors without stale content', async () => {
  load.mockResolvedValue({ items: [], hasMore: false });
  const view = renderWithQueries(<SupportInbox />);
  await screen.findByText('No support requests match these filters.');
  view.unmount();
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') throw new Error('Unavailable');
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await screen.findByRole('alert');
});

test('shows safe restricted account information and member notes', async () => {
  setViewer({ roles: ['admin'] });
  load.mockResolvedValue(member);
  renderWithQueries(<SupportMemberPage id="target-1" />);
  await screen.findByRole('heading', {
    name: 'fictional-target (Fictional Member)',
  });
  expect(screen.getByText('suspended')).toBeInTheDocument();
  expect(screen.getByText('shadowban')).toBeInTheDocument();
  expect(screen.getByText('Pending deletion')).toBeInTheDocument();
  expect(screen.getByText('Profile text')).toBeInTheDocument();
  expect(screen.getByText('Notes for target-1')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'fictional-target (Fictional Member)' }),
  ).toHaveAttribute('href', '/admin/user/fictional-target');
});

test('confirms support moderation and refreshes the account status', async () => {
  setViewer({ _id: 'staff-1', roles: ['support-team'] });
  load.mockResolvedValue({ ...member, roles: ['user'] });
  const changeRole = vi.mocked(setUserRole);
  changeRole.mockRejectedValueOnce(new Error('Could not save'));
  let finishSuspension!: () => void;
  changeRole.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finishSuspension = () => {
          load.mockResolvedValue({ ...member, roles: ['user', 'suspended'] });
          resolve(undefined);
        };
      }),
  );
  renderWithQueries(<SupportMemberPage id={member.username} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Shadowban' }));
  let dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(changeRole).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
  dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Suspend' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(
    'Could not update the account status',
  );
  fireEvent.click(dialog.getByRole('button', { name: 'Suspend' }));
  expect(
    await dialog.findByRole('button', { name: 'Updating…' }),
  ).toBeDisabled();
  finishSuspension();
  expect(await screen.findByText('suspended')).toBeVisible();
  await waitFor(() =>
    expect(
      screen.queryByRole('group', { name: 'Moderation actions', hidden: true }),
    ).not.toBeInTheDocument(),
  );
  expect(changeRole).toHaveBeenLastCalledWith(member._id, 'suspended', 'add');
});

test('handles deleted accounts and missing optional member fields', async () => {
  load.mockRejectedValue(new Error('Not found'));
  const view = renderWithQueries(<SupportMemberPage id="missing" />);
  await screen.findByRole('alert');
  view.unmount();
  load.mockResolvedValue({
    ...member,
    languages: undefined,
    pendingDeletion: false,
  });
  renderWithQueries(<SupportMemberPage id="target-1" />);
  await screen.findByText('Notes for target-1');
  expect(screen.queryByText('Pending deletion')).not.toBeInTheDocument();
});

test('pages backwards and shows published experiences', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    if (path.includes('/experiences'))
      return {
        items: [
          {
            _id: 'published',
            created: report.sent,
            userFrom: null,
            userTo: null,
            public: true,
            recommend: 'yes',
          },
        ],
        hasMore: false,
      };
    return { items: [report], hasMore: true };
  });
  renderWithQueries(<SupportInbox />);
  await screen.findByRole('button', {
    name: /fictional-reporter · Report a member/,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByRole('button', {
    name: /fictional-reporter · Report a member/,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      '/api/admin/support?status=unresolved&page=1',
    ),
  );
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'View experiences' }),
  );
  await screen.findByText('Published · Recommendation: yes');
});

test('keeps a linked reported account visible when its original username is absent', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1')
      return { ...report, reportMember: undefined };
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  expect(
    await screen.findByRole('link', { name: 'Reported account and notes' }),
  ).toHaveAttribute('href', '/admin/support/member/target-1');
  expect(
    screen.getByRole('heading', { name: 'Reported member' }),
  ).toBeInTheDocument();
});

test('deep-links a request while retaining all active filters and count ranges', async () => {
  window.history.replaceState(
    {},
    '',
    '/admin/support?status=pending&category=reportMember&page=2&q=literal%20term',
  );
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return {
      items: [{ ...report, subject: 'Fictional queue subject' }],
      page: 2,
      hasMore: false,
      total: 104,
      matchingTotal: 52,
      statusCounts: {
        new: 4,
        open: 12,
        pending: 7,
        hold: 2,
        solved: 20,
        closed: 7,
      },
    };
  });
  renderWithQueries(<SupportInbox />);

  await screen.findByText('Showing 51–51 of 52 matching requests (104 total)');
  expect(screen.getByText('Fictional queue subject')).toBeInTheDocument();
  expect(screen.getByLabelText('Search requests')).toHaveValue('literal term');
  expect(screen.getAllByText('Pending')).toHaveLength(2);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await screen.findByText(report.message);
  expect(window.location.pathname).toBe('/admin/support/requests/report-1');
  expect(window.location.search).toBe(
    '?status=pending&category=reportMember&page=2&q=literal+term',
  );
  fireEvent.change(document.getElementById('support-request-status')!, {
    target: { value: 'hold' },
  });
  await waitFor(() =>
    expect(setStatus).toHaveBeenCalledWith('report-1', 'hold'),
  );
});

test('keeps a failed reply draft, then shows queued text and attachment notices', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation.mockResolvedValue({
    page: 1,
    hasMore: false,
    items: [
      {
        _id: 'initial-report-1',
        request: 'report-1',
        direction: 'inbound',
        kind: 'initial',
        body: 'Fictional original message',
        createdAt: report.sent,
        deliveryState: 'received',
        attachments: [
          { filename: 'fictional-photo.jpg', size: 2048 },
          { contentType: 'image/png' },
        ],
        oversized: true,
      },
      {
        _id: 'truncated-report-1',
        request: 'report-1',
        direction: 'inbound',
        kind: 'reply',
        body: 'Fictional bounded message',
        createdAt: 'invalid-date',
        deliveryState: 'received',
        truncated: true,
      },
      {
        _id: 'oversized-empty-report-1',
        request: 'report-1',
        direction: 'inbound',
        kind: 'reply',
        body: '',
        createdAt: report.sent,
        deliveryState: 'received',
        oversized: true,
      },
    ],
  });
  sendReply.mockRejectedValueOnce(new Error('Temporary network failure'));
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await screen.findByText('Fictional original message');
  expect(screen.getByText('fictional-photo.jpg (2 KB)')).toBeInTheDocument();
  expect(screen.getByText('File')).toBeInTheDocument();
  expect(
    screen.getByText('Original files remain in Zoho.'),
  ).toBeInTheDocument();
  expect(
    screen.getAllByText(/This email exceeded the processing limit/),
  ).toHaveLength(2);
  expect(
    screen.getByText(
      /truncated to fit local storage\. Read the complete email in Zoho/,
    ),
  ).toBeInTheDocument();
  const composer = screen.getByLabelText('Reply to requester');
  fireEvent.change(composer, { target: { value: 'Fictional follow-up' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await screen.findByText(/Your draft is still here/);
  expect(composer).toHaveValue('Fictional follow-up');
  const firstKey = sendReply.mock.calls[0][2];

  sendReply.mockRejectedValueOnce(new Error('Still unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await screen.findByText(/Your draft is still here/);
  expect(sendReply.mock.calls[1][2]).toBe(firstKey);
  fireEvent.change(composer, {
    target: { value: 'Fictional follow-up edited' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await screen.findByText('Fictional response');
  expect(composer).toHaveValue('');
  expect(screen.getByText('Queued')).toBeInTheDocument();
  expect(sendReply).toHaveBeenCalledWith(
    'report-1',
    'Fictional follow-up edited',
    expect.any(String),
  );
  expect(sendReply.mock.calls[2][2]).not.toBe(firstKey);
});

test('requires explicit confirmation before retrying uncertain delivery', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation.mockResolvedValue({
    page: 1,
    hasMore: false,
    items: [
      {
        _id: 'uncertain-reply',
        request: 'report-1',
        direction: 'outbound',
        kind: 'reply',
        body: 'Fictional reply',
        createdAt: report.sent,
        authorName: 'Fictional Support',
        deliveryState: 'uncertain',
      },
    ],
  });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Retry delivery' }),
  );
  expect(confirm).toHaveBeenCalled();
  expect(retryReply).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  retryReply.mockReturnValueOnce(new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
  expect(
    await screen.findByRole('button', { name: 'Retrying…' }),
  ).toBeDisabled();
  await waitFor(() =>
    expect(retryReply).toHaveBeenCalledWith(
      'report-1',
      'uncertain-reply',
      expect.any(String),
      true,
    ),
  );
});

test('loads a direct request URL with legacy status and normalises an invalid page', async () => {
  window.history.replaceState(
    {},
    '',
    '/admin/support/requests/report-1?status=resolved&page=0',
  );
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  await screen.findByText(report.message);
  expect(load).toHaveBeenCalledWith('/api/admin/support?status=solved&page=1');
  expect(document.getElementById('support-status')).toHaveValue('solved');
  window.history.replaceState(
    {},
    '',
    '/admin/support/requests/report-1?status=not-a-status&page=0',
  );
  window.dispatchEvent(new PopStateEvent('popstate'));
  await waitFor(() =>
    expect(load).toHaveBeenCalledWith(
      '/api/admin/support?status=unresolved&page=1',
    ),
  );
  expect(document.getElementById('support-status')).toHaveValue('unresolved');
});

test('keeps a malformed request path from crashing the inbox', async () => {
  window.history.replaceState({}, '', '/admin/support/requests/%E0%A4%A');
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/%E0%A4%A') return report;
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  // The path matches no route, so the inbox opens without a selected request.
  await waitFor(() =>
    expect(load).toHaveBeenCalledWith(
      '/api/admin/support?status=unresolved&page=1',
    ),
  );
  expect(screen.queryByText(report.message)).not.toBeInTheDocument();
});

test('recovers a failed conversation load and pages through chronological messages', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockImplementation(async (_id, page) => ({
      page,
      hasMore: true,
      items: [
        {
          _id: `conversation-${page}`,
          request: 'report-1',
          direction: 'inbound',
          kind: 'reply',
          body: `Fictional page ${page}`,
          createdAt: `2026-01-0${page}T12:00:00Z`,
          deliveryState: 'received',
        },
      ],
    }));
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await screen.findByText('Unable to load the conversation. Please try again.');
  fireEvent.click(
    within(
      screen.getByRole('region', { name: 'Support conversation' }),
    ).getByRole('button', { name: 'Retry' }),
  );
  await screen.findByText('Fictional page 1');
  fireEvent.click(screen.getByRole('button', { name: 'Next messages' }));
  await screen.findByText('Fictional page 2');
  fireEvent.click(screen.getByRole('button', { name: 'Previous messages' }));
  await screen.findByText('Fictional page 1');
});

test('debounces a literal search into the URL', async () => {
  setViewer({ roles: ['admin'] });
  load.mockImplementation(async () => ({
    items: [],
    hasMore: false,
    total: 0,
    matchingTotal: 0,
    statusCounts: {},
  }));
  renderWithQueries(<SupportInbox />);
  fireEvent.change(screen.getByLabelText('Search requests'), {
    target: { value: 'literal.* text' },
  });
  await waitFor(() =>
    expect(load).toHaveBeenCalledWith(
      '/api/admin/support?status=unresolved&page=1&q=literal.*+text',
    ),
  );
  expect(window.location.search).toContain('q=literal.*+text');
});

test('replaces a duplicate idempotent reply and reports retry failures', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation.mockResolvedValue({
    page: 1,
    hasMore: false,
    items: [
      {
        _id: 'reply-1',
        request: 'report-1',
        direction: 'inbound',
        kind: 'initial',
        body: 'Original attempt',
        createdAt: report.sent,
        deliveryState: 'received',
      },
      {
        _id: 'failed-reply',
        request: 'report-1',
        direction: 'outbound',
        kind: 'reply',
        body: 'Needs retry',
        createdAt: report.sent,
        deliveryState: 'failed',
      },
      {
        _id: 'captured-reply',
        request: 'report-1',
        direction: 'outbound',
        kind: 'reply',
        body: 'Captured in test mode',
        createdAt: report.sent,
        deliveryState: 'captured',
      },
      {
        _id: 'failed-acknowledgement',
        request: 'report-1',
        direction: 'outbound',
        kind: 'acknowledgement',
        body: 'Acknowledgement remains read only',
        createdAt: report.sent,
        deliveryState: 'failed',
      },
    ],
  });
  sendReply.mockResolvedValue({
    _id: 'reply-1',
    request: 'report-1',
    direction: 'outbound',
    kind: 'reply',
    body: 'Already queued response',
    createdAt: report.sent,
    deliveryState: 'queued',
  });
  retryReply.mockRejectedValueOnce(new Error('Unavailable'));
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await screen.findByRole('region', { name: 'Support conversation' });
  const conversation = await screen.findByRole('region', {
    name: 'Support conversation',
  });
  fireEvent.change(within(conversation).getByLabelText('Reply to requester'), {
    target: { value: 'A response whose first result was lost' },
  });
  fireEvent.click(
    within(conversation).getByRole('button', { name: 'Send reply' }),
  );
  await screen.findByText('Already queued response');
  expect(within(conversation).getAllByRole('article')).toHaveLength(4);
  expect(within(conversation).getAllByText('Support team')).toHaveLength(4);
  expect(
    within(conversation).getByText('Captured for testing (not sent)'),
  ).toBeInTheDocument();
  expect(
    within(conversation).getAllByRole('button', { name: 'Retry delivery' }),
  ).toHaveLength(1);
  fireEvent.click(
    within(conversation).getByRole('button', { name: 'Retry delivery' }),
  );
  await waitFor(() => expect(retryReply).toHaveBeenCalled());
  await screen.findByText('Retry could not be queued.');
});

test('updates a failed reply after a successful retry and leaves other messages', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation.mockResolvedValue({
    page: 1,
    hasMore: false,
    items: [
      {
        _id: 'failed-to-retry',
        request: 'report-1',
        direction: 'outbound',
        kind: 'reply',
        body: 'Fictional retry message',
        createdAt: report.sent,
        deliveryState: 'failed',
      },
      {
        _id: 'unrelated-inbound',
        request: 'report-1',
        direction: 'inbound',
        kind: 'reply',
        body: 'Fictional requester follow-up',
        createdAt: report.sent,
        deliveryState: 'received',
      },
    ],
  });
  retryReply.mockResolvedValue({
    _id: 'failed-to-retry',
    request: 'report-1',
    direction: 'outbound',
    kind: 'reply',
    body: 'Fictional retry message',
    createdAt: report.sent,
    deliveryState: 'queued',
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  const conversation = await screen.findByRole('region', {
    name: 'Support conversation',
  });
  fireEvent.click(
    await within(conversation).findByRole('button', {
      name: 'Retry delivery',
    }),
  );
  await within(conversation).findByText('Queued');
  expect(
    within(conversation).getByText('Fictional requester follow-up'),
  ).toBeVisible();
  expect(retryReply).toHaveBeenCalledWith(
    'report-1',
    'failed-to-retry',
    expect.any(String),
    false,
  );
});

test('uses a fallback idempotency key when crypto UUIDs are unavailable', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'crypto',
  );
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {},
  });
  try {
    renderWithQueries(<SupportInbox />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: /fictional-reporter · Report a member/,
      }),
    );
    fireEvent.change(await screen.findByLabelText('Reply to requester'), {
      target: { value: 'Fictional key fallback reply' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText('Fictional response');
    expect(sendReply).toHaveBeenCalledWith(
      'report-1',
      'Fictional key fallback reply',
      expect.stringMatching(/^\d+-[a-z0-9]+$/),
    );
  } finally {
    if (cryptoDescriptor)
      Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
  }
});

test('does not submit an empty or already-sending reply', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  let resolveReply: (
    value: Awaited<ReturnType<typeof api.sendReply>>,
  ) => void = () => {};
  sendReply.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        resolveReply = resolve;
      }),
  );
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  const composer = await screen.findByLabelText('Reply to requester');
  const form = composer.closest('form')!;
  fireEvent.submit(form);
  expect(sendReply).not.toHaveBeenCalled();
  fireEvent.change(composer, { target: { value: 'Fictional pending reply' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await screen.findByRole('button', { name: 'Sending…' });
  fireEvent.submit(form);
  expect(sendReply).toHaveBeenCalledTimes(1);
  await act(async () => {
    resolveReply({
      _id: 'pending-reply',
      request: 'report-1',
      direction: 'outbound',
      kind: 'reply',
      body: 'Fictional pending reply',
      createdAt: report.sent,
      deliveryState: 'queued',
    });
  });
  await screen.findByText('Fictional pending reply');
});

test('shows an empty thread and appends a newly queued message', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation.mockResolvedValue({ items: [], page: 1, hasMore: false });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  await screen.findByText('No messages yet.');
  fireEvent.change(await screen.findByLabelText('Reply to requester'), {
    target: { value: 'Fictional first reply' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  await screen.findByText('Fictional response');
  expect(
    screen.getByRole('article', {
      name: /Fictional Support, 2026-01-02 12:00/,
    }),
  ).toBeInTheDocument();
});

test('collapses quoted text without dropping it and refreshes stored messages', async () => {
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  loadConversation.mockResolvedValue({
    items: [
      {
        _id: 'quoted-reply',
        request: 'report-1',
        direction: 'inbound',
        kind: 'reply',
        body: 'Fictional new note\n\n> Quoted requester message\nFrom: requester@example.test',
        createdAt: report.sent,
        deliveryState: 'received',
      },
      {
        _id: 'plain-reply',
        request: 'report-1',
        direction: 'inbound',
        kind: 'reply',
        body: 'Fictional text with no recognised quote marker.',
        createdAt: report.sent,
        deliveryState: 'received',
      },
    ],
    page: 1,
    hasMore: false,
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  const conversation = await screen.findByRole('region', {
    name: 'Support conversation',
  });
  expect(
    await within(conversation).findByText('Fictional new note'),
  ).toBeVisible();
  const quotedText = within(conversation).getByText(/Quoted requester message/);
  expect(quotedText).not.toBeVisible();
  expect(
    within(conversation).getByText(
      'Fictional text with no recognised quote marker.',
    ),
  ).toBeVisible();
  fireEvent.click(within(conversation).getByText('Show quoted correspondence'));
  expect(quotedText).toBeVisible();
  expect(quotedText.parentElement).toHaveTextContent(
    'From: requester@example.test',
  );
  fireEvent.click(
    within(conversation).getByRole('button', { name: 'Refresh conversation' }),
  );
  await waitFor(() => expect(loadConversation).toHaveBeenCalledTimes(2));
});

test('decodes support entities once and keeps decoded markup inert', async () => {
  const body =
    'A &quot;fictional topic&quot; &amp; &#39;reply&#39; &#x1F642; &lt;img src=x onerror=alert(1)&gt; <b>plain</b> &amp;quot;';
  loadConversation.mockResolvedValue({
    items: [
      {
        _id: 'entity-message',
        direction: 'inbound',
        kind: 'reply',
        body,
        createdAt: '2026-01-02T12:00:00Z',
        deliveryState: 'received',
      },
    ],
  } as never);
  load.mockImplementation(async path => {
    if (path === '/api/admin/support/report-1') return report;
    return { items: [report], hasMore: false };
  });
  renderWithQueries(<SupportInbox />);
  fireEvent.click(
    await screen.findByRole('button', {
      name: /fictional-reporter · Report a member/,
    }),
  );
  const conversation = await screen.findByRole('region', {
    name: 'Support conversation',
  });
  expect(
    await within(conversation).findByText(
      'A "fictional topic" & \'reply\' 🙂 <img src=x onerror=alert(1)> <b>plain</b> &quot;',
    ),
  ).toBeVisible();
  expect(conversation.querySelector('img, script, b')).toBeNull();
});

test('filters from every status count while preserving search and category and resetting pagination', async () => {
  window.history.replaceState(
    {},
    '',
    '/admin/support?category=other&q=fictional&page=3',
  );
  load.mockResolvedValue({ items: [], hasMore: false });
  renderWithQueries(<SupportInbox />);
  for (const [label, status] of [
    ['New', 'new'],
    ['Open', 'open'],
    ['Pending', 'pending'],
    ['On hold', 'hold'],
    ['Solved', 'solved'],
    ['Closed', 'closed'],
    ['Unconfirmed legacy status', 'unconfirmed'],
  ]) {
    fireEvent.click(
      await screen.findByRole('button', { name: new RegExp(`^${label} `) }),
    );
    await waitFor(() =>
      expect(listRequests).toHaveBeenLastCalledWith({
        category: 'other',
        q: 'fictional',
        page: 1,
        status,
      }),
    );
    expect(window.location.search).toContain(`status=${status}`);
    expect(window.location.search).not.toContain('page=');
    expect(
      await screen.findByRole('button', { name: new RegExp(`^${label} `) }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Status', { exact: true })).toHaveValue(
      status,
    );
  }
});

test('updates the support profile status after flagging and unflagging', async () => {
  load.mockResolvedValue({ ...member, roles: ['user'] });
  vi.mocked(api.setMemberFlag).mockResolvedValue(undefined);
  renderWithQueries(<SupportMemberPage id="target-1" />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Flag for follow-up' }),
  );
  expect(await screen.findByText('Flagged for follow-up')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Remove flag' }));
  await screen.findByRole('button', { name: 'Flag for follow-up' });
  expect(screen.queryByText('Flagged for follow-up')).not.toBeInTheDocument();
});

test('Support can retry a failed confirmation and sees the result', async () => {
  setViewer({ roles: ['support-team'] });
  load.mockResolvedValue({
    ...member,
    roles: ['user'],
    pendingDeletion: false,
  });
  vi.mocked(api.resendSignupConfirmation)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(undefined);
  renderWithQueries(<SupportMemberPage id={member.username} />);
  const button = await screen.findByRole('button', {
    name: 'Resend confirmation email',
  });
  fireEvent.click(button);
  await screen.findByText(/Could not send confirmation email/);
  fireEvent.click(button);
  await screen.findByText('Confirmation email sent.');
  expect(button).toBeDisabled();
  expect(api.resendSignupConfirmation).toHaveBeenCalledWith(member._id);
});

test.each([{ public: true }, { emailTemporary: '' }])(
  'hides confirmation for an ineligible member %j',
  async state => {
    load.mockResolvedValue({ ...member, ...state });
    renderWithQueries(<SupportMemberPage id={member.username} />);
    await screen.findByText('Notes for target-1');
    expect(
      screen.queryByRole('button', { name: 'Resend confirmation email' }),
    ).not.toBeInTheDocument();
  },
);
