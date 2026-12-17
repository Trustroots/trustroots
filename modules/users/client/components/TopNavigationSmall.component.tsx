import React, { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@trustroots/ui/Button';
import { cn } from '@trustroots/ui/cn';
import { rememberOutreachSource } from '@trustroots/analytics/client';
import { getAdminUserHref } from '@/modules/core/client/utils/admin-member-link';
import { useTranslation } from 'react-i18next';
import type { ExperienceAction } from '../profile-experiences';
import type { ProfileContact, ProfileContacts } from '../profile-contacts';

interface TopNavigationSmallProps {
  RemoveContact: ProfileContacts['Remove'];
  isAdmin?: boolean;
  username: string;
  contact?: ProfileContact | null;
  experienceAction?: ExperienceAction;
  isResolved: boolean;
  selfId: string;
  userId: string;
  onContactRemoved: (contact: ProfileContact) => void;
}

interface NavigationLink {
  id: string;
  label: string;
  link?: string;
  onClick?: () => void;
}

export default function TopNavigationSmall({
  RemoveContact,
  isAdmin = false,
  username,
  contact,
  experienceAction,
  isResolved,
  selfId,
  userId,
  onContactRemoved,
}: TopNavigationSmallProps) {
  // @TODO this hacky fix should be removed and the data should be consistent
  if (contact) {
    if (typeof contact.userFrom === 'object') {
      contact.userFrom = contact.userFrom._id;
    }
    if (typeof contact.userTo === 'object') {
      contact.userTo = contact.userTo._id;
    }
  }

  const actions = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(56);
  useLayoutEffect(() => {
    const bar = actions.current!;
    const measure = () => setHeight(bar.offsetHeight);
    measure();
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const [showRemoveModal, setShowRemoveModal] = useState(false);

  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

  const isSelf = selfId === userId;

  let links: NavigationLink[];
  if (isSelf) {
    links = [
      {
        id: 'edit-profile',
        label: t('Edit your profile'),
        link: '/profile/edit',
      },
    ];
  } else {
    links = [
      {
        id: 'send-message',
        label: t('Send a message'),
        link: `/messages/${username}`,
        onClick: () => rememberOutreachSource(username, 'profile'),
      },
    ];

    if (experienceAction) {
      links.push({
        id: 'share-experience',
        label: experienceAction.label,
        link: experienceAction.href,
      });
    }

    if (isResolved && contact) {
      const contactLink = !contact._id
        ? {
            id: 'add-contact',
            label: t('Add contact'),
            link: `/contact-add/${userId}`,
            onClick: () => rememberOutreachSource(username, 'profile'),
          }
        : contact.confirmed
          ? {
              id: 'remove-contact',
              label: t('Remove contact'),
              onClick: () => setShowRemoveModal(true),
            }
          : {
              id: 'delete-contact-request',
              label: t('Delete contact request'),
              onClick: () => setShowRemoveModal(true),
            };

      links.push(contactLink);
    }
  }

  if (isAdmin && userId) {
    links.push({
      id: 'admin',
      label: 'Admin',
      link: getAdminUserHref({ _id: userId, username }),
    });
  }

  function handleRemoveSuccess() {
    setShowRemoveModal(false);

    // Notify the parent about the removal.
    onContactRemoved(contact as ProfileContact);
  }

  return (
    <>
      {contact?._id && (
        <RemoveContact
          selfId={selfId}
          contact={contact as ProfileContact & { _id: string }}
          show={showRemoveModal}
          onSuccess={handleRemoveSuccess}
          onCancel={() => setShowRemoveModal(false)}
        />
      )}
      <div
        aria-hidden="true"
        className="tw:mt-[var(--tr-header-height,44px)] tw:sm:hidden"
        style={{ height }}
      />
      <nav
        ref={actions}
        className="navbar-fixed-top-below tw:fixed tw:inset-x-0 tw:flex tw:gap-1.5 tw:overflow-x-auto tw:max-[360px]:gap-1 tw:max-[360px]:px-2! tw:border-0 tw:border-b tw:border-solid tw:border-[#e1e9e7] tw:bg-white tw:px-4 tw:py-2 tw:sm:hidden"
      >
        {links.map(({ id, label, link, onClick }) => (
          <Button
            key={id}
            render={link ? <a href={link} aria-label={label} /> : undefined}
            onClick={onClick}
            size="sm"
            variant="soft"
            intent="primary"
            className={cn(
              'tw:inline-flex tw:grow tw:items-center tw:justify-center tw:min-h-10 tw:min-w-min tw:max-w-full tw:rounded-lg tw:px-1.5 tw:text-[13px] tw:leading-tight tw:font-medium tw:whitespace-normal tw:break-words tw:text-[#116755]! tw:max-[360px]:px-1 tw:max-[360px]:text-xs',
              id === 'send-message' || id === 'edit-profile'
                ? 'tw:border-[#b6e2d7] tw:bg-[#e6f7f2]'
                : 'tw:border-[#dce6e3] tw:bg-[#f8fbfa]',
            )}
          >
            {label}
          </Button>
        ))}
      </nav>
    </>
  );
}
