import { axiosMock } from '@/modules/core/tests/client/api/axios-fixture';
import { response } from '@/modules/core/tests/client/api/axios-response';

import {
  reportMember,
  send,
  type SupportRequest,
} from '@/modules/support/client/api/support.api';

describe('support api', () => {
  it('sends a support request', async () => {
    const request: SupportRequest = { message: 'Help me' };
    const result = response({ ok: true });
    axiosMock.post.mockResolvedValueOnce(result);

    await expect(send(request)).resolves.toBe(result);
    expect(axiosMock.post).toHaveBeenCalledWith('/api/support', request);
  });

  it('reports a member through support', async () => {
    axiosMock.post.mockResolvedValueOnce(response({}));

    await reportMember({ username: 'samplemember' }, 'A report');
    expect(axiosMock.post).toHaveBeenCalledWith('/api/support', {
      message: 'A report',
      reportMember: 'samplemember',
    });
  });
});
