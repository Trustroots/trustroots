import AccountLogo from './AccountLogo';
import React from 'react';

import Board from '@/modules/core/client/components/Board';

export default function ResetPasswordSuccessPage() {
  return (
    <Board
      names="bokeh"
      className="tw:page-container container-spacer container-fullscreen"
    >
      <div className="tw:grid-row">
        <div className="tw:grid-col-12 text-center">
          <AccountLogo />
        </div>
      </div>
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
    </Board>
  );
}
