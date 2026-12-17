import {
  avatarUrl,
  listenForViewChanges,
  notifyViewChange,
  viewNavigation,
} from '../../../client/services/member-view';

describe('member-view document transitions', () => {
  it('binds avatar images without exposing the API generation', () => {
    window.viewContext = { generation: 'secret', avatarContext: 'image' };
    try {
      expect(avatarUrl('example', 32)).toBe(
        '/api/users/example/avatar?size=32&avatarContext=image',
      );
    } finally {
      delete window.viewContext;
    }
  });
  it('uses the channel when storage is full and closes it on unmount', () => {
    const postMessage = vi.fn();
    const close = vi.fn();
    class MockChannel {
      postMessage = postMessage;
      close = close;
      onmessage?: () => void;
    }
    const channel = new MockChannel();
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        constructor() {
          return channel;
        }
      },
    );
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('full');
    });
    const reload = vi
      .spyOn(viewNavigation, 'reload')
      .mockImplementation(() => {});
    const unsubscribe = listenForViewChanges();
    try {
      notifyViewChange();
      expect(postMessage).toHaveBeenCalledWith('changed');
      channel.onmessage!();
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
    expect(close).toHaveBeenCalledOnce();
  });
  it('continues when browser storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('unavailable');
    });
    try {
      expect(notifyViewChange).not.toThrow();
    } finally {
      vi.restoreAllMocks();
    }
  });
  it('broadcasts transitions before requesting a complete document navigation', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    try {
      viewNavigation.transition('/profile/examplemember');
      expect(storage).toHaveBeenCalledWith(
        'trustroots-view-change',
        expect.any(String),
      );
      viewNavigation.reload();
    } finally {
      storage.mockRestore();
      errors.mockRestore();
    }
  });
});
