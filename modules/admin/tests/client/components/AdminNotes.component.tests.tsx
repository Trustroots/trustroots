import React, { type ChangeEvent, type KeyboardEvent } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import AdminNotes from '@/modules/admin/client/components/AdminNotes';
import * as notesApi from '@/modules/admin/client/api/admin-notes.api';

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);

vi.mock('@/modules/admin/client/api/admin-notes.api');
const mockedNotesApi = vi.mocked(notesApi);
vi.mock('@/modules/core/client/components/TrEditor', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockTrEditor({
    onChange,
    onSubmitShortcut,
    placeholder,
    text,
  }: {
    onChange: (value: string) => void;
    onSubmitShortcut: () => void | Promise<void>;
    placeholder: string;
    text: string;
  }) {
    return (
      <textarea
        aria-label={placeholder}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
          onChange(event.target.value)
        }
        onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
          if (event.ctrlKey && event.key === 'Enter') {
            onSubmitShortcut();
          }
        }}
        value={text}
      />
    );
  }

  return { default: MockTrEditor };
});

const originalAlert = window.alert;

afterEach(() => {
  vi.clearAllMocks();
  window.alert = originalAlert;
});

const userId = '111111111111111111111111';

type NoteFixture = {
  _id: string;
  admin: { _id: string; displayName: string; username: string };
  date: string;
  note: string;
};

const makeNote = (overrides: Partial<NoteFixture> = {}): NoteFixture => ({
  _id: 'note-1',
  admin: {
    _id: '222222222222222222222222',
    displayName: 'Admin Alice',
    username: 'admin-alice',
  },
  date: '2025-05-06T07:08:09.000Z',
  note: '<p>Needs review</p>',
  ...overrides,
});

describe('<AdminNotes />', () => {
  it('loads and renders existing notes', async () => {
    mockedNotesApi.listNotes.mockResolvedValueOnce([makeNote()]);

    renderWithQueries(<AdminNotes id={userId} />);

    expect(
      screen.getByRole('heading', { name: 'Safety notes about user' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'admin-alice (Admin Alice)' }),
    ).toHaveAttribute('href', '/admin/user/admin-alice');
    expect(screen.getByText('Needs review')).toBeInTheDocument();
    expect(screen.getByText('2025-05-06 07:08')).toHaveAttribute(
      'dateTime',
      '2025-05-06T07:08:09.000Z',
    );
    expect(mockedNotesApi.listNotes).toHaveBeenCalledWith(userId);
  });

  it('adds a note and refreshes the list', async () => {
    mockedNotesApi.listNotes
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeNote({ note: '<p>Fresh note</p>' })]);
    mockedNotesApi.addNote.mockResolvedValueOnce({});

    renderWithQueries(<AdminNotes id={userId} />);

    await waitFor(() =>
      expect(mockedNotesApi.listNotes).toHaveBeenCalledTimes(1),
    );

    fireEvent.change(screen.getByLabelText('Write a note'), {
      target: { value: '<p>Fresh note</p>' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));

    await waitFor(() =>
      expect(mockedNotesApi.addNote).toHaveBeenCalledWith({
        note: '<p>Fresh note</p>',
        userId,
      }),
    );
    expect(await screen.findByText('Fresh note')).toBeInTheDocument();
    expect(mockedNotesApi.listNotes).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Write a note')).toHaveValue('');
  });

  it('reports write failures and still refreshes notes', async () => {
    window.alert = vi.fn();
    mockedNotesApi.listNotes.mockResolvedValue([]);
    mockedNotesApi.addNote.mockRejectedValueOnce(new Error('write failed'));

    renderWithQueries(<AdminNotes id={userId} />);

    await waitFor(() =>
      expect(mockedNotesApi.listNotes).toHaveBeenCalledTimes(1),
    );
    fireEvent.change(screen.getByLabelText('Write a note'), {
      target: { value: '<p>Broken note</p>' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));

    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(
        `Could not write safety notes for user ${userId}`,
      ),
    );
    expect(mockedNotesApi.listNotes).toHaveBeenCalledTimes(2);
  });

  it('leaves the editor usable when notes cannot be loaded', async () => {
    mockedNotesApi.listNotes.mockRejectedValueOnce(new Error('load failed'));

    renderWithQueries(<AdminNotes id={userId} />);

    expect(screen.getByText('Loading notes...')).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText('Loading notes...')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
    expect(screen.getByLabelText('Write a note')).toBeInTheDocument();
  });
});
