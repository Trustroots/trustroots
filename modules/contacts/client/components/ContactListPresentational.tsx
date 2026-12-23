import { Button } from '@trustroots/ui/Button';
import { Select } from '@trustroots/ui/Select';
import { Input } from '@trustroots/ui/Input';
import React, { useState } from 'react';
import '@/config/client/i18n';
import { useTranslation } from 'react-i18next';
import Contact from './Contact';
import type { ContactListEntry } from '../types';

export default function ContactListPresentational({
  selfId,
  compact,
  previewLimit,
  cardsByMember,
  contacts,
  filter,
  onContactRemoved,
  onFilterChange,
}: {
  selfId: string;
  compact?: boolean;
  previewLimit?: number;
  cardsByMember?: ReadonlyMap<string, () => React.ReactNode>;
  contacts: ContactListEntry[];
  filter: string;
  onContactRemoved: (contact: ContactListEntry) => void;
  onFilterChange: (filter: string) => void;
}) {
  const { t } = useTranslation('contacts') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const [expanded, setExpanded] = useState(false);
  const [sortBy, setSortBy] = useState<'date' | 'name'>('date');

  const sortContacts = (items: ContactListEntry[]) =>
    [...items].sort((a, b) => {
      if (sortBy === 'name') {
        return (a.user.displayName || a.user.username).localeCompare(
          b.user.displayName || b.user.username,
          undefined,
          { sensitivity: 'base' },
        );
      }
      return (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0);
    });

  const confirmed = sortContacts(contacts.filter(contact => contact.confirmed));
  const unconfirmed = sortContacts(
    contacts.filter(contact => !contact.confirmed),
  );

  /**
   * We can also apply a filter on users
   * to see only a subset of users, who contain a specified string
   */
  const confirmedFiltered = filterContacts(confirmed, filter);
  const unconfirmedFiltered = filterContacts(unconfirmed, filter);
  const total = confirmedFiltered.length + unconfirmedFiltered.length;
  const limit = expanded ? total : (previewLimit ?? total);
  const groups = [
    unconfirmedFiltered.slice(0, limit),
    confirmedFiltered.slice(0, Math.max(0, limit - unconfirmedFiltered.length)),
  ];

  return (
    <div className="contacts-list">
      {!compact && (
        <div className="tw:grid-row tw:mt-5 tw:mb-3">
          <div className="tw:grid-col-12 tw:sm:grid-col-5">
            <h4 className="text-muted">
              {/* Confirmed contacts */}
              <span>
                {t('{{count}} contacts', { count: confirmed.length }) as string}
              </span>{' '}
              {/* Pending contacts */}
              {unconfirmed.length > 0 && (
                <small>
                  {
                    t('(additional {{count}} pending)', {
                      count: unconfirmed.length,
                    }) as string
                  }
                </small>
              )}
            </h4>
          </div>

          <div className="tw:grid-col-12 tw:sm:grid-col-7">
            <div className="contacts-list-controls">
              <div className="form-group">
                <label htmlFor="contacts-sort">{t('Sort by') as string}</label>
                <Select
                  id="contacts-sort"
                  value={sortBy}
                  onChange={event =>
                    setSortBy(event.target.value as 'date' | 'name')
                  }
                >
                  <option value="date">
                    {t('Date added (newest first)') as string}
                  </option>
                  <option value="name">{t('Name (A–Z)') as string}</option>
                </Select>
              </div>
              {(contacts.length >= 6 || filter) && (
                <div className="form-group">
                  <label htmlFor="contacts-search" className="sr-only">
                    {t('Search contacts') as string}
                  </label>
                  <Input
                    id="contacts-search"
                    type="text"
                    onChange={event => onFilterChange(event.target.value)}
                    placeholder={t('Search contacts') as string}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {
        // Produce two rows, one for unconfirmed contacts and another for confirmed contacts
        groups.map(
          (filteredContacts, index) =>
            filteredContacts.length > 0 && (
              <div className="contacts-grid" key={index}>
                {filteredContacts.map(contact => (
                  <div key={contact._id}>
                    {cardsByMember?.get(contact.user._id)?.() ?? (
                      <Contact
                        className="contacts-contact panel panel-default"
                        contact={contact}
                        avatarSize={64}
                        selfId={selfId}
                        onContactRemoved={() => onContactRemoved(contact)}
                      />
                    )}
                  </div>
                ))}
              </div>
            ),
        )
      }
      {total > limit && (
        <Button
          type="button"
          variant="outline"
          onClick={() => setExpanded(true)}
        >
          {t('Show all {{count}} contacts', { count: total })}
        </Button>
      )}
      <p className="tw:mt-4 tw:text-sm tw:text-muted">
        {
          t(
            'The “Met in real life” badge appears when both members confirm, including when both have published that they met.',
          ) as string
        }
      </p>
    </div>
  );
}

/**
 * Filters contacts whose user has a string field containing the given text.
 * Case insensitive, shallow fields only.
 * @TODO improve it!
 */
function filterContacts(
  contacts: ContactListEntry[],
  filter: string,
): ContactListEntry[] {
  return contacts.filter(({ user }) => {
    for (const value of Object.values(user)) {
      if (
        typeof value === 'string' &&
        value.toLowerCase().includes(filter.toLowerCase())
      )
        return true;
    }
    return false;
  });
}
