// External dependencies
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { Badge } from '@trustroots/ui/Badge';

import * as api from '../api/admin-reference-threads.api';
import UserLink from './UserLink.component';
import AdminHeader from './AdminHeader.component';
import {
  formatAdminDateTime,
  getAdminDateTimeAttribute,
} from '../utils/admin-date';
import { getAdminMessagesHref } from '../utils/member-url';
import type { ReferenceUserOrId } from '../api/admin-reference-threads.api';

function ReferenceUser({ user }: { user?: ReferenceUserOrId }) {
  if (user && typeof user !== 'string') {
    return <UserLink user={user} />;
  }
  return <em>Unknown member</em>;
}

/**
 * Lists threads that received negative references
 */
export default function AdminReferenceThreads() {
  const {
    data: { referenceThreads, topNegativeRecipients } = {
      referenceThreads: [],
      topNegativeRecipients: [],
    },
    isFetching,
  } = useQuery({
    queryKey: ['admin-reference-threads'],
    queryFn: async () => {
      const results = await api.getReferenceThreads();
      return {
        referenceThreads: Array.isArray(results) ? results : results.items,
        topNegativeRecipients: Array.isArray(results)
          ? []
          : results.topNegativeRecipients || [],
      };
    },
    retry: false,
  });

  return (
    <>
      <AdminHeader />
      <div className="tw:page-container">
        <h2>Reference Threads</h2>
        {topNegativeRecipients.length > 0 && (
          <div className="panel panel-default">
            <div className="panel-body">
              <h4>Top score from the last year</h4>
              <ol className="list-inline">
                {topNegativeRecipients.map(({ count, user }) => {
                  const userId = typeof user === 'string' ? user : user._id;
                  return (
                    <li key={userId}>
                      <Badge variant="solid" intent="danger">
                        {count}
                      </Badge>{' '}
                      <ReferenceUser user={user} />
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        )}
        {isFetching && <p>Loading reference threads...</p>}
        {!isFetching && referenceThreads.length > 0 && (
          <table className="table table-condensed table-striped">
            <thead>
              <tr>
                <th>When</th>
                <th>By</th>
                <th>For</th>
                <th>Messages</th>
              </tr>
            </thead>
            <tbody>
              {referenceThreads.map(({ _id, userFrom, userTo, created }) => {
                const messagesHref = getAdminMessagesHref(userTo, userFrom);

                return (
                  <tr key={_id}>
                    <td>
                      <time dateTime={getAdminDateTimeAttribute(created)}>
                        {formatAdminDateTime(created)}
                      </time>
                    </td>
                    <td>
                      <ReferenceUser user={userFrom} />
                    </td>
                    <td>
                      <ReferenceUser user={userTo} />
                    </td>
                    <td>
                      {messagesHref ? (
                        <a href={messagesHref}>See messages</a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
