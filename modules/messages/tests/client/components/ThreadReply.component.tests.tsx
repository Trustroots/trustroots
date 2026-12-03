import type { MockedFunction } from 'vitest';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';

import '@/config/client/i18n';
import ThreadReply from '@/modules/messages/client/components/ThreadReply';

import {
  fetchMessageTemplates,
  previewMessage,
  saveMessageTemplates,
} from '@/modules/messages/client/api/messages.api';
vi.mock('@/modules/messages/client/api/messages.api', () => ({
  fetchMessageTemplates: vi.fn(),
  previewMessage: vi.fn(),
  saveMessageTemplates: vi.fn(),
}));
const previewMessageMock = previewMessage as MockedFunction<
  typeof previewMessage
>;

type EditorMockProps = {
  id?: string;
  onChange: (value: string) => void;
  onSubmitShortcut: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  text: string;
};
type OnSend = React.ComponentProps<typeof ThreadReply>['onSend'];

vi.mock('@/modules/core/client/components/TrEditor', () => {
  function MockTrEditor({
    id,
    onChange,
    onSubmitShortcut,
    text,
  }: EditorMockProps) {
    return (
      <textarea
        id={id}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            onSubmitShortcut(event);
          }
        }}
        value={text}
      />
    );
  }
  return { default: MockTrEditor };
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

function getForm(container: HTMLElement): HTMLFormElement {
  const form = container.querySelector('form');
  if (!form) {
    throw new Error('Expected the reply form to be rendered');
  }
  return form;
}

describe('<ThreadReply>', () => {
  it('resizes with the keyboard within limits without replacing the editor or changing the draft', () => {
    const { container, getByRole } = render(
      <ThreadReply cacheKey="expanded-draft" onSend={vi.fn()} />,
    );
    const editor = getByRole('textbox');
    fireEvent.change(editor, { target: { value: 'A longer fictional draft' } });
    const form = getForm(container);
    Object.defineProperty(form.parentElement, 'clientHeight', { value: 1000 });
    vi.spyOn(form, 'getBoundingClientRect').mockImplementation(
      () =>
        ({ height: Number.parseFloat(form.style.height) || 120 }) as DOMRect,
    );
    const handle = getByRole('separator', { name: 'Resize message editor' });
    expect(handle).toHaveAttribute(
      'aria-controls',
      'message-reply-writing-area',
    );
    fireEvent.keyDown(handle, { key: 'Tab' });
    expect(form).not.toHaveClass('message-reply-resized');
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(form).toHaveStyle({ height: '152px' });
    expect(form).toHaveClass('message-reply-resized');
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(form).toHaveStyle({ height: '120px' });
    fireEvent.keyDown(handle, { key: 'End' });
    expect(form).toHaveStyle({ height: '800px' });
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(form).toHaveStyle({ height: '800px' });
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(form).toHaveStyle({ height: '88px' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(form).toHaveStyle({ height: '88px' });
    expect(getByRole('textbox')).toBe(editor);
    expect(getByRole('textbox')).toBe(editor);
    expect(editor).toHaveValue('A longer fictional draft');
    expect(window.localStorage.getItem('expanded-draft')).toBe(
      'A longer fictional draft',
    );
  });

  it('drags upwards and downwards and stops resizing after pointer capture is lost', () => {
    const originalPointerEvent = window.PointerEvent;
    window.PointerEvent = MouseEvent as typeof PointerEvent;
    const { container, getByRole } = render(<ThreadReply onSend={vi.fn()} />);
    const form = getForm(container);
    Object.defineProperty(form.parentElement, 'clientHeight', { value: 1000 });
    vi.spyOn(form, 'getBoundingClientRect').mockReturnValue({
      height: 120,
    } as DOMRect);
    const handle = getByRole('separator');
    handle.setPointerCapture = vi.fn();
    fireEvent.pointerMove(handle, { clientY: 50 });
    expect(form).not.toHaveClass('message-reply-resized');
    fireEvent.pointerDown(handle, { button: 2, clientY: 100 });
    expect(handle.setPointerCapture).not.toHaveBeenCalled();
    fireEvent.pointerDown(handle, { button: 0, clientY: 100 });
    expect(handle.setPointerCapture).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(handle, { clientY: 20 });
    expect(form).toHaveStyle({ height: '200px' });
    fireEvent.pointerMove(handle, { clientY: 180 });
    expect(form).toHaveStyle({ height: '88px' });
    fireEvent.lostPointerCapture(handle);
    fireEvent.pointerMove(handle, { clientY: 0 });
    expect(form).toHaveStyle({ height: '88px' });
    window.PointerEvent = originalPointerEvent;
  });

  it('disables preview for empty drafts and shows formatted content without changing the cached draft', async () => {
    const draft = '<p><strong>Fictional draft</strong></p>';
    previewMessageMock.mockResolvedValue('<p><b>Fictional draft</b></p>');
    const onSend = vi.fn();
    const { getByRole, queryByRole } = render(
      <ThreadReply cacheKey="preview-draft" onSend={onSend} />,
    );
    expect(getByRole('button', { name: 'Preview' })).toBeDisabled();
    fireEvent.change(getByRole('textbox'), { target: { value: '<p> </p>' } });
    expect(getByRole('button', { name: 'Preview' })).toBeDisabled();
    fireEvent.change(getByRole('textbox'), { target: { value: draft } });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    expect(getByRole('status')).toHaveTextContent('Loading preview');
    expect(getByRole('button', { name: 'Edit' })).toHaveFocus();
    await waitFor(() => expect(queryByRole('status')).not.toBeInTheDocument());
    expect(
      getByRole('region', { name: 'Message preview' }).querySelector('b'),
    ).toHaveTextContent('Fictional draft');
    expect(previewMessageMock).toHaveBeenCalledWith(draft);
    expect(onSend).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('preview-draft')).toBe(draft);
    fireEvent.click(getByRole('button', { name: 'Edit' }));
    expect(getByRole('textbox')).toHaveValue(draft);
    expect(getByRole('textbox')).toHaveFocus();
  });

  it('offers retry after preview failure and uses message link rules', async () => {
    previewMessageMock
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(
        '<p><a href="https://outside.example/">External</a> <a href="/profile/fictional">Internal</a> <a href="https://www.trustroots.org/safety">Guidance</a></p>',
      );
    const { getByRole } = render(<ThreadReply onSend={vi.fn()} />);
    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>Draft</p>' },
    });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    await waitFor(() =>
      expect(getByRole('alert')).toHaveTextContent('Failed to load preview'),
    );
    fireEvent.click(getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(
        getByRole('region', { name: 'Message preview' }),
      ).toHaveTextContent('Internal'),
    );
    expect(getByRole('region', { name: 'Message preview' })).toHaveTextContent(
      'External',
    );
    expect(
      getByRole('region', { name: 'Message preview' }).querySelector(
        'a[href="https://outside.example/"]',
      ),
    ).toBeNull();
    expect(getByRole('link', { name: 'Internal' })).toHaveAttribute(
      'href',
      '/profile/fictional',
    );
    expect(getByRole('link', { name: 'Guidance' })).toHaveAttribute(
      'href',
      'https://www.trustroots.org/safety',
    );
    expect(previewMessageMock).toHaveBeenCalledTimes(2);
  });

  it('ignores stale success and error responses when editing a newer draft', async () => {
    let resolveFirst!: (value: string) => void;
    let rejectSecond!: (reason: Error) => void;
    previewMessageMock
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSecond = reject;
          }),
      )
      .mockResolvedValueOnce('<p>Newest preview</p>');
    const { getByRole, queryByRole } = render(<ThreadReply onSend={vi.fn()} />);
    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>First</p>' },
    });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    fireEvent.click(getByRole('button', { name: 'Edit' }));
    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>Second</p>' },
    });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    fireEvent.click(getByRole('button', { name: 'Edit' }));
    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>Newest</p>' },
    });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    await waitFor(() =>
      expect(
        getByRole('region', { name: 'Message preview' }),
      ).toHaveTextContent('Newest preview'),
    );
    resolveFirst('<p>Old preview</p>');
    rejectSecond(new Error('old error'));
    await waitFor(() => expect(previewMessageMock).toHaveBeenCalledTimes(3));
    expect(getByRole('region', { name: 'Message preview' })).toHaveTextContent(
      'Newest preview',
    );
    expect(queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ignores preview responses after unmounting', async () => {
    let resolvePreview!: (value: string) => void;
    previewMessageMock.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolvePreview = resolve;
        }),
    );
    const { getByRole, unmount } = render(<ThreadReply onSend={vi.fn()} />);
    fireEvent.change(getByRole('textbox'), { target: { value: 'Draft' } });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    unmount();
    resolvePreview('Old conversation');
    await Promise.resolve();
  });

  it('sends the original draft from preview, preserves it on failure and clears it on success', async () => {
    const draft = '<p><strong>Original draft</strong></p>';
    previewMessageMock.mockResolvedValue('<p><b>Original draft</b></p>');
    const onSend = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { getByRole, queryByRole } = render(
      <ThreadReply cacheKey="preview-draft" onSend={onSend} />,
    );
    fireEvent.change(getByRole('textbox'), { target: { value: draft } });
    fireEvent.keyDown(getByRole('separator'), { key: 'ArrowUp' });
    fireEvent.click(getByRole('button', { name: 'Preview' }));
    await waitFor(() => expect(queryByRole('status')).not.toBeInTheDocument());
    fireEvent.click(getByRole('button', { name: /Send/ }));
    await waitFor(() =>
      expect(getByRole('button', { name: /Send/ })).toBeEnabled(),
    );
    expect(onSend).toHaveBeenCalledWith(draft);
    expect(getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(getByRole('separator').closest('form')).toHaveStyle({
      height: '88px',
    });
    expect(window.localStorage.getItem('preview-draft')).toBe(draft);
    fireEvent.click(getByRole('button', { name: /Send/ }));
    await waitFor(() => expect(getByRole('textbox')).toHaveValue(''));
    await waitFor(() => expect(getByRole('textbox')).toHaveFocus());
    expect(window.localStorage.getItem('preview-draft')).toBeNull();
    expect(getByRole('separator')).not.toHaveAttribute('aria-valuenow');
  });

  it('focuses the editor when desktop autofocus is enabled', () => {
    const { getByRole } = render(<ThreadReply autoFocus onSend={vi.fn()} />);

    expect(getByRole('textbox')).toHaveFocus();
  });

  it('does not focus the editor on initial mobile render', () => {
    const { getByRole } = render(<ThreadReply onSend={vi.fn()} />);

    expect(getByRole('textbox')).not.toHaveFocus();
  });

  it('loads and saves the draft for a cached thread', () => {
    window.localStorage.setItem('messages-draft-user', 'Hello there');

    const { getByRole } = render(
      <ThreadReply cacheKey="messages-draft-user" onSend={vi.fn()} />,
    );

    const editor = getByRole('textbox');
    expect(editor).toHaveValue('Hello there');

    fireEvent.change(editor, { target: { value: 'Updated draft' } });

    expect(window.localStorage.getItem('messages-draft-user')).toBe(
      'Updated draft',
    );
  });

  it('sends content and clears a saved draft after a successful send', async () => {
    window.localStorage.setItem('messages-draft-user', 'Saved draft');
    const onSend: OnSend = vi.fn().mockResolvedValue(true);
    const { container, getByRole } = render(
      <ThreadReply cacheKey="messages-draft-user" onSend={onSend} />,
    );

    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>Can I stay?</p>' },
    });
    fireEvent.submit(getForm(container));

    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith('<p>Can I stay?</p>'),
    );
    await waitFor(() => expect(getByRole('textbox')).toHaveValue(''));
    await waitFor(() => expect(getByRole('textbox')).toHaveFocus());
    expect(window.localStorage.getItem('messages-draft-user')).toBeNull();
  });

  it('keeps content when sending does not complete', async () => {
    const onSend: OnSend = vi.fn().mockResolvedValue(false);
    const { container, getByRole } = render(<ThreadReply onSend={onSend} />);

    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>Still deciding</p>' },
    });
    fireEvent.submit(getForm(container));

    await waitFor(() => expect(onSend).toHaveBeenCalled());
    expect(getByRole('textbox')).toHaveValue('<p>Still deciding</p>');
  });

  it('does not send empty content or disable the send button', () => {
    const onSend: OnSend = vi.fn();
    const { container, getByRole } = render(<ThreadReply onSend={onSend} />);

    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>   </p>' },
    });
    fireEvent.submit(getForm(container));

    expect(onSend).not.toHaveBeenCalled();
    expect(getByRole('button', { name: /Send/ })).toBeEnabled();
  });

  it('ignores duplicate submits while a message is still sending', async () => {
    let resolveSend!: (sent: boolean) => void;
    const onSend: OnSend = vi.fn(
      () =>
        new Promise<boolean>(resolve => {
          resolveSend = resolve;
        }),
    );
    const { container, getByRole } = render(<ThreadReply onSend={onSend} />);

    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>One message only</p>' },
    });
    fireEvent.submit(getForm(container));

    await waitFor(() =>
      expect(getByRole('button', { name: /Send/ })).toBeDisabled(),
    );
    fireEvent.submit(getForm(container));

    expect(onSend).toHaveBeenCalledTimes(1);
    resolveSend(true);
    await waitFor(() =>
      expect(getByRole('button', { name: /Send/ })).toBeEnabled(),
    );
  });

  it.each([
    ['MacIntel', 'Command', { metaKey: true }],
    ['Win32', 'Ctrl', { ctrlKey: true }],
  ])(
    'shows and sends with the shortcut on %s',
    async (platform, modifier, keys) => {
      const platformGetter = vi
        .spyOn(window.navigator, 'platform', 'get')
        .mockReturnValue(platform);
      const onSend: OnSend = vi.fn().mockResolvedValue(true);
      try {
        const { getByRole, getByText } = render(
          <ThreadReply onSend={onSend} />,
        );
        expect(
          getByText(new RegExp(`${modifier}\\+Enter to send`)),
        ).toBeInTheDocument();

        fireEvent.change(getByRole('textbox'), {
          target: { value: '<p>Shortcut send</p>' },
        });
        fireEvent.keyDown(getByRole('textbox'), { ...keys, key: 'Enter' });

        await waitFor(() => expect(getByRole('textbox')).toHaveValue(''));
        expect(onSend).toHaveBeenCalledWith('<p>Shortcut send</p>');
      } finally {
        platformGetter.mockRestore();
      }
    },
  );
});

describe('message templates in the composer', () => {
  it('retries loading and saving, then appends escaped text without sending', async () => {
    const load = vi.mocked(fetchMessageTemplates);
    load.mockRejectedValueOnce(new Error('offline'));
    load.mockResolvedValueOnce({ hosting: '', travelling: 'I arrive at six.' });
    const save = vi.mocked(saveMessageTemplates);
    save.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce();
    const onSend = vi.fn();
    const { getByRole, findByRole } = render(
      <ThreadReply cacheKey="template-draft" onSend={onSend} />,
    );
    fireEvent.change(getByRole('textbox'), {
      target: { value: '<p>Hello!</p>' },
    });
    fireEvent.click(getByRole('button', { name: 'Templates' }));
    expect(getByRole('status')).toHaveTextContent('Loading templates');
    expect(await findByRole('alert')).toHaveTextContent('Could not load');
    fireEvent.click(getByRole('button', { name: 'Retry' }));

    const hosting = await findByRole('textbox', { name: 'Hosting welcome' });
    expect(
      getByRole('textbox', { name: 'Traveller contact details' }),
    ).toHaveValue('I arrive at six.');
    expect(getByRole('button', { name: 'Save templates' })).toBeDisabled();
    expect(
      getByRole('button', { name: 'Insert hosting welcome' }),
    ).toBeDisabled();
    fireEvent.change(hosting, {
      target: { value: 'Gate <B> & bell\n\nRing twice.' },
    });
    expect(
      getByRole('button', { name: 'Insert hosting welcome' }),
    ).toBeDisabled();
    fireEvent.click(getByRole('button', { name: 'Save templates' }));
    expect(await findByRole('alert')).toHaveTextContent('Could not save');
    fireEvent.click(getByRole('button', { name: 'Save templates' }));
    expect(await findByRole('status')).toHaveTextContent('Templates saved.');
    expect(save).toHaveBeenLastCalledWith({
      hosting: 'Gate <B> & bell\n\nRing twice.',
      travelling: 'I arrive at six.',
    });
    fireEvent.click(getByRole('button', { name: 'Insert hosting welcome' }));
    const draft =
      '<p>Hello!</p><p>Gate &lt;B&gt; &amp; bell</p><p><br></p><p>Ring twice.</p>';
    expect(await findByRole('textbox')).toHaveValue(draft);
    expect(window.localStorage.getItem('template-draft')).toBe(draft);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('dismisses the editor without saving changes to a template', async () => {
    vi.mocked(fetchMessageTemplates).mockResolvedValue({
      hosting: 'Use the side gate.',
      travelling: '',
    });
    const { getByRole, findByRole, queryByRole } = render(
      <ThreadReply onSend={vi.fn()} />,
    );
    fireEvent.click(getByRole('button', { name: 'Templates' }));
    const hosting = await findByRole('textbox', { name: 'Hosting welcome' });
    fireEvent.change(hosting, { target: { value: 'Unsaved change' } });
    fireEvent.click(getByRole('button', { name: 'Close' }));
    expect(queryByRole('dialog')).not.toBeInTheDocument();
    expect(saveMessageTemplates).not.toHaveBeenCalled();
  });
});

it.each(['success', 'failure'])(
  'ignores a late template load %s after closing the dialog',
  async outcome => {
    const load = vi.mocked(fetchMessageTemplates);
    let resolve!: (
      templates: Awaited<ReturnType<typeof fetchMessageTemplates>>,
    ) => void;
    let reject!: (error: Error) => void;
    load.mockReturnValueOnce(
      new Promise((resolveLoad, rejectLoad) => {
        resolve = resolveLoad;
        reject = rejectLoad;
      }),
    );
    load.mockResolvedValueOnce({ hosting: 'Current template', travelling: '' });
    const { getByRole, findByRole, queryByRole } = render(
      <ThreadReply onSend={vi.fn()} />,
    );
    fireEvent.click(getByRole('button', { name: 'Templates' }));
    fireEvent.click(getByRole('button', { name: 'Close' }));
    fireEvent.click(getByRole('button', { name: 'Templates' }));
    const hosting = await findByRole('textbox', { name: 'Hosting welcome' });

    await act(async () => {
      if (outcome === 'success') {
        resolve({ hosting: 'Stale template', travelling: '' });
      } else {
        reject(new Error('offline'));
      }
    });

    expect(hosting).toHaveValue('Current template');
    expect(queryByRole('alert')).not.toBeInTheDocument();
  },
);
