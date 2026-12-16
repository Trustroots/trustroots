import { Button } from '@trustroots/ui/Button';
import React, { useEffect, useState } from 'react';
import http, { getErrorMessage } from '../api/http-client';
import { listenForViewChanges, viewNavigation } from '../services/member-view';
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
    const unsubscribe = listenForViewChanges();
    window.addEventListener('focus', checkContext);
    window.addEventListener('storage', changed);
    const timer = view?.username
      ? window.setInterval(() => setNow(Date.now()), 1000)
      : undefined;
    return () => {
      unsubscribe();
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
      className="tw:w-full tw:border-b-2 tw:border-amber-400 tw:bg-slate-950 tw:text-white tw:shadow-md"
    >
      <div className="tw:page-container tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-x-5 tw:gap-y-2 tw:py-2.5">
        <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-3">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="tw:size-6 tw:shrink-0 tw:text-amber-300"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <div className="tw:min-w-0">
            <strong className="tw:block tw:text-base tw:wrap-anywhere">
              Viewing as {view.username}
            </strong>
            <div className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-slate-200">
              <span className="tw:font-semibold tw:text-amber-300">
                Read-only
              </span>
              <span aria-hidden="true">·</span>
              {expired
                ? 'This member view has ended.'
                : `Ends at ${new Date(view.expiresAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`}
            </div>
          </div>
        </div>
        <div className="tw:flex tw:items-center tw:gap-2 tw:max-sm:w-full">
          <Button
            type="button"
            className="tw:bg-white tw:text-slate-950 tw:max-sm:grow"
            disabled={pending}
            onClick={leave}
          >
            {pending ? 'Returning…' : 'Return to your account'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="tw:text-white tw:hover:bg-slate-800 tw:hover:text-white"
            onClick={() => signOut()}
          >
            Sign out
          </Button>
        </div>
        {error && (
          <p className="tw:m-0 tw:w-full tw:text-amber-300" role="alert">
            {error}
          </p>
        )}
      </div>
    </aside>
  );
}
