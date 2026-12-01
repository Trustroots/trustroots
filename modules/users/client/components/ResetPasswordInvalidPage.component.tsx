import AccountLogo from './AccountLogo';
import React from 'react';

import Board from '@/modules/core/client/components/Board';

export default function ResetPasswordInvalidPage() {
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
          <i className="icon-4x icon-invalid" />
          <br />
          <h3>Password reset is invalid</h3>
          <p>Either this reset link has been already used or it has expired.</p>
          <p>
            <a href="/password/forgot">Ask for a new password reset</a>
          </p>
        </div>
      </div>
    </Board>
  );
}
