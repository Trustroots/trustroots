import { Button } from '@trustroots/ui/Button';
import React, { useEffect, useState } from 'react';
import http, { getErrorMessage } from '../api/http-client';
import { viewNavigation } from '../services/member-view';
import { useAuth } from '../react-app/auth';

export default function MemberViewBanner() {
  const { signOut } = useAuth();
  const view = globalThis.window?.viewContext;
  const [now, setNow] = useState(Date.now());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (view?.username && !view.expired && now >= view.expiresAt!)
      viewNavigation.reload();
  }, [now, view]);
  useEffect(() => {
    async function checkContext() {
      try {
        const { data } = await http.get('/api/auth/session');
        if (
          (data.viewGeneration || '') !== (view?.generation || '') ||
          (data.userId || '') !== (window.user?._id || '')
        )
          viewNavigation.reload();
      } catch {
        setError(
          'Could not check your account view. Reload before continuing.',
        );
      }
    }
    function changed(event: StorageEvent) {
      if (event.key === 'trustroots-view-change') viewNavigation.reload();
    }
    window.addEventListener('focus', checkContext);
    window.addEventListener('storage', changed);
    const timer = view?.username
      ? window.setInterval(() => setNow(Date.now()), 1000)
      : undefined;
    return () => {
      window.removeEventListener('focus', checkContext);
      window.removeEventListener('storage', changed);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [view]);
  if (!view?.username) return null;
  const expired = view.expired || now >= view.expiresAt!;
  async function leave() {
    setPending(true);
    setError('');
    try {
      const { data } = await http.post('/api/auth/masquerade/stop');
      viewNavigation.transition(data.redirect);
    } catch (error) {
      setError(
        getErrorMessage(
          error,
          'Could not return to your account. Try again or sign out.',
        ),
      );
      setPending(false);
    }
  }
  return (
    <aside
      aria-label="Member view"
      className="tw:sticky tw:top-[var(--tr-header-height,0px)] tw:z-[1000] tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-2 tw:bg-amber-100 tw:px-4 tw:py-2 tw:text-amber-950 tw:shadow-sm"
    >
      <strong>Viewing as {view.username} — read-only.</strong>{' '}
      {expired
        ? 'This member view has ended.'
        : `Ends at ${new Date(view.expiresAt!).toLocaleTimeString()}.`}{' '}
      <Button type="button" disabled={pending} onClick={leave}>
        {pending ? 'Returning…' : 'Return to your account'}
      </Button>{' '}
      <Button type="button" variant="ghost" onClick={() => signOut()}>
        Sign out
      </Button>
      {error && <p role="alert">{error}</p>}
    </aside>
  );
}
