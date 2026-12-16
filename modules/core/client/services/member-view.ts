export function notifyViewChange() {
  try {
    window.localStorage.setItem('trustroots-view-change', crypto.randomUUID());
  } catch {
    // When storage is unavailable, tabs still recheck the session on focus.
  }
}

export const viewNavigation = {
  reload() {
    window.location.reload();
  },
  transition(path: string) {
    notifyViewChange();
    window.location.assign(path);
  },
};
declare global {
  interface Window {
    viewContext?: {
      generation: string;
      username?: string;
      expiresAt?: number;
      expired?: boolean;
    } | null;
  }
}
