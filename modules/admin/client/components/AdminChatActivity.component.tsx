import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@trustroots/ui/Button';
import http from '@trustroots/core/http-client';
import type { ChatActivity } from '../../shared/chat-activity';

const roomNames = {
  hackers: 'Hackers',
  volunteering: 'Volunteers',
  radio: 'Radio',
  hitchhikers: 'Hitchhikers',
} satisfies Record<ChatActivity['room'], string>;

export default function AdminChatActivity() {
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['admin-nostr-chat-activity'],
    queryFn: async ({ signal }) =>
      (
        await http.get<ChatActivity[]>('/api/admin/nostr/chat-activity', {
          signal,
        })
      ).data,
    retry: false,
  });
  return (
    <section aria-labelledby="nostr-chat-activity">
      <h2 id="nostr-chat-activity">Chat activity</h2>
      {isError && <p role="alert">Could not load chat activity.</p>}
      {!data && isFetching && <p>Loading chat activity…</p>}
      {data && (
        <table className="table">
          <caption>Recent messages (up to 200 per room)</caption>
          <thead>
            <tr>
              <th scope="col">Chat</th>
              <th scope="col">Messages</th>
              <th scope="col">Latest message</th>
            </tr>
          </thead>
          <tbody>
            {data.map(({ room, activity }) => {
              const latest =
                activity && activity.latest !== null
                  ? new Date(activity.latest * 1000)
                  : null;
              return (
                <tr key={room}>
                  <th scope="row">
                    <a
                      href={
                        room === 'volunteering'
                          ? '/volunteers'
                          : `/circles/${room}`
                      }
                    >
                      {roomNames[room]}
                    </a>
                  </th>
                  {activity ? (
                    <>
                      <td>{activity.count}</td>
                      <td>
                        {latest ? (
                          <time dateTime={latest.toISOString()}>
                            {latest.toLocaleString()}
                          </time>
                        ) : (
                          'No messages'
                        )}
                      </td>
                    </>
                  ) : (
                    <td colSpan={2}>Unavailable</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <Button
        type="button"
        disabled={isFetching}
        onClick={() => void refetch()}
      >
        Refresh chat activity
      </Button>
    </section>
  );
}
