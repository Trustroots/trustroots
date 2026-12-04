import { useMutation } from '@tanstack/react-query';
import React from 'react';
import { Button } from '@trustroots/ui/Button';
import { setMemberFlag } from '../api/support.api';

export default function MemberFlag({
  member,
  onChanged,
}: {
  member: { _id: string; roles: string[] };
  onChanged: (roles: string[]) => void;
}) {
  const flagged = member.roles.includes('flagged');
  const toggle = useMutation({
    mutationFn: () => setMemberFlag(member._id, !flagged),
    onSuccess: () =>
      onChanged(
        flagged
          ? member.roles.filter(role => role !== 'flagged')
          : [...member.roles, 'flagged'],
      ),
  });
  return (
    <section aria-label="Moderation follow-up">
      <p>
        Internal follow-up only. This does not change account access or profile
        visibility.
      </p>
      <Button
        type="button"
        disabled={toggle.isPending}
        onClick={() => toggle.mutate()}
      >
        {flagged ? 'Remove flag' : 'Flag for follow-up'}
      </Button>
      {toggle.isError && (
        <p role="alert">Could not update the flag. Please try again.</p>
      )}
    </section>
  );
}
