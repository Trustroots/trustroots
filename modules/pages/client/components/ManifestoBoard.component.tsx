import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import type { PageTranslator, PageUser } from '../types';
import React from 'react';

import Board from './PageBoard';
import ManifestoText from './ManifestoText.component';

export default function ManifestoBoard({ user }: { user?: PageUser | null }) {
  const { t: rawT } = useTranslation('pages');
  const t = rawT as unknown as PageTranslator;

  return (
    <Board
      className="board-primary board-inset"
      names="jungleroad"
      id="manifesto"
    >
      <div className="tw:page-container">
        <div className="tw:grid-row">
          <div className="tw:md:grid-offset-3 tw:md:grid-col-6 text-center lead font-brand-light">
            <ManifestoText />
            {!user && (
              <p>
                <br />
                <br />
                <Button
                  variant="outline"
                  intent="inverse"
                  size="xl"
                  render={<a href="/signup" />}
                >
                  {t('Join Trustroots')}
                </Button>
              </p>
            )}
          </div>
        </div>
      </div>
    </Board>
  );
}
