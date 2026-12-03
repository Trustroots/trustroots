import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect } from 'react';
import { Button } from '@trustroots/ui/Button';
import {
  getGravatarPhotoCheck,
  startGravatarPhotoCheck,
} from '../api/gravatar.api';
import { formatAdminDateTime } from '../utils/admin-date';

export default function AdminGravatarPhotoCheck({
  onCleanupFinished,
}: {
  onCleanupFinished: () => void;
}) {
  const queryClient = useQueryClient();
  const queryKey = ['admin-gravatar-photo-check'];
  const {
    data: check,
    isPending: loading,
    isError: loadError,
  } = useQuery({
    queryKey,
    queryFn: getGravatarPhotoCheck,
    refetchInterval: ({ state }) =>
      state.status === 'error'
        ? 5000
        : state.data?.state === 'running'
          ? 2000
          : false,
    retry: false,
  });
  const start = useMutation({
    mutationFn: (cleanup: boolean) =>
      cleanup ? startGravatarPhotoCheck(true) : startGravatarPhotoCheck(),
    onSuccess: result => queryClient.setQueryData(queryKey, result),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  useEffect(() => {
    if (check?.state !== 'running' && check?.retired) {
      onCleanupFinished();
    }
  }, [check, onCleanupFinished]);

  const busy = loading || start.isPending || check?.state === 'running';

  return (
    <section aria-labelledby="gravatar-photo-check">
      <h3 id="gravatar-photo-check">Gravatar photo availability</h3>
      <p>
        The check queries Gravatar for all accounts with Gravatar selected and
        may take a while. Cleanup switches accounts to no photo when Gravatar
        confirms the image is missing.
      </p>
      <Button type="button" onClick={() => start.mutate(false)} disabled={busy}>
        Check Gravatar photos
      </Button>{' '}
      <Button type="button" onClick={() => start.mutate(true)} disabled={busy}>
        Switch missing Gravatars to no photo
      </Button>
      {loadError && (
        <p role="alert">Could not load photo check results. Retrying…</p>
      )}
      {start.isError && <p role="alert">Could not start the photo check.</p>}
      {check && (
        <>
          <p role="status">
            {check.state === 'running'
              ? `Checking photos… ${check.counts.available + check.counts.unavailable + check.counts.inconclusive} accounts checked.`
              : check.state === 'failed'
                ? 'Check stopped early. Counts are partial.'
                : 'Photo check complete.'}
          </p>
          <table className="table" aria-label="Gravatar photo check counts">
            <thead>
              <tr>
                <th scope="col">Image available</th>
                <th scope="col">No image available</th>
                <th scope="col">Inconclusive</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{check.counts.available}</td>
                <td>{check.counts.unavailable}</td>
                <td>{check.counts.inconclusive}</td>
              </tr>
            </tbody>
          </table>
          {check.retired !== undefined && (
            <p>{check.retired} accounts switched to no photo.</p>
          )}
          {check.finishedAt && (
            <p>
              Finished at{' '}
              <time dateTime={check.finishedAt}>
                {formatAdminDateTime(check.finishedAt)}
              </time>{' '}
              UTC.
            </p>
          )}
        </>
      )}
    </section>
  );
}
