import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import axios, { api } from '@trustroots/core/http-client';

interface MemberSession {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}
export default function MemberSessions() {
  const navigate = useNavigate();
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const queryClient = useQueryClient();
  const queryKey = ['member-sessions'];
  const { data: sessions = [], isError } = useQuery({
    queryKey,
    queryFn: () => api.get<MemberSession[]>('/api/auth/sessions'),
    retry: false,
  });
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const message = notice || (isError ? t('Could not load your sessions.') : '');
  const { mutate: revoke, isPending: busy } = useMutation({
    mutationFn: (session?: MemberSession) =>
      axios.delete('/api/auth/sessions' + (session ? '/' + session.id : ''), {
        data: { password },
      }),
    onMutate: () => setNotice(''),
    onSuccess: async (_, session) => {
      setPassword('');
      if (!session || session.current) {
        await navigate({ to: '/signin', reloadDocument: true });
      } else {
        await queryClient.invalidateQueries({ queryKey });
        setNotice(t('Session signed out.'));
      }
    },
    onError: () =>
      setNotice(
        t('Could not sign out the session. Check your password and try again.'),
      ),
  });
  return (
    <section aria-labelledby="member-sessions-title">
      <h2 id="member-sessions-title">{t('Active sessions')}</h2>
      <p>
        {t(
          'Sign out a session you no longer use. Enter your password to confirm.',
        )}
      </p>
      <label htmlFor="session-password">
        {t('Password for session changes')}
      </label>
      <input
        id="session-password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={event => setPassword(event.target.value)}
      />
      {message && <p role="status">{message}</p>}
      <ul>
        {sessions.map(session => (
          <li key={session.id}>
            {session.current ? t('This session') : t('Another session')} —{' '}
            {t('Signed in {{date}}; last active {{lastSeen}}', {
              date: new Date(session.createdAt).toLocaleString(),
              lastSeen: new Date(session.lastSeenAt).toLocaleString(),
            })}
            <button
              type="button"
              disabled={busy || !password}
              onClick={() => revoke(session)}
            >
              {t('Sign out this session')}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy || !password}
        onClick={() => revoke(undefined)}
      >
        {t('Sign out everywhere')}
      </button>
    </section>
  );
}
