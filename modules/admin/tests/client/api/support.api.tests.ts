import http from '@trustroots/core/http-client';
import {
  resendSignupConfirmation,
  getSupportMember,
  listRequests,
  load,
  loadConversation,
  retryReply,
  sendReply,
  setStatus,
  setMemberFlag,
} from '../../../client/api/support.api';
vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);
test('loads support information and updates request status', async () => {
  vi.mocked(http.get).mockResolvedValue({ data: { items: [] } });
  expect(await load('/api/admin/support')).toEqual({ items: [] });
  expect(http.get).toHaveBeenCalledWith('/api/admin/support');
  await setStatus('report/1', 'solved');
  expect(http.patch).toHaveBeenCalledWith('/api/admin/support/report%2F1', {
    status: 'solved',
  });
});

test('requests signup confirmation by member ID only', async () => {
  await resendSignupConfirmation('member/1');
  expect(http.post).toHaveBeenCalledWith(
    '/api/admin/support-members/member%2F1/resend-confirmation',
  );
});

test('loads a Support member using an encoded identifier', async () => {
  const member = { _id: 'member-1', username: 'fictional-member' };
  vi.mocked(http.get).mockResolvedValueOnce({ data: member });

  expect(await getSupportMember('member/1')).toEqual(member);
  expect(http.get).toHaveBeenLastCalledWith(
    '/api/admin/support-members/member%2F1',
  );
});

test('serialises inbox filters and reads request conversations', async () => {
  vi.mocked(http.get).mockResolvedValue({ data: { items: [], page: 2 } });
  await listRequests({
    status: 'unresolved',
    category: 'reportMember',
    page: 2,
    q: 'literal name',
  });
  expect(http.get).toHaveBeenCalledWith(
    '/api/admin/support?status=unresolved&page=2&category=reportMember&q=literal+name',
  );
  await loadConversation('request/1', 3);
  expect(http.get).toHaveBeenLastCalledWith(
    '/api/admin/support/request%2F1/conversation?page=3',
  );
  await listRequests({ status: 'unresolved', page: 1 });
  expect(http.get).toHaveBeenLastCalledWith(
    '/api/admin/support?status=unresolved&page=1',
  );
});

test('queues replies and retries uncertain delivery explicitly', async () => {
  vi.mocked(http.post).mockResolvedValue({ data: { _id: 'reply-1' } });
  await sendReply('request/1', 'A plain text reply', 'key-1');
  expect(http.post).toHaveBeenNthCalledWith(
    1,
    '/api/admin/support/request%2F1/replies',
    { body: 'A plain text reply', idempotencyKey: 'key-1' },
  );
  await retryReply('request/1', 'reply/1', 'key-2', true);
  expect(http.post).toHaveBeenNthCalledWith(
    2,
    '/api/admin/support/request%2F1/replies/reply%2F1/retry',
    { idempotencyKey: 'key-2', confirmUncertain: true },
  );
  await retryReply('request/1', 'reply/1', 'key-3');
  expect(http.post).toHaveBeenLastCalledWith(
    '/api/admin/support/request%2F1/replies/reply%2F1/retry',
    { idempotencyKey: 'key-3' },
  );
});

test('updates only the member follow-up flag', async () => {
  await setMemberFlag('member/1', true);
  expect(http.patch).toHaveBeenLastCalledWith(
    '/api/admin/support-members/member%2F1/flag',
    { flagged: true },
  );
  await setMemberFlag('member/1', false);
  expect(http.patch).toHaveBeenLastCalledWith(
    '/api/admin/support-members/member%2F1/flag',
    { flagged: false },
  );
});
