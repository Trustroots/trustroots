import React, { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '@trustroots/core/http-client';
import { Alert } from '@trustroots/ui/Alert';
import { Button } from '@trustroots/ui/Button';
import { Input } from '@trustroots/ui/Input';
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@trustroots/ui/Modal';
import { confirmAdminWithPasskey } from '@trustroots/users/client/api/passkeys.api.ts';
import {
  cancelAdminPassword,
  finishAdminPasskeyConfirmation,
  isAdminElevationPending,
  isAdminPasskeySupported,
  submitAdminPassword,
} from '../api/admin-elevation';

export default function AdminElevationPrompt() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [confirmingPasskey, setConfirmingPasskey] = useState(false);
  const passkeyButton = useRef<HTMLButtonElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const openPrompt = () => {
      setPassword('');
      setError('');
      setOpen(true);
    };
    window.addEventListener('trustroots:admin-elevation', openPrompt);
    if (isAdminElevationPending()) {
      openPrompt();
    }
    return () => {
      window.removeEventListener('trustroots:admin-elevation', openPrompt);
    };
  }, []);

  if (!open) {
    return null;
  }

  const canUsePasskey =
    isAdminPasskeySupported() &&
    typeof window.PublicKeyCredential === 'function';

  async function submitPasskey() {
    setError('');
    setConfirmingPasskey(true);
    try {
      await confirmAdminWithPasskey();
      setOpen(false);
      finishAdminPasskeyConfirmation();
    } catch (error) {
      setError(
        getErrorMessage(
          error,
          'Passkey confirmation did not complete. Try again or use your password.',
        ),
      );
    } finally {
      setConfirmingPasskey(false);
    }
  }

  function cancel() {
    setOpen(false);
    cancelAdminPassword();
  }

  return (
    <Modal
      open={open}
      onClose={cancel}
      dismissible={!confirmingPasskey}
      initialFocus={canUsePasskey ? passkeyButton : passwordInput}
    >
      <form
        onSubmit={event => {
          event.preventDefault();
          if (confirmingPasskey) return;
          if (!password) {
            setError('Enter your current password.');
            return;
          }
          setOpen(false);
          submitAdminPassword(password);
        }}
      >
        <ModalHeader>
          <ModalTitle>Confirm admin access</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div className="tw:grid tw:gap-4">
            <p className="tw:m-0 tw:text-muted">
              Unlock admin tools for the next half hour.
            </p>
            {canUsePasskey && (
              <>
                <Button
                  ref={passkeyButton}
                  type="button"
                  intent="primary"
                  className="tw:w-full"
                  onClick={submitPasskey}
                  disabled={confirmingPasskey}
                >
                  {confirmingPasskey ? 'Waiting for passkey…' : 'Use a passkey'}
                </Button>
                <div
                  aria-hidden="true"
                  className="tw:flex tw:items-center tw:gap-3 tw:text-sm tw:text-muted"
                >
                  <span className="tw:h-px tw:flex-1 tw:bg-(--tr-control-border)" />
                  or
                  <span className="tw:h-px tw:flex-1 tw:bg-(--tr-control-border)" />
                </div>
              </>
            )}
            <div className="tw:grid tw:gap-1.5">
              <label
                htmlFor="admin-elevation-password"
                className="tw:m-0 tw:font-medium"
              >
                Current password
              </label>
              <Input
                ref={passwordInput}
                id="admin-elevation-password"
                type="password"
                autoComplete="current-password"
                value={password}
                disabled={confirmingPasskey}
                onChange={event => setPassword(event.target.value)}
              />
            </div>
            {error && (
              <Alert intent="danger" role="alert" className="tw:mb-0">
                {error}
              </Alert>
            )}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            disabled={confirmingPasskey}
            onClick={cancel}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            intent="primary"
            variant={canUsePasskey ? 'soft' : 'solid'}
            disabled={confirmingPasskey}
          >
            Continue
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
