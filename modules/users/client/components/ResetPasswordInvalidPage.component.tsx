import React from 'react';

import PasswordRecoveryLayout from './PasswordRecoveryLayout.component';

export default function ResetPasswordInvalidPage() {
  return (
    <PasswordRecoveryLayout>
      <div className="tw:grid-row">
        <div className="text-center tw:grid-col-12">
          <br />
          <br />
          <i className="icon-4x icon-invalid" />
          <br />
          <h3>Password reset is invalid</h3>
          <p>Either this reset link has been already used or it has expired.</p>
          <p>
            <a href="/password/forgot">Ask for a new password reset</a>
          </p>
        </div>
      </div>
    </PasswordRecoveryLayout>
  );
}
