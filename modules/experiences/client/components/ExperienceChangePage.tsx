import { Textarea } from '@trustroots/ui/Textarea';
import { Select } from '@trustroots/ui/Select';
import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { Button } from '@trustroots/ui/Button';

import * as api from '../api/experience-changes.api';
import LoadingIndicator from '@/modules/core/client/components/LoadingIndicator';
import { getErrorResponse } from '@trustroots/core/http-client';
import type {
  ExperienceInteractions,
  ExperienceRecommendation,
} from '../../shared/experience';
import { Alert } from '@trustroots/ui/Alert';

const emptyInteractions = (): ExperienceInteractions => ({
  met: false,
  guest: false,
  host: false,
});

function errorMessage(error: unknown): string {
  const responseData: unknown = getErrorResponse(error)?.data;
  if (
    typeof responseData === 'object' &&
    responseData !== null &&
    'message' in responseData &&
    typeof responseData.message === 'string'
  ) {
    return responseData.message || 'Could not submit your request.';
  }
  return 'Could not submit your request.';
}

interface ExperienceChangeProposal {
  feedbackPublic: string;
  recommend: ExperienceRecommendation;
  interactions: ExperienceInteractions;
}

interface ExperienceChangePageProps {
  id: string;
}

export default function ExperienceChangePage({
  id,
}: ExperienceChangePageProps): React.JSX.Element {
  const secret = useSearch({ strict: false }).secret || '';
  const accessQuery = useQuery({
    queryKey: ['experience-change-access', id, secret],
    queryFn: () => api.readAccess(id, secret),
    retry: false,
  });
  const mineQuery = useQuery({
    queryKey: ['experience-change-mine', id],
    queryFn: () => api.readMine(id),
    retry: false,
  });
  const experience = accessQuery.data;
  const [edits, setEdits] = useState<Partial<ExperienceChangeProposal>>({});
  const { feedbackPublic, recommend, interactions }: ExperienceChangeProposal =
    {
      feedbackPublic: experience?.feedbackPublic || '',
      recommend: experience?.recommend || 'unknown',
      interactions: experience?.interactions || emptyInteractions(),
      ...edits,
    };
  const submit = useMutation({
    mutationFn: (kind: 'edit' | 'remove') =>
      api.submit(
        id,
        secret,
        kind === 'edit'
          ? { kind, proposed: { feedbackPublic, recommend, interactions } }
          : { kind },
      ),
  });
  const request = submit.data ?? mineQuery.data;
  const loading = accessQuery.isPending || mineQuery.isPending;
  const accessError = accessQuery.isError
    ? 'This link is invalid or has expired. Ask support for a new link.'
    : '';
  const submitError = submit.isError ? errorMessage(submit.error) : '';
  const submitting = submit.isPending;

  if (loading) {
    return (
      <div className="tw:page-container container-spacer">
        <LoadingIndicator />
      </div>
    );
  }

  return (
    <div className="tw:page-container container-spacer">
      <h1>Change an Experience</h1>
      {request && (
        <p role="status">
          Your {request.kind === 'edit' ? 'edit' : 'removal'} request is{' '}
          {request.status === 'pending'
            ? 'awaiting admin review'
            : request.status === 'processing'
              ? 'being approved'
              : request.status}
          .
        </p>
      )}
      {accessError && (
        <Alert intent="warning" role="note">
          {accessError}
        </Alert>
      )}
      {experience &&
        !['pending', 'processing'].includes(request?.status || '') && (
          <>
            {experience.canEdit && (
              <form
                onSubmit={event => {
                  event.preventDefault();
                  submit.mutate('edit');
                }}
              >
                <h2>Propose an edit</h2>
                <p>
                  Your current Experience will stay unchanged until an admin
                  accepts your request.
                </p>
                <div className="form-group">
                  <label htmlFor="experience-change-feedback">
                    Written feedback
                  </label>
                  <Textarea
                    fieldSize="md"
                    id="experience-change-feedback"
                    maxLength={2000}
                    value={feedbackPublic}
                    onChange={event =>
                      setEdits({ ...edits, feedbackPublic: event.target.value })
                    }
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="experience-change-recommend">
                    Recommendation
                  </label>
                  <Select
                    id="experience-change-recommend"
                    value={recommend}
                    onChange={event =>
                      setEdits({
                        ...edits,
                        recommend: event.target
                          .value as ExperienceRecommendation,
                      })
                    }
                  >
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                    <option value="unknown">Unsure</option>
                  </Select>
                </div>
                <fieldset>
                  <legend>How do you know them?</legend>
                  {(
                    [
                      ['met', 'Met in person'],
                      ['host', 'I hosted them'],
                      ['guest', 'They hosted me'],
                    ] as const
                  ).map(([key, label]) => (
                    <div className="checkbox" key={key}>
                      <label>
                        <input
                          type="checkbox"
                          checked={interactions[key]}
                          onChange={() =>
                            setEdits({
                              ...edits,
                              interactions: {
                                ...interactions,
                                [key]: !interactions[key],
                              },
                            })
                          }
                        />{' '}
                        {label}
                      </label>
                    </div>
                  ))}
                </fieldset>
                <Button
                  intent="primary"
                  type="submit"
                  disabled={
                    submitting || !Object.values(interactions).some(Boolean)
                  }
                >
                  Request edit
                </Button>
              </form>
            )}
            <hr />
            <h2>Request removal</h2>
            <p>
              The Experience will remain visible under its current rules until
              an admin accepts your request.
            </p>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => submit.mutate('remove')}
            >
              Request removal
            </Button>
          </>
        )}
      {submitError && (
        <Alert intent="danger" role="alert">
          {submitError}
        </Alert>
      )}
    </div>
  );
}
