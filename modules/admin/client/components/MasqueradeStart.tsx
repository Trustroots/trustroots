import { Input } from '@trustroots/ui/Input';
import { Textarea } from '@trustroots/ui/Textarea';
import { Button } from '@trustroots/ui/Button';
import React, { useState, type FormEvent } from 'react';
import {
  Modal,
  ModalHeader,
  ModalTitle,
  ModalBody,
  ModalFooter,
} from '@trustroots/ui/Modal';
import http, { getErrorMessage } from '@/modules/core/client/api/http-client';
import { viewNavigation } from '@/modules/core/client/services/member-view';

export default function MasqueradeStart({
  targetId,
  username,
}: {
  targetId: string;
  username: string;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  function close() {
    if (pending) return;
    setOpen(false);
    setPassword('');
    setReason('');
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const { data } = await http.post('/api/auth/masquerade', {
        targetId,
        password,
        reason,
      });
      setPassword('');
      viewNavigation.transition(data.redirect);
    } catch (error) {
      setPassword('');
      setError(getErrorMessage(error, 'Could not start the member view.'));
      setPending(false);
    }
  }
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        View as this member
      </Button>
      <Modal open={open} onClose={close} dismissible={!pending}>
        <form onSubmit={submit}>
          <ModalHeader>
            <ModalTitle>View as {username}?</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="tw:grid tw:gap-2">
              <p>
                This opens the member’s view, including private pages such as
                their inbox. You cannot make changes. Access is logged and ends
                after 15 minutes.
              </p>
              <label
                className="tw:m-0 tw:font-medium tw:text-text"
                htmlFor="member-view-password"
              >
                Your password
              </label>
              <Input
                id="member-view-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                disabled={pending}
                onChange={event => setPassword(event.target.value)}
              />
              <label
                className="tw:m-0 tw:font-medium tw:text-text"
                htmlFor="member-view-reason"
              >
                Investigation reason
              </label>
              <Textarea
                id="member-view-reason"
                required
                maxLength={500}
                value={reason}
                disabled={pending}
                onChange={event => setReason(event.target.value)}
              />
              {error && <p role="alert">{error}</p>}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button type="button" disabled={pending} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" intent="primary" disabled={pending}>
              {pending ? 'Opening…' : 'Open read-only view'}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </>
  );
}
