import React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { Button } from '@trustroots/ui/Button';
import ActivateProfileNotice from '@/modules/users/client/components/ActivateProfileNotice.component';
import MemberIdentity from '@/modules/users/client/components/MemberIdentity';
import * as contactsApi from '@/modules/contacts/client/api/contacts.api';
import LoadingIndicator from '@/modules/core/client/components/LoadingIndicator';
import { readApiError } from '@/modules/users/client/utils/api-error';
import type { UserProfile } from '@/modules/users/client/types';
import { Alert } from '@trustroots/ui/Alert';

export default function ContactConfirmPage({ user }: { user: UserProfile }) {
  const { t } = useTranslation('contacts') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const { contactId } = useParams({ strict: false });
  const contactQuery = useQuery({
    queryKey: ['contact-confirm', contactId],
    queryFn: () => contactsApi.getByContactId(contactId),
    enabled: Boolean(contactId),
    retry: false,
  });
  const confirm = useMutation({
    mutationFn: () => contactsApi.confirm(contactId),
  });
  const contact = contactQuery.data;
  const isWrongCode = contactQuery.isError;
  const isConnected = Boolean(contact?.confirmed) || confirm.isSuccess;
  const isFetching = contactQuery.isLoading;
  const isLoading = confirm.isPending;

  const success = confirm.isSuccess
    ? t('You two are now connected!')
    : contact?.confirmed
      ? t('You two are already connected. Great!')
      : '';

  function loadError() {
    if (!contactId) return t('Something went wrong. Try again.');
    if (contactQuery.isError) {
      return readApiError(contactQuery.error).status === 404
        ? t(
            'Could not find contact request. Check the confirmation link from email or you might be logged in with wrong user?',
          )
        : t('Something went wrong. Try again.');
    }
    return contact && !contact.confirmed && contact.userTo._id !== user._id
      ? t('You must wait until they confirm your connection.')
      : '';
  }
  const error = confirm.isError
    ? readApiError(confirm.error).message ||
      t('Something went wrong. Try again.')
    : loadError();

  function handleConfirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    confirm.mutate();
  }

  if (!user.public) {
    return (
      <section className="tw:page-container container-spacer">
        <ActivateProfileNotice />
      </section>
    );
  }

  const canConfirm =
    contact && !isConnected && !isWrongCode && contact.userTo._id === user._id;

  return (
    <section className="tw:page-container container-spacer">
      <form onSubmit={handleConfirm} autoComplete="off">
        <div className="tw:grid-row">
          <div className="tw:grid-col-12 tw:sm:grid-offset-1 tw:sm:grid-col-10 tw:md:grid-offset-2 tw:md:grid-col-8 tw:lg:grid-offset-3 tw:lg:grid-col-6">
            <div className="page-header">
              <h2>{t('Confirm contact') as string}</h2>
            </div>

            {isFetching && <LoadingIndicator />}

            {canConfirm && (
              <div className="panel panel-default contacts-connection">
                <div className="panel-body">
                  <div className="tw:grid-row">
                    <div className="tw:grid-col-12 tw:sm:grid-col-5">
                      <MemberIdentity user={contact.userFrom} size={64} />
                    </div>
                    <div className="tw:max-sm:hidden tw:sm:grid-col-2">
                      <i className="icon-exchange icon-3x text-muted contacts-connection-divider" />
                    </div>
                    <div className="tw:grid-col-12 tw:sm:grid-col-5 tw:max-sm:mt-2.5">
                      <MemberIdentity user={contact.userTo} size={64} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {success && (
              <Alert intent="success" role="status">
                <h4>{success}</h4>
                {contact && (
                  <p>
                    <strong>
                      <a href={`/profile/${contact.userFrom.username}`}>
                        {contact.userFrom.displayName}
                      </a>
                    </strong>{' '}
                    &amp;{' '}
                    <strong>
                      <a href={`/profile/${contact.userTo.username}`}>
                        {contact.userTo.displayName}
                      </a>
                    </strong>
                    .
                  </p>
                )}
              </Alert>
            )}
            {error && (
              <Alert className="tw:text-center" intent="danger" role="alert">
                <strong>{error}</strong>
              </Alert>
            )}

            {canConfirm && (
              <div className="text-center">
                <Button
                  type="submit"
                  intent="primary"
                  size="lg"
                  disabled={isLoading}
                >
                  {isLoading
                    ? (t('Wait a moment…') as string)
                    : (t('Confirm contact') as string)}
                </Button>
                <br />
                <br />
                <a
                  href={`/profile/${contact.userTo.username}`}
                  className="text-muted"
                >
                  {t('Cancel') as string}
                </a>
              </div>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
