import { useMutation, useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { getRecoveryAccounts, sendRecovery } from '../api/sparkpost.api';
import type { RecoveryResult } from '../../shared/sparkpost';
import { Button } from '@trustroots/ui/Button';
export default function SignupRecovery({
  from,
  to,
}: {
  from: string;
  to: string;
}) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  const [results, setResults] = useState<RecoveryResult[]>([]);
  const { data, isError: error } = useQuery({
    queryKey: ['admin-signup-recovery', from, to, page],
    queryFn: () => getRecoveryAccounts(from, to, page),
    retry: false,
  });
  const recover = useMutation({
    mutationFn: async (keys: string[]) => {
      const outcomes: RecoveryResult[] = [];
      const days = new Map<string, string[]>();
      for (const row of data!.candidates.filter(row =>
        keys.includes(row.key),
      )) {
        const date = row.created!.slice(0, 10);
        days.set(date, [...(days.get(date) || []), row.key]);
      }
      for (const [date, dayKeys] of days) {
        try {
          outcomes.push(...(await sendRecovery(date, dayKeys)).results);
        } catch {
          outcomes.push(
            ...dayKeys.map(key => ({
              key,
              status: 'Outcome unavailable; inspect before retrying',
            })),
          );
        }
      }
      return outcomes;
    },
    onSuccess: outcomes => {
      setResults(outcomes);
      setSelected([]);
      setReview(false);
    },
  });
  const sending = recover.isPending;

  function changePage(nextPage: number) {
    setPage(nextPage);
    setSelected([]);
    setReview(false);
    setResults([]);
  }

  if (error) return <p role="alert">Could not load unconfirmed accounts.</p>;
  if (!data) return <p role="status">Loading unconfirmed accounts…</p>;
  const eligible = data.candidates.filter(
    row => !row.status && !results.some(result => result.key === row.key),
  );
  return (
    <section aria-label="Unconfirmed accounts">
      <h4>Accounts still awaiting confirmation</h4>
      <p>
        Page {page}. Confirmations use fresh links. Accounts confirmed or
        restricted before submission are skipped. A previous recovery is shown
        below.
      </p>
      <label>
        <input
          type="checkbox"
          checked={
            !!eligible.length &&
            eligible.every(row => selected.includes(row.key))
          }
          disabled={sending || review || !eligible.length}
          onChange={event =>
            setSelected(
              event.target.checked ? eligible.map(row => row.key) : [],
            )
          }
        />{' '}
        Select all eligible accounts on this page
      </label>
      <div className="table-responsive">
        <table className="table">
          <thead>
            <tr>
              <th>Select</th>
              <th>Account</th>
              <th>Email</th>
              <th>Signed up (UTC)</th>
              <th>Recovery</th>
            </tr>
          </thead>
          <tbody>
            {data.candidates.map(row => (
              <tr key={row.key}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select confirmation for ${row.username}`}
                    checked={selected.includes(row.key)}
                    disabled={
                      sending ||
                      review ||
                      !!row.status ||
                      results.some(result => result.key === row.key)
                    }
                    onChange={event =>
                      setSelected(old =>
                        event.target.checked
                          ? [...old, row.key]
                          : old.filter(key => key !== row.key),
                      )
                    }
                  />
                </td>
                <td>
                  <a href={`/admin/user/${encodeURIComponent(row.username)}`}>
                    @{row.username}
                  </a>
                </td>
                <td>{row.recipient}</td>
                <td>{row.created?.slice(0, 16).replace('T', ' ')}</td>
                <td>{row.status || 'Not recovered yet'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.candidates.length && (
        <p>No eligible unconfirmed accounts in this range.</p>
      )}
      <button
        disabled={page === 1 || sending}
        onClick={() => changePage(page - 1)}
      >
        Previous accounts
      </button>{' '}
      <button
        disabled={!data.more || sending}
        onClick={() => changePage(page + 1)}
      >
        Next accounts
      </button>{' '}
      <Button
        intent="primary"
        disabled={!selected.length || sending}
        onClick={() => setReview(true)}
      >
        Review {selected.length} confirmations
      </Button>
      {review && (
        <section aria-label="Review confirmations">
          <h4>Send fresh confirmation links to:</h4>
          <ul>
            {data.candidates
              .filter(row => selected.includes(row.key))
              .map(row => (
                <li key={row.key}>
                  {row.recipient} (@{row.username})
                </li>
              ))}
          </ul>
          <Button
            intent="primary"
            disabled={sending}
            onClick={() => recover.mutate(selected)}
          >
            Queue confirmation emails
          </Button>{' '}
          <button disabled={sending} onClick={() => setReview(false)}>
            Cancel
          </button>
        </section>
      )}
      {!!results.length && (
        <ul role="status">
          {results.map(row => (
            <li key={row.key}>
              {
                data.candidates.find(candidate => candidate.key === row.key)
                  ?.recipient
              }
              : {row.status}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
