import {
  notifyViewChange,
  viewNavigation,
} from '../../../client/services/member-view';

describe('member-view document transitions', () => {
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
