import React, { type ReactNode } from 'react';

import Board from '@/modules/core/client/components/Board';
import AccountLogo from './AccountLogo';

export default function PasswordRecoveryLayout({
  children,
}: {
  children: ReactNode;
}) {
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
      {children}
    </Board>
  );
}
