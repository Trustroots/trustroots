import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readApiError } from '@/modules/users/client/utils/api-error';
import MeetingHandshakeIcon from '@/modules/core/client/components/MeetingHandshakeIcon';
import MetInRealLife from '@/modules/core/client/components/MetInRealLife';
import { Button } from '@trustroots/ui/Button';
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@trustroots/ui/Modal';
import {
  type MeetingStatus,
  fetchMetInRealLife,
  setMetInRealLife,
} from '@/modules/messages/client/api/messages.api';

export default function MeetingCheckbox({
  memberId,
  compact,
}: {
  memberId: string;
  compact: boolean;
}) {
  const { t } = useTranslation('messages');
  const [status, setStatus] = useState<MeetingStatus | null>(null);
  const [confirmation, setConfirmation] = useState({
    open: false,
    answer: false,
  });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'load' | 'save' | 'unavailable' | null>(
    null,
  );

  async function load() {
    setBusy(true);
    setError(null);
    try {
      setStatus(await fetchMetInRealLife(memberId));
    } catch (error) {
      const { status } = readApiError(error);
      setError(status === 404 || status === 403 ? 'unavailable' : 'load');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, [memberId]);

  async function save(confirmed: boolean) {
    setError(null);
    setBusy(true);
    try {
      setStatus(await setMetInRealLife(memberId, confirmed));
    } catch {
      setError('save');
    } finally {
      setBusy(false);
    }
  }

  function closeConfirmation() {
    setConfirmation({ ...confirmation, open: false });
  }

  if (error === 'unavailable') return null;
  const controls = (
    <div className="tw:grid tw:gap-2 tw:text-start tw:wrap-anywhere">
      <label className="tw:m-0 tw:flex tw:min-h-8 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-md tw:text-text tw:hover:bg-brand-primary/10 tw:focus-within:outline-2 tw:focus-within:outline-brand-primary">
        {!status?.metInRealLife && <MeetingHandshakeIcon />}
        <span className="tw:grow tw:text-[14px] tw:font-semibold">
          {t('Met in real life?')}
        </span>
        <input
          type="checkbox"
          className="tw:m-0 tw:size-5 tw:shrink-0 tw:accent-brand-primary"
          checked={status?.confirmedByMe ?? false}
          disabled={busy || status === null}
          onChange={event =>
            setConfirmation({ open: true, answer: event.target.checked })
          }
        />
      </label>
      {!status?.metInRealLife && status?.confirmedByMe && (
        <span
          role="status"
          className="tw:flex tw:items-center tw:gap-2 tw:rounded-md tw:bg-amber-50 tw:px-2 tw:py-1.5 tw:text-[13px] tw:font-medium tw:text-amber-900"
        >
          <span
            aria-hidden="true"
            className="tw:size-1.5 tw:shrink-0 tw:rounded-full tw:bg-amber-600"
          />
          {t('Awaiting their confirmation')}
        </span>
      )}
      <small className="tw:block tw:text-[12px] tw:leading-4.5 tw:text-black/65">
        {t('Once you both confirm, Trustroots members can see you’ve met.')}
      </small>
      {error === 'load' && (
        <span role="alert">
          {t('Failed to load meeting status.')}{' '}
          <Button
            type="button"
            size="sm"
            variant="link"
            onClick={() => void load()}
          >
            {t('Retry')}
          </Button>
        </span>
      )}
      {error === 'save' && (
        <span role="alert">
          {t('Could not save your change. Please try again.')}
        </span>
      )}
      <Modal open={confirmation.open} onClose={closeConfirmation}>
        <ModalHeader>
          <ModalTitle>
            {confirmation.answer
              ? t('Confirm that you’ve met?')
              : t('Withdraw your confirmation?')}
          </ModalTitle>
        </ModalHeader>
        <ModalBody>
          {confirmation.answer
            ? t('Once you both confirm, Trustroots members can see you’ve met.')
            : t(
                'Withdrawing your confirmation removes any shared meeting badge.',
              )}
        </ModalBody>
        <ModalFooter>
          <Button type="button" onClick={closeConfirmation}>
            {t('Cancel', { ns: 'core' })}
          </Button>
          <Button
            type="button"
            intent="primary"
            disabled={!confirmation.open}
            onClick={() => {
              closeConfirmation();
              void save(confirmation.answer);
            }}
          >
            {confirmation.answer
              ? t('Confirm meeting')
              : t('Withdraw confirmation')}
          </Button>
        </ModalFooter>
      </Modal>
    </div>
  );

  const badge = status?.metInRealLife && <MetInRealLife />;
  if (!compact)
    return (
      <>
        {controls}
        {badge}
      </>
    );
  return (
    <details>
      <summary className="tw:w-fit tw:cursor-pointer tw:py-1 tw:text-sm tw:text-muted">
        {badge || t('Meeting status')}
      </summary>
      {controls}
    </details>
  );
}
