import React from 'react';

import PasswordRecoveryLayout from './PasswordRecoveryLayout.component';

export default function ResetPasswordSuccessPage() {
  return (
    <PasswordRecoveryLayout>
      <div className="tw:grid-row">
        <div className="text-center tw:grid-col-12">
          <br />
          <br />
          <i className="icon-4x icon-ok" />
          <br />
          <h3>Password successfully reset</h3>
          <p>
            Sign in with your new password and authenticator code to continue.
          </p>
          <p>
            <a href="/signin">Sign in</a>
          </p>
        </div>
      </div>
    </PasswordRecoveryLayout>
  );
}
