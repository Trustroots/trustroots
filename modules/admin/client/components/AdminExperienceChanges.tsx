import { Input } from '@trustroots/ui/Input';
import { isAxiosError } from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';

import * as api from '../api/admin-experience-changes.api';
import type {
  AdminExperienceChangeDecision,
  AdminExperienceChangeQueuedExperience,
  AdminExperienceChangeParticipant,
  AdminExperienceChangeRequest,
  AdminExperienceChangeSearchExperience,
} from '../../shared/admin-experience-change';
import AdminHeader from './AdminHeader.component';
import { Button } from '@trustroots/ui/Button';
import { Alert } from '@trustroots/ui/Alert';

function memberLabel(member: AdminExperienceChangeParticipant): string {
  if (typeof member === 'object' && member !== null) {
    return member.displayName || member.username || 'Unknown member';
  }
  return 'Unknown member';
}

function MemberName({
  member,
}: {
  member: AdminExperienceChangeParticipant;
}): React.JSX.Element {
  const label = memberLabel(member);
  if (typeof member !== 'object' || member === null || !member.username)
    return <strong>{label}</strong>;
  return (
    <strong>
      <a href={`/profile/${member.username}/experiences`}>{label}</a>
    </strong>
  );
}

interface ExperienceDetailsProps {
  experience:
    | AdminExperienceChangeQueuedExperience
    | AdminExperienceChangeSearchExperience
    | null;
}

function ExperienceDetails({
  experience,
}: ExperienceDetailsProps): React.JSX.Element {
  if (!experience) return <p>Experience no longer available.</p>;
  return (
    <div>
      <p>
        <MemberName member={experience.userFrom} /> wrote about{' '}
        <MemberName member={experience.userTo} />
        {experience.public ? ' (public)' : ' (not yet public)'}.
      </p>
      <p>Recommendation: {experience.recommend}</p>
      <p>
        Interactions:{' '}
        {(['met', 'host', 'guest'] as const)
          .filter(key => experience.interactions?.[key])
          .join(', ')}
      </p>
      <p>Feedback: {experience.feedbackPublic || '(none)'}</p>
    </div>
  );
}

export default function AdminExperienceChanges(): React.JSX.Element {
  const [username, setUsername] = useState('');
  const [link, setLink] = useState('');
  const [actionError, setActionError] = useState('');
  const queryClient = useQueryClient();
  const requestsKey = ['admin-experience-change-requests'];
  const requestsQuery = useQuery({
    queryKey: requestsKey,
    queryFn: api.listRequests,
    retry: false,
  });
  const requests = requestsQuery.data ?? [];
  const error =
    actionError ||
    (requestsQuery.isError ? 'Could not load change requests.' : '');
  const searchExperiences = useMutation({
    mutationFn: api.findExperiences,
    onMutate: () => setActionError(''),
    onError: () =>
      setActionError('Could not find Experiences for this member.'),
  });
  const experiences = searchExperiences.data ?? [];
  const issueLink = useMutation({
    mutationFn: async ({
      experience,
      member,
    }: {
      experience: AdminExperienceChangeSearchExperience;
      member: AdminExperienceChangeSearchExperience['userFrom'];
    }) => {
      if (!member) throw new Error('Member is unavailable.');
      const { path } = await api.issueLink(experience._id, member._id);
      return new URL(path, window.location.origin).href;
    },
    onMutate: () => setActionError(''),
    onSuccess: async url => {
      setLink(url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url).catch(() => {});
      }
    },
    onError: () => setActionError('Could not create the link.'),
  });
  const decideRequest = useMutation({
    mutationFn: ({
      request,
      decision,
    }: {
      request: AdminExperienceChangeRequest;
      decision: AdminExperienceChangeDecision;
    }) => api.decide(request._id, decision),
    onMutate: () => setActionError(''),
    onError: error =>
      setActionError(
        (isAxiosError<{ message?: string }>(error) &&
          error.response?.data.message) ||
          'Could not save the decision.',
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: requestsKey }),
  });
  const busy = issueLink.isPending || decideRequest.isPending;

  function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    searchExperiences.mutate(username);
  }

  return (
    <>
      <AdminHeader />
      <div className="tw:page-container">
        <h1>Experience changes</h1>
        {error && (
          <Alert intent="danger" role="alert">
            {error}
          </Alert>
        )}
        <section>
          <h2>Create a support link</h2>
          <form className="form-inline" onSubmit={search}>
            <label htmlFor="experience-member-username">Member username</label>{' '}
            <Input
              id="experience-member-username"
              value={username}
              onChange={event => setUsername(event.target.value)}
            />{' '}
            <Button type="submit">Find Experiences</Button>
          </form>
          {experiences.map(experience => (
            <div className="panel panel-default" key={experience._id}>
              <div className="panel-body">
                <ExperienceDetails experience={experience} />
                {experience.canIssue === false && (
                  <p>
                    Support members cannot change Experiences on their own
                    profile.
                  </p>
                )}
                <Button
                  type="button"
                  disabled={busy || experience.canIssue === false}
                  onClick={() =>
                    issueLink.mutate({
                      experience,
                      member: experience.userFrom,
                    })
                  }
                >
                  Copy link for author
                </Button>{' '}
                <Button
                  type="button"
                  disabled={busy || experience.canIssue === false}
                  onClick={() =>
                    issueLink.mutate({ experience, member: experience.userTo })
                  }
                >
                  Copy link for profile owner
                </Button>
              </div>
            </div>
          ))}
          {link && (
            <div className="form-group">
              <label htmlFor="experience-change-link">
                Support link (expires in seven days)
              </label>
              <Input
                id="experience-change-link"
                readOnly
                value={link}
                onFocus={event => event.target.select()}
              />
            </div>
          )}
        </section>
        <section>
          <h2>Pending requests</h2>
          {requests.filter(request => request.status !== 'approved').length ===
            0 && <p>No requests awaiting review.</p>}
          {requests
            .filter(request => request.status !== 'approved')
            .map(request => (
              <div className="panel panel-default" key={request._id}>
                <div className="panel-body">
                  <p>
                    <strong>{memberLabel(request.requester)}</strong> requests{' '}
                    {request.kind === 'edit' ? 'an edit' : 'removal'}.
                  </p>
                  <h3>
                    {request.original ? 'Original values' : 'Current values'}
                  </h3>
                  <ExperienceDetails
                    experience={
                      request.experience && {
                        ...request.experience,
                        ...request.original,
                      }
                    }
                  />
                  {request.status === 'processing' && (
                    <p role="status">
                      Approval is in progress. Finish approval to confirm the
                      result. This request can no longer be rejected.
                    </p>
                  )}
                  {request.kind === 'edit' && (
                    <div>
                      <h3>Proposed values</h3>
                      <p>Recommendation: {request.proposed.recommend}</p>
                      <p>
                        Interactions:{' '}
                        {(['met', 'host', 'guest'] as const)
                          .filter(key => request.proposed.interactions[key])
                          .join(', ')}
                      </p>
                      <p>
                        Feedback: {request.proposed.feedbackPublic || '(none)'}
                      </p>
                    </div>
                  )}
                  {request.canReview === false ? (
                    <p>
                      Support members cannot change Experiences on their own
                      profile.
                    </p>
                  ) : (
                    request.canApprove === false && (
                      <p>
                        Approval requires another support team member or an
                        administrator.
                      </p>
                    )
                  )}
                  <Button
                    intent="primary"
                    type="button"
                    disabled={busy || request.canApprove === false}
                    onClick={() =>
                      decideRequest.mutate({ request, decision: 'approve' })
                    }
                  >
                    {request.status === 'processing'
                      ? 'Finish approval'
                      : 'Approve'}
                  </Button>{' '}
                  <Button
                    type="button"
                    disabled={
                      busy ||
                      request.canReview === false ||
                      request.status === 'processing'
                    }
                    onClick={() =>
                      decideRequest.mutate({ request, decision: 'reject' })
                    }
                  >
                    Reject
                  </Button>
                </div>
              </div>
            ))}
        </section>
        {requests.some(request => request.status === 'approved') && (
          <section>
            <h2>Recently approved</h2>
            <p>Approved edits stay here for seven days.</p>
            {requests
              .filter(request => request.status === 'approved')
              .map(request => (
                <div className="panel panel-default" key={request._id}>
                  <div className="panel-body">
                    <p>
                      <strong>Approved</strong>.{' '}
                      <strong>{memberLabel(request.requester)}</strong> edited
                      this Experience.
                    </p>
                    <ExperienceDetails experience={request.experience} />
                  </div>
                </div>
              ))}
          </section>
        )}
      </div>
    </>
  );
}
