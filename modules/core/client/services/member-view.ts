let fallbackChannel: BroadcastChannel | undefined;

export function listenForViewChanges() {
  try {
    fallbackChannel = new BroadcastChannel('trustroots-view-change');
    fallbackChannel.onmessage = () => viewNavigation.reload();
  } catch {
    // Older browsers still receive storage events.
  }
  return () => {
    fallbackChannel?.close();
    fallbackChannel = undefined;
  };
}

export function avatarUrl(id: string, size: number) {
  const url = `/api/users/${id}/avatar?size=${size}`;
  const context = window.viewContext?.avatarContext;
  return context ? `${url}&avatarContext=${encodeURIComponent(context)}` : url;
}

export function notifyViewChange() {
  try {
    window.localStorage.setItem('trustroots-view-change', crypto.randomUUID());
  } catch {
    fallbackChannel?.postMessage('changed');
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
      avatarContext?: string;
      username?: string;
      expiresAt?: number;
      expired?: boolean;
    } | null;
  }
}
