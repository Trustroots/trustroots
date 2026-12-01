import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import MetInRealLife from '@/modules/core/client/components/MetInRealLife';
import { Button } from '@trustroots/ui/Button';
import {
  fetchMetInRealLife,
  confirmMetInRealLife,
} from '@/modules/messages/client/api/messages.api';

export default function MeetingCheckbox({ memberId }: { memberId: string }) {
  const { t } = useTranslation('messages');
  const [checked, setChecked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'load' | 'save' | null>(null);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      setChecked(await fetchMetInRealLife(memberId));
    } catch {
      setError('load');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, [memberId]);

  async function confirm() {
    setError(null);
    setBusy(true);
    try {
      await confirmMetInRealLife(memberId);
      setChecked(true);
    } catch {
      setError('save');
    } finally {
      setBusy(false);
    }
  }

  if (checked) return <MetInRealLife />;

  return (
    <div>
      <label className="tw:inline-flex tw:min-h-9 tw:cursor-pointer tw:items-center tw:gap-2">
        <input
          type="checkbox"
          checked={false}
          disabled={busy || checked === null}
          onChange={() => void confirm()}
        />
        {t('Have you met in real life?')}
      </label>
      <small className="tw:block tw:text-muted">
        {t('Your confirmation is permanent.')}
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
    </div>
  );
}
