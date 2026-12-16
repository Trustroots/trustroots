import { getAdminUserHref } from '@/modules/core/client/utils/admin-member-link';
import { SUPPORT_CATEGORIES } from '@/modules/support/shared/categories';
import { isSupportStatus } from '@/modules/support/shared/statuses';
import type { AdminAuditLogEntry } from '../api/audit-log.api';
import { getAdminMessagesHref } from './member-url';

interface Destination {
  label: string;
  href: string | null;
}

const adminPages = new Map<string, Destination>([
  [
    '/api/admin/acquisition-stories',
    { label: 'Acquisition stories', href: '/admin/acquisition-stories' },
  ],
  ['/api/admin/circles', { label: 'Circles', href: '/admin/circles' }],
  [
    '/api/admin/location-corrections',
    { label: 'Location corrections', href: '/admin/location-corrections' },
  ],
  [
    '/api/admin/network-connections',
    { label: 'External connection search', href: '/admin/network-connections' },
  ],
  [
    '/api/admin/reference-threads',
    { label: 'Reference threads', href: '/admin/reference-threads' },
  ],
  [
    '/api/admin/staff-blockers',
    { label: 'Staff blockers', href: '/admin/staff-blockers' },
  ],
  [
    '/api/admin/support-flagged-members',
    { label: 'Flagged members', href: '/admin/support/flagged' },
  ],
  [
    '/api/admin/username-changes',
    { label: 'Username changes', href: '/admin/username-changes' },
  ],
]);

function objectId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)
    ? value
    : undefined;
}

function slug(value: unknown): string | undefined {
  return typeof value === 'string' && /^[\w-]+$/.test(value)
    ? value
    : undefined;
}

function memberHref(id: unknown, username?: unknown): string | null {
  const memberId = objectId(id);
  const memberName = slug(username);
  if (memberId) return getAdminUserHref({ _id: memberId });
  return memberName
    ? getAdminUserHref({ _id: '', username: memberName })
    : null;
}

function supportInboxHref(query: AdminAuditLogEntry['query']): string {
  const { status, category } = query ?? {};
  const filters = new URLSearchParams();
  if (
    typeof status === 'string' &&
    (isSupportStatus(status) ||
      ['all', 'unconfirmed', 'unresolved', 'resolved'].includes(status))
  ) {
    filters.set('status', status);
  }
  if (
    typeof category === 'string' &&
    Object.prototype.hasOwnProperty.call(SUPPORT_CATEGORIES, category)
  ) {
    filters.set('category', category);
  }
  return filters.size ? `/admin/support?${filters}` : '/admin/support';
}

export function getAuditDestination({
  route,
  body,
  params,
  query,
}: AdminAuditLogEntry): Destination {
  switch (route) {
    case '/api/admin/messages':
      return {
        label: 'Member conversation',
        href: getAdminMessagesHref(
          objectId(body?.user1),
          objectId(body?.user2),
        ),
      };
    case '/api/admin/support/:requestId':
    case '/api/admin/support/:requestId/conversation':
    case '/api/admin/support/:requestId/replies':
    case '/api/admin/support/:requestId/replies/:messageId/retry':
    case '/api/admin/support/:requestId/repeated-messages':
    case '/api/admin/support/:requestId/:kind': {
      const id = objectId(params?.requestId);
      return {
        label: 'Support request',
        href: id ? `/admin/support/requests/${id}` : null,
      };
    }
    case '/api/admin/support-message-reviews/:reviewId':
    case '/api/admin/support-message-reviews/:reviewId/repeated-messages': {
      const id = objectId(params?.reviewId);
      return {
        label: 'Message review',
        href: id ? `/admin/support/message-reviews/${id}` : null,
      };
    }
    case '/api/admin/support':
      return { label: 'Support inbox', href: supportInboxHref(query) };
    case '/api/admin/support-members':
      return { label: 'Support member search', href: '/admin/support/members' };
    case '/api/admin/support-members/:memberId':
    case '/api/admin/support-members/:memberId/resend-confirmation':
    case '/api/admin/support-members/:memberId/flag': {
      const member = slug(params?.memberId);
      return {
        label: 'Support member',
        href: member
          ? `/admin/support/member/${encodeURIComponent(member)}`
          : null,
      };
    }
    case '/api/admin/network-connections/:memberId':
      return {
        label: 'External connection history',
        href: memberHref(params?.memberId),
      };
    case '/api/admin/notes':
      return {
        label: 'Member notes',
        href: memberHref(objectId(body?.userId) ?? query?.userId),
      };
    case '/api/admin/user':
      return {
        label: 'Member report',
        href: memberHref(body?.id, body?.username),
      };
    case '/api/admin/user/change-role':
      return { label: 'Member role change', href: memberHref(body?.id) };
    case '/api/admin/threads': {
      const id = objectId(body?.userId);
      const username = slug(body?.username);
      const search = id
        ? `userId=${encodeURIComponent(id)}`
        : username
          ? `username=${encodeURIComponent(username)}`
          : null;
      return {
        label: 'Member message threads',
        href: search ? `/admin/threads?${search}` : null,
      };
    }
    case '/api/admin/users':
    case '/api/admin/users/by-role':
    case '/api/admin/users/by-last-ip-hash':
      return { label: 'Member search', href: '/admin/search-users' };
    case '/api/admin/circles/:circle': {
      const circle = slug(params?.circle);
      return {
        label: 'Circle',
        href: circle ? `/admin/circles/${encodeURIComponent(circle)}` : null,
      };
    }
    case '/api/admin/dashboard':
      return { label: 'Admin dashboard', href: '/admin' };
    default:
      return (
        adminPages.get(route ?? '') ?? {
          label: route ? 'Other admin activity' : 'Unknown route',
          href: null,
        }
      );
  }
}
