import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@trustroots/ui/Button';
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@trustroots/ui/Modal';
import { Textarea } from '@trustroots/ui/Textarea';

import {
  messageTemplateMaxLength,
  type MessageTemplates,
} from '../../shared/messages';
import {
  fetchMessageTemplates,
  saveMessageTemplates,
} from '../api/messages.api';

type TemplateEditorProps = {
  onInsert: (text: string) => void;
};

export default function ThreadReplyTemplates({
  disabled,
  onInsert,
}: TemplateEditorProps & { disabled: boolean }) {
  const { t } = useTranslation('messages');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" disabled={disabled} onClick={() => setOpen(true)}>
        {t('Templates')}
      </Button>
      {open && (
        <TemplateEditor
          onClose={() => setOpen(false)}
          onInsert={text => {
            setOpen(false);
            onInsert(text);
          }}
        />
      )}
    </>
  );
}

function TemplateEditor({
  onClose,
  onInsert,
}: TemplateEditorProps & { onClose: () => void }) {
  const { t } = useTranslation('messages');
  const [templates, setTemplates] = useState<MessageTemplates>();
  const [saved, setSaved] = useState<MessageTemplates>();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveState, setSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'failed'
  >('idle');
  const saving = saveState === 'saving';

  useEffect(() => {
    let active = true;
    fetchMessageTemplates().then(
      result => {
        if (!active) return;
        setTemplates(result);
        setSaved(result);
      },
      () => {
        if (active) setLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  async function save(templates: MessageTemplates) {
    setSaveState('saving');
    try {
      await saveMessageTemplates(templates);
      setSaved(templates);
      setSaveState('saved');
    } catch {
      setSaveState('failed');
    }
  }

  return (
    <Modal open onClose={onClose} dismissible={!saving} scrollable>
      <ModalHeader closeLabel={saving ? undefined : t('Close')}>
        <ModalTitle>{t('Message templates')}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {templates ? (
          <div className="tw:space-y-4">
            <p>
              {t(
                'Your saved templates are private. Insert one into your draft when you want to share it.',
              )}
            </p>
            {(
              [
                ['hosting', t('Hosting welcome'), t('Insert hosting welcome')],
                [
                  'travelling',
                  t('Traveller contact details'),
                  t('Insert traveller contact details'),
                ],
              ] as const
            ).map(([key, label, insertLabel]) => (
              <div key={key} className="tw:space-y-2">
                <label htmlFor={`message-template-${key}`}>{label}</label>
                <Textarea
                  id={`message-template-${key}`}
                  fieldSize="md"
                  rows={4}
                  maxLength={messageTemplateMaxLength}
                  value={templates[key]}
                  disabled={saving}
                  onChange={event => {
                    setTemplates({ ...templates, [key]: event.target.value });
                    setSaveState('idle');
                  }}
                />
                <Button
                  type="button"
                  disabled={
                    saving ||
                    !templates[key].trim() ||
                    templates[key] !== saved?.[key]
                  }
                  onClick={() => onInsert(templates[key])}
                >
                  {insertLabel}
                </Button>
              </div>
            ))}
            {saveState === 'saved' && (
              <p role="status">{t('Templates saved.')}</p>
            )}
            {saveState === 'failed' && (
              <p role="alert">
                {t('Could not save your templates. Please try again.')}
              </p>
            )}
          </div>
        ) : loadFailed ? (
          <div role="alert">
            <p>{t('Could not load your templates. Please try again.')}</p>
            <Button
              type="button"
              onClick={() => {
                setLoadFailed(false);
                setLoadAttempt(attempt => attempt + 1);
              }}
            >
              {t('Retry')}
            </Button>
          </div>
        ) : (
          <p role="status">{t('Loading templates…')}</p>
        )}
      </ModalBody>
      {templates && (
        <ModalFooter>
          <Button
            type="button"
            intent="primary"
            disabled={
              saving ||
              (templates.hosting === saved?.hosting &&
                templates.travelling === saved?.travelling)
            }
            onClick={() => save(templates)}
          >
            {t('Save templates')}
          </Button>
        </ModalFooter>
      )}
    </Modal>
  );
}
