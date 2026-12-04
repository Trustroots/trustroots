import { Select } from '@trustroots/ui/Select';
import { Input } from '@trustroots/ui/Input';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { api, getErrorMessage } from '@trustroots/core/http-client';
import { Button } from '@trustroots/ui/Button';
import AdminHeader from './AdminHeader.component';

type RuleKind = 'keyword' | 'email' | 'domain';
interface Rule {
  kind: RuleKind;
  value: string;
}
interface RulesResponse {
  revision: number;
  rules: Rule[];
}

const endpoint = '/api/admin/signup-review-rules';

export default function AdminSignupReviewRules() {
  const queryClient = useQueryClient();
  const queryKey = ['admin-signup-review-rules'];
  const {
    data,
    isPending: loading,
    error: loadError,
  } = useQuery({
    queryKey,
    queryFn: () => api.get<RulesResponse>(endpoint),
    retry: false,
    staleTime: Infinity,
    refetchOnMount: 'always',
  });
  const [draft, setDraft] = useState<Rule[] | null>(null);
  const [newKind, setNewKind] = useState<RuleKind>('keyword');
  const [newValue, setNewValue] = useState('');
  const [actionError, setActionError] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const rules = draft ?? data?.rules ?? [];
  const revision = data?.revision ?? null;
  const error =
    actionError ||
    (loadError
      ? getErrorMessage(loadError, 'Could not load the signup watchlist.')
      : '');
  const save = useMutation({
    mutationFn: (currentRevision: number) =>
      api.put<RulesResponse>(endpoint, {
        revision: currentRevision,
        rules: rules.map(rule => ({ ...rule, value: rule.value.trim() })),
        ...(rules.length === 0 && confirmEmpty ? { confirmEmpty: true } : {}),
      }),
    onMutate: () => {
      setActionError('');
      setSaved(false);
    },
    onSuccess: result => {
      queryClient.setQueryData(queryKey, result);
      setDraft(null);
      setConfirmEmpty(false);
      setSaved(true);
    },
    onError: cause =>
      setActionError(
        getErrorMessage(
          cause,
          'Could not save the signup watchlist. It may have changed; reload and review the latest rules.',
        ),
      ),
  });
  const saving = save.isPending;

  function editRules(nextRules: Rule[]) {
    setDraft(nextRules);
    setSaved(false);
    setConfirmEmpty(false);
  }

  function updateRule(index: number, update: Partial<Rule>) {
    editRules(
      rules.map((rule, row) => (row === index ? { ...rule, ...update } : rule)),
    );
  }

  function addRule() {
    const value = newValue.trim();
    if (!value) {
      setActionError('Enter a value for the rule.');
      return;
    }
    editRules([...rules, { kind: newKind, value }]);
    setNewValue('');
    setActionError('');
  }

  function removeRule(index: number) {
    editRules(rules.filter((_, row) => row !== index));
  }

  return (
    <>
      <AdminHeader />
      <main className="tw:page-container admin-page">
        <h1>Signup watchlist</h1>
        <p>
          Matching signups are allowed and flagged to alert staff for review.
          Watchlist rules do not block signups.
        </p>
        {loading && <p role="status">Loading signup watchlist…</p>}
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Signup watchlist saved.</p>}
        {!loading && revision !== null && (
          <>
            <table className="table table-striped" aria-label="Watchlist rules">
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">Value</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule, index) => (
                  <tr key={index}>
                    <td>
                      <label className="sr-only" htmlFor={`rule-kind-${index}`}>
                        Rule {index + 1} type
                      </label>
                      <Select
                        id={`rule-kind-${index}`}
                        aria-label={`Rule ${index + 1} type`}
                        value={rule.kind}
                        disabled={saving}
                        onChange={event =>
                          updateRule(index, {
                            kind: event.target.value as RuleKind,
                          })
                        }
                      >
                        <option value="keyword">Keyword</option>
                        <option value="email">Email address</option>
                        <option value="domain">Email domain</option>
                      </Select>
                    </td>
                    <td>
                      <label
                        className="sr-only"
                        htmlFor={`rule-value-${index}`}
                      >
                        Rule {index + 1} value
                      </label>
                      <Input
                        id={`rule-value-${index}`}
                        aria-label={`Rule ${index + 1} value`}
                        maxLength={254}
                        value={rule.value}
                        disabled={saving}
                        onChange={event =>
                          updateRule(index, { value: event.target.value })
                        }
                      />
                    </td>
                    <td>
                      <Button
                        type="button"
                        disabled={saving}
                        onClick={() => removeRule(index)}
                      >
                        Remove rule {index + 1}
                      </Button>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <label className="sr-only" htmlFor="new-rule-kind">
                      New rule type
                    </label>
                    <Select
                      id="new-rule-kind"
                      value={newKind}
                      disabled={saving}
                      onChange={event =>
                        setNewKind(event.target.value as RuleKind)
                      }
                    >
                      <option value="keyword">Keyword</option>
                      <option value="email">Email address</option>
                      <option value="domain">Email domain</option>
                    </Select>
                  </td>
                  <td>
                    <label className="sr-only" htmlFor="new-rule-value">
                      New rule value
                    </label>
                    <Input
                      id="new-rule-value"
                      maxLength={254}
                      value={newValue}
                      disabled={saving}
                      onChange={event => setNewValue(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          addRule();
                        }
                      }}
                    />
                  </td>
                  <td>
                    <Button type="button" disabled={saving} onClick={addRule}>
                      Add rule
                    </Button>
                  </td>
                </tr>
              </tbody>
            </table>
            {rules.length === 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={confirmEmpty}
                  disabled={saving}
                  onChange={event => setConfirmEmpty(event.target.checked)}
                />{' '}
                I understand that saving an empty watchlist disables all signup
                review rules
              </label>
            )}
            <Button
              type="button"
              disabled={saving || (rules.length === 0 && !confirmEmpty)}
              onClick={() => save.mutate(revision)}
            >
              {saving ? 'Saving…' : 'Save rules'}
            </Button>
          </>
        )}
      </main>
    </>
  );
}
