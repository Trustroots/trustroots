import { Textarea } from '@trustroots/ui/Textarea';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useRef, useState } from 'react';
import {
  Modal,
  ModalBody,
  ModalHeader,
  ModalTitle,
} from '@trustroots/ui/Modal';
import {
  getLocationCorrections,
  sendLocationCorrection,
  type LocationCorrectionCandidate,
  type LocationCorrectionOffer,
} from '../api/location-corrections.api';
import AdminHeader from './AdminHeader.component';
import { getErrorResponse } from '@trustroots/core/http-client';
import { Button } from '@trustroots/ui/Button';
import { Alert } from '@trustroots/ui/Alert';

function offerEditUrl(offer: LocationCorrectionOffer): string {
  return offer.type === 'host' ? '/offer/host' : `/offer/meet/${offer._id}`;
}

function initialMessage(candidate: LocationCorrectionCandidate): string {
  const links = Array.from(
    new Set(
      candidate.offers.map(
        offer => `${window.location.origin}${offerEditUrl(offer)}`,
      ),
    ),
  ).join('\n');
  return `Hello ${
    candidate.displayName || candidate.username
  },\n\nOne or more of your Trustroots offers currently appears near the map's default starting point. Could you check that each location is correct? If a location needs changing, you can edit your offers here:\n${links}\n\nThank you!`;
}

export default function AdminLocationCorrections() {
  const queryClient = useQueryClient();
  const queryKey = ['admin-location-corrections'];
  const {
    data: candidates = [],
    isPending: isLoading,
    isError,
  } = useQuery({ queryKey, queryFn: getLocationCorrections, retry: false });
  const [selected, setSelected] = useState<LocationCorrectionCandidate | null>(
    null,
  );
  const [content, setContent] = useState('');
  const [sendError, setSendError] = useState('');
  const [notice, setNotice] = useState('');
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const error =
    sendError || (isError ? 'Could not load location corrections.' : '');
  const sendCorrection = useMutation({
    mutationFn: (candidate: LocationCorrectionCandidate) =>
      sendLocationCorrection(candidate.userId, candidate.key, content),
    onMutate: () => setSendError(''),
    onSuccess: (result, candidate) => {
      queryClient.setQueryData<LocationCorrectionCandidate[]>(
        queryKey,
        current => current?.filter(item => item.userId !== candidate.userId),
      );
      setNotice(
        result.sent
          ? `Message sent to ${candidate.displayName || candidate.username}.`
          : `${
              candidate.displayName || candidate.username
            } has already been contacted.`,
      );
      setSelected(null);
      setContent('');
    },
    onError: async (requestError: unknown) => {
      const response = getErrorResponse(requestError);
      if (response?.status === 409) {
        try {
          await queryClient.fetchQuery({
            queryKey,
            queryFn: getLocationCorrections,
          });
          setSelected(null);
          setContent('');
        } catch {
          setSendError('Could not refresh location corrections.');
          return;
        }
      }
      setSendError(response?.data?.message || 'Could not send the message.');
    },
  });
  const isSending = sendCorrection.isPending;

  function review(candidate: LocationCorrectionCandidate) {
    setSelected(candidate);
    setContent(initialMessage(candidate));
    setSendError('');
    setNotice('');
  }

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !content.trim() || isSending) return;
    sendCorrection.mutate(selected);
  }

  return (
    <>
      <AdminHeader />
      <main className="tw:page-container">
        <h1>Location corrections</h1>
        <p>
          These offers are at or near the map’s default starting point. Nearby
          members may genuinely live there; review each offer before writing.
        </p>
        {isLoading && <p>Loading candidates…</p>}
        {!isLoading && (!error || candidates.length > 0) && (
          <p>
            {candidates.length} {candidates.length === 1 ? 'user' : 'users'}{' '}
            awaiting review
          </p>
        )}
        {error && !selected && (
          <Alert intent="danger" role="alert">
            {error}
          </Alert>
        )}
        {notice && (
          <Alert intent="success" role="status">
            {notice}
          </Alert>
        )}
        {!isLoading && !error && candidates.length === 0 && (
          <p>No uncontacted candidates found.</p>
        )}
        {!isLoading &&
          ['exact', 'nearby'].map(match => {
            const members = candidates.filter(
              candidate => candidate.match === match,
            );
            return members.length ? (
              <section key={match}>
                <h2>
                  {match === 'exact'
                    ? 'Exact default location'
                    : 'Nearby for review'}
                </h2>
                <ul className="list-unstyled">
                  {members.map(candidate => (
                    <li key={candidate.userId} className="panel panel-default">
                      <div className="panel-body">
                        <a href={`/profile/${candidate.username}`}>
                          {candidate.displayName || candidate.username}
                        </a>{' '}
                        ({candidate.username}) · {candidate.offers.length} offer
                        {candidate.offers.length === 1 ? '' : 's'}
                        <Button
                          className="pull-right"
                          type="button"
                          onClick={() => review(candidate)}
                        >
                          Review {candidate.username}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null;
          })}
        {selected && (
          <Modal
            open
            onClose={() => setSelected(null)}
            dismissible={!isSending}
            initialFocus={messageRef}
            size="lg"
            scrollable
          >
            <ModalHeader closeLabel={isSending ? undefined : 'Close'}>
              <ModalTitle id="location-correction-review-title">
                Review {selected.displayName || selected.username}
              </ModalTitle>
            </ModalHeader>
            <ModalBody>
              {error && (
                <Alert intent="danger" role="alert">
                  {error}
                </Alert>
              )}
              <p>
                {selected.match === 'exact'
                  ? 'Exact default location'
                  : 'Nearby location: verify before contacting'}
              </p>
              <ul>
                {selected.offers.map(offer => (
                  <li key={offer._id}>
                    {offer.type === 'host' ? 'Hosting' : 'Meeting'} offer at{' '}
                    {offer.location.join(', ')} ·{' '}
                    <a href={`/search?offer=${offer._id}`}>View offer</a>
                  </li>
                ))}
              </ul>
              <form onSubmit={send}>
                <label htmlFor="location-correction-message">
                  Message from your account
                </label>
                {/* Focus starts in the message field: the dialog opens
                    after an explicit Review action. */}
                <Textarea
                  ref={messageRef}
                  fieldSize="md"
                  id="location-correction-message"
                  maxLength={5000}
                  onChange={event => setContent(event.target.value)}
                  rows={8}
                  value={content}
                />
                <Button
                  intent="primary"
                  disabled={isSending || !content.trim()}
                  type="submit"
                >
                  {isSending ? 'Sending…' : 'Send message'}
                </Button>{' '}
                <Button
                  type="button"
                  disabled={isSending}
                  onClick={() => setSelected(null)}
                >
                  Cancel
                </Button>
              </form>
            </ModalBody>
          </Modal>
        )}
      </main>
    </>
  );
}
