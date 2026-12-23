import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import '@/config/client/i18n';
import { cn } from '@trustroots/ui/cn';
import { Badge } from '@trustroots/ui/Badge';
import { Button } from '@trustroots/ui/Button';
import MetInRealLife from '@/modules/core/client/components/MetInRealLife';
import MemberIdentity from '@/modules/users/client/components/MemberIdentity';
import type { ContactListEntry } from '../types';

type ContactSituation = 'confirmed' | 'unconfirmedFromMe' | 'unconfirmedToMe';

export default function ContactPresentational({
  className,
  contact,
  avatarSize = 128,
  hideMeta = false,
  inline = false,
  situation,
  onClickRemove,
}: {
  className?: string;
  contact: ContactListEntry;
  avatarSize?: number;
  hideMeta?: boolean;
  inline?: boolean;
  situation: ContactSituation;
  onClickRemove: () => void;
}) {
  const { t } = useTranslation('contacts') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

  const { username, displayName, locationFrom, locationLiving } = contact.user;
  const details = (
    <div
      className={cn(
        'contact-details',
        inline &&
          'tw:my-2 tw:grid tw:justify-items-start tw:gap-1 tw:text-sm tw:wrap-anywhere',
      )}
    >
      {inline && contact.confirmed && (
        <Badge intent="neutral" variant="outline" className="tw:text-text">
          {t('Contact')}
        </Badge>
      )}
      {contact.metInRealLife && (
        <div>
          <MetInRealLife />
        </div>
      )}
      {(locationLiving || locationFrom) && (
        <div className="contact-locations">
          {locationLiving && (
            <div>
              <i className="icon-fw icon-building text-muted"></i>
              <small>
                <Trans ns="contacts" values={{ locationLiving }}>
                  Lives in{' '}
                  <a href={`/search?location=${locationLiving}`}>
                    {'{{locationLiving}}'}
                  </a>
                </Trans>
              </small>
            </div>
          )}
          {locationFrom && (
            <div>
              <i className="icon-fw icon-home text-muted"></i>
              <small>
                <Trans ns="contacts" values={{ locationFrom }}>
                  From{' '}
                  <a href={`/search?location=${locationFrom}`}>
                    {'{{locationFrom}}'}
                  </a>
                </Trans>
              </small>
            </div>
          )}
        </div>
      )}
      {!hideMeta && (
        <small className="text-muted contact-date">
          {contact.confirmed === true &&
            (t('Since {{created, LL}}', {
              created: new Date(contact.created || ''),
            }) as string)}
          {contact.confirmed === false &&
            (t('Requested {{created, LL}}', {
              created: new Date(contact.created || ''),
            }) as string)}
        </small>
      )}
      {/* Authenticated user requested this connection */}
      {situation === 'unconfirmedFromMe' && (
        <div className="contact-confirm">
          <small className="text-warning">
            <em>{t('Contact request sent and pending.') as string}</em>
          </small>
          <Button
            type="button"
            intent="primary"
            size="xs"
            onClick={onClickRemove}
          >
            {t('Revoke Request') as string}
          </Button>
        </div>
      )}
      {/* Authenticated user received this request */}
      {situation === 'unconfirmedToMe' && (
        <div className="contact-confirm">
          <small>
            <em>{t('You received a contact request.') as string}</em>
          </small>
          <div
            className={cn(
              'contact-actions',
              inline && 'tw:flex tw:flex-wrap tw:gap-2',
            )}
          >
            <Button
              intent="primary"
              size="xs"
              render={<a href={`/contact-confirm/${contact._id}`} />}
            >
              {t('Confirm Request') as string}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClickRemove}
            >
              {t('Decline Request') as string}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
  if (inline) return details;

  return (
    <div
      className={['member-card-surface', className].filter(Boolean).join(' ')}
    >
      <a
        className="contact-identity"
        href={`/profile/${encodeURIComponent(username)}`}
        aria-label={displayName}
      >
        <MemberIdentity user={contact.user} size={avatarSize} />
      </a>
      {details}
    </div>
  );
}
