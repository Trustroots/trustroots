// External dependencies
import { cn } from '@trustroots/ui/cn';
import useMediaQuery from '@/modules/core/client/hooks/use-media-query';
import { Select } from '@trustroots/ui/Select';
import { useLocation, useNavigate } from '@tanstack/react-router';
import React, { useEffect } from 'react';
import { useAuth } from '@trustroots/core/auth';
import { registerAdminElevationInterceptor } from '../api/admin-elevation';
import AdminElevationPrompt from './AdminElevationPrompt.component';

function adminHref(path: string) {
  return path ? `/admin/${path}` : '/admin';
}

export default function AdminHeader() {
  const compact = useMediaQuery('(max-width: 991px)');
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const isAdmin = hasRole('admin');
  const isSupport = hasRole('support-team');
  const isWelcomeTeam = hasRole('welcome-team');
  const currentPath = useLocation({
    select: location => location.pathname,
  }).replace(/^\/admin\/?/, '');

  useEffect(() => {
    registerAdminElevationInterceptor();
    const input = document.querySelector<HTMLInputElement>(
      ':is(.container, [class~="tw:page-container"]) input:not([type="hidden"]):not([disabled])',
    );

    if (input) {
      input.focus({ preventScroll: true });
    }
  }, []);

  const groups = [
    {
      id: 'support',
      label: 'Member support',
      pages: [
        { path: '', label: 'Dashboard' },
        { path: 'support', label: 'Support inbox' },
        { path: 'support/members', label: 'Member search' },
        { path: 'support/flagged', label: 'Flagged members' },
        { path: 'network-connections', label: 'External connection search' },
        { path: 'staff-blockers', label: 'Staff blockers' },
        { path: 'location-corrections', label: 'Location corrections' },
      ],
    },
    {
      id: 'circles',
      label: 'Circles',
      pages: [
        { path: 'circles', label: 'Circles' },
        { path: 'hackerspaces', label: 'Hackerspaces' },
      ],
    },
    {
      id: 'experiences',
      label: 'Experiences',
      pages: [
        { path: 'reference-threads', label: 'Reference threads' },
        { path: 'experience-changes', label: 'Experience changes' },
      ],
    },
    {
      id: 'outreach',
      label: 'Outreach',
      pages: [
        { path: 'acquisition-stories', label: 'Acquisition stories' },
        { path: 'newsletter', label: 'Newsletter' },
        { path: 'nostr', label: 'Nostr' },
        { path: 'email', label: 'Email' },
      ],
    },
    {
      id: 'audit',
      label: 'Audit',
      pages: [
        { path: 'audit-log', label: 'Audit log' },
        { path: 'username-changes', label: 'Username changes' },
        { path: 'gravatar', label: 'Gravatar' },
        { path: 'signup-review-rules', label: 'Signup watchlist' },
        { path: 'mongo', label: 'MongoDB' },
      ],
    },
  ]
    .map(group => ({
      ...group,
      pages: group.pages.filter(
        page =>
          isAdmin ||
          ([
            '',
            'support',
            'support/members',
            'support/flagged',
            'experience-changes',
            'network-connections',
          ].includes(page.path) &&
            isSupport) ||
          (page.path === 'staff-blockers' && (isWelcomeTeam || isSupport)) ||
          page.path === 'acquisition-stories' ||
          ((isWelcomeTeam || isSupport) &&
            page.path === 'location-corrections'),
      ),
    }))
    .filter(group => group.pages.length > 0);

  const currentPage = groups
    .flatMap(group => group.pages)
    .find(page => page.path === currentPath);

  const isActivePage = (path: string) => {
    if (path === 'support') {
      return (
        currentPath === path ||
        currentPath.startsWith('support/requests/') ||
        currentPath.startsWith('support/member/')
      );
    }
    if (path === 'support/members') return currentPath === path;
    return currentPath === path || currentPath.startsWith(`${path}/`);
  };

  const renderTab = ({ path, label }: { path: string; label: string }) => {
    const active = isActivePage(path);
    return (
      <li key={path} className={cn({ active })}>
        <a href={adminHref(path)} aria-current={active ? 'page' : undefined}>
          {label}
        </a>
      </li>
    );
  };

  return (
    <>
      <AdminElevationPrompt />
      <nav
        className="navbar navbar-white navbar-admin tw:max-md:py-2!"
        aria-label="Administration"
      >
        <div className="tw:page-container">
          {compact ? (
            <label className="tw:m-0! tw:flex tw:w-full tw:items-center tw:gap-3">
              <span className="tw:shrink-0 tw:text-sm tw:font-semibold tw:text-[#36534d]">
                Admin menu
              </span>
              <Select
                className="tw:h-11 tw:min-w-0 tw:flex-1 tw:appearance-auto tw:rounded-lg tw:text-base"
                value={currentPage ? adminHref(currentPage.path) : ''}
                onChange={event => {
                  void navigate({ to: event.currentTarget.value });
                }}
              >
                {!currentPage && (
                  <option value="" disabled>
                    {currentPath.startsWith('user/')
                      ? 'Member details'
                      : 'Go to section…'}
                  </option>
                )}
                {groups.map(group => (
                  <optgroup key={group.id} label={group.label}>
                    {group.pages.map(page => (
                      <option key={page.path} value={adminHref(page.path)}>
                        {page.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </label>
          ) : (
            <div className="admin-nav-groups">
              {groups.map(group => (
                <div className="admin-nav-group" key={group.id}>
                  <div
                    className="admin-nav-group__label"
                    id={`admin-nav-${group.id}`}
                  >
                    {group.label}
                  </div>
                  <ul
                    className="nav navbar-nav"
                    aria-labelledby={`admin-nav-${group.id}`}
                  >
                    {group.pages.map(renderTab)}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </nav>
    </>
  );
}

AdminHeader.propTypes = {};
