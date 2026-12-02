import { vi } from 'vitest';
import {
  cancelAdminPassword,
  finishAdminPasskeyConfirmation,
  isAdminPasskeySupported,
  isAdminElevationPending,
  requestAdminPassword,
  submitAdminPassword,
  registerAdminElevationInterceptor,
} from '@/modules/admin/client/api/admin-elevation';

type RequestConfig = { url: string; __adminElevationRetried?: boolean };
type Response = {
  status: number;
  data: { code: string; passkeySupported?: boolean };
};
type RequestError = { config?: RequestConfig; response: Response };

const { mockAxios, mockResponseHandlers } = vi.hoisted(() => {
  type ResponseHandler = {
    fulfilled: (response: { data: string }) => { data: string };
    rejected: (error: RequestError) => Promise<unknown>;
  };

  const mockResponseHandlers: ResponseHandler[] = [];
  const mockAxios = Object.assign(vi.fn(), {
    post: vi.fn(),
    interceptors: {
      response: {
        use: vi.fn(
          (
            fulfilled: ResponseHandler['fulfilled'],
            rejected: ResponseHandler['rejected'],
          ) => {
            mockResponseHandlers.push({ fulfilled, rejected });
          },
        ),
      },
    },
  });

  return { mockAxios, mockResponseHandlers };
});

vi.mock('@trustroots/core/http-client', () => ({
  default: mockAxios,
  getErrorResponse: (error: RequestError) => error.response,
}));

describe('admin elevation api helper', () => {
  afterEach(() => {
    cancelAdminPassword();
    mockAxios.mockReset();
    mockAxios.post.mockReset();
    mockAxios.interceptors.response.use.mockClear();
  });

  it('resolves a pending password prompt', async () => {
    const pending = requestAdminPassword();
    expect(isAdminElevationPending()).toBe(true);
    submitAdminPassword('ExamplePassword123!');
    await expect(pending).resolves.toBe('ExamplePassword123!');
    expect(isAdminElevationPending()).toBe(false);
  });

  it('rejects when the password prompt is cancelled', async () => {
    const pending = requestAdminPassword();
    cancelAdminPassword();
    await expect(pending).rejects.toThrow('Admin confirmation cancelled.');
  });

  it('registers the interceptor once and returns successful responses', () => {
    registerAdminElevationInterceptor();
    registerAdminElevationInterceptor();

    expect(mockAxios.interceptors.response.use).toHaveBeenCalledTimes(1);
    expect(mockResponseHandlers[0].fulfilled({ data: 'ok' })).toEqual({
      data: 'ok',
    });
  });

  it('elevates and retries a protected admin request', async () => {
    registerAdminElevationInterceptor();
    const config: RequestConfig = { url: '/api/admin/users' };
    const retryResult = { data: 'retried' };
    mockAxios.mockResolvedValue(retryResult);
    mockAxios.post.mockResolvedValue({});

    const request = mockResponseHandlers[0].rejected({
      config,
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    });
    await Promise.resolve();
    expect(isAdminElevationPending()).toBe(true);
    submitAdminPassword('ExamplePassword123!');

    await expect(request).resolves.toBe(retryResult);
    expect(mockAxios.post).toHaveBeenCalledWith('/api/admin/elevate', {
      password: 'ExamplePassword123!',
    });
    expect(config.__adminElevationRetried).toBe(true);
    expect(mockAxios).toHaveBeenCalledWith(config);
  });

  it('retries the protected request after a passkey confirmation', async () => {
    registerAdminElevationInterceptor();
    const config: RequestConfig = { url: '/api/admin/users' };
    const retryResult = { data: 'retried' };
    mockAxios.mockResolvedValue(retryResult);

    const request = mockResponseHandlers[0].rejected({
      config,
      response: {
        status: 403,
        data: { code: 'ADMIN_ELEVATION_REQUIRED', passkeySupported: true },
      },
    });

    expect(isAdminPasskeySupported()).toBe(true);
    finishAdminPasskeyConfirmation();

    await expect(request).resolves.toBe(retryResult);
    expect(mockAxios.post).not.toHaveBeenCalled();
    expect(mockAxios).toHaveBeenCalledWith(config);
    expect(isAdminPasskeySupported()).toBe(false);
  });

  it('shares one password prompt for concurrent admin requests', async () => {
    registerAdminElevationInterceptor();
    const retryResult = { data: 'retried' };
    mockAxios.mockResolvedValue(retryResult);
    mockAxios.post.mockResolvedValue({});
    const first = mockResponseHandlers[0].rejected({
      config: { url: '/api/admin/users' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    });
    const second = mockResponseHandlers[0].rejected({
      config: { url: '/api/admin/threads' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    });
    await Promise.resolve();

    expect(isAdminElevationPending()).toBe(true);
    submitAdminPassword('ExamplePassword123!');

    await expect(Promise.all([first, second])).resolves.toEqual([
      retryResult,
      retryResult,
    ]);
    expect(mockAxios.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    { response: { status: 401, data: { code: 'ADMIN_ELEVATION_REQUIRED' } } },
    {
      config: { url: '' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    },
    { response: { status: 403, data: { code: 'OTHER' } } },
    {
      config: { url: '/api/admin/elevate' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    },
    {
      config: { url: '/api/users/profile' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    },
    {
      config: { url: '/api/admin/users', __adminElevationRetried: true },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    },
  ])('passes through unrelated or repeated errors', async error => {
    registerAdminElevationInterceptor();

    await expect(mockResponseHandlers[0].rejected(error)).rejects.toBe(error);
  });

  it('passes through password cancellation and elevation failures', async () => {
    registerAdminElevationInterceptor();
    const error = {
      config: { url: '/api/admin/users' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    };
    const cancelledRequest = mockResponseHandlers[0].rejected(error);
    await Promise.resolve();
    cancelAdminPassword();
    await expect(cancelledRequest).rejects.toThrow(
      'Admin confirmation cancelled.',
    );

    await new Promise(resolve => setTimeout(resolve, 0));
    mockAxios.post.mockRejectedValue(new Error('Invalid password.'));
    const failedElevation = mockResponseHandlers[0].rejected({
      config: { url: '/api/admin/users' },
      response: { status: 403, data: { code: 'ADMIN_ELEVATION_REQUIRED' } },
    });
    await Promise.resolve();
    submitAdminPassword('wrong');
    await expect(failedElevation).rejects.toThrow('Invalid password.');
  });
});
