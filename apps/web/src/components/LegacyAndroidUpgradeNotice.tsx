import React, { useState } from 'react';
import { Alert } from '@trustroots/ui/Alert';
import { Button } from '@trustroots/ui/Button';
import {
  Modal,
  ModalBody,
  ModalHeader,
  ModalTitle,
} from '@trustroots/ui/Modal';
import { useTranslation } from 'react-i18next';

const downloadUrl = 'https://team.trustroots.org/apps/latest-apk/';

export default function LegacyAndroidUpgradeNotice() {
  const { t } = useTranslation('core');
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* The fixed sign-in panel otherwise covers the notice on headerless pages. */}
      <Alert
        intent="warning"
        role="note"
        className="tw:z-10 tw:mb-0 tw:flex tw:w-full tw:flex-wrap tw:items-center tw:justify-center tw:gap-x-2 tw:gap-y-1 tw:rounded-none tw:border-0 tw:px-2 tw:py-1 tw:text-center tw:text-sm"
      >
        <strong>{t('This app is no longer supported.')}</strong>
        <Button
          intent="info"
          size="sm"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {t('How to switch')}
        </Button>
      </Alert>
      <Modal open={open} onClose={() => setOpen(false)} scrollable>
        <ModalHeader closeLabel={t('Close')}>
          <ModalTitle>
            {t('Switch to the new Trustroots app for Android')}
          </ModalTitle>
        </ModalHeader>
        <ModalBody>
          <p>
            {t(
              'The new app installs separately. Both apps are called Trustroots.',
            )}
          </p>
          <p>
            <strong>{t('See two Trustroots icons?')}</strong>{' '}
            {t('Open the other Trustroots icon in your app list.')}
          </p>
          <p>
            <strong>
              {t('Downloaded the file but haven’t installed it?')}
            </strong>{' '}
            {t(
              'Open the Trustroots file in Downloads. Tap Install, then Open.',
            )}
          </p>
          <p>
            <strong>{t('Haven’t downloaded it yet?')}</strong>{' '}
            <Button
              variant="link"
              className="tw:p-0 tw:text-link-hover"
              render={<a href={downloadUrl} />}
              onClick={event => {
                const bridge = window.ReactNativeWebView;
                if (typeof bridge?.postMessage === 'function') {
                  bridge.postMessage(
                    JSON.stringify({ action: 'openUrl', url: downloadUrl }),
                  );
                  event.preventDefault();
                }
              }}
            >
              {t('Download for Android')}
            </Button>
          </p>
          <p>
            {t(
              'Sign in to the new app with your existing Trustroots account. Then uninstall this old app. Press and hold the icon that opened this message and tap Uninstall.',
            )}
          </p>
        </ModalBody>
      </Modal>
    </>
  );
}
