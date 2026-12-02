import React, { act } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { confirmAdminWithPasskey } from '@trustroots/users/client/api/passkeys.api.ts';
import AdminElevationPrompt from '@/modules/admin/client/components/AdminElevationPrompt.component';
import {
  cancelAdminPassword,
  finishAdminPasskeyConfirmation,
  isAdminPasskeySupported,
  isAdminElevationPending,
  submitAdminPassword,
} from '@/modules/admin/client/api/admin-elevation';

vi.mock('@/modules/admin/client/api/admin-elevation', () => ({
  cancelAdminPassword: vi.fn(),
  finishAdminPasskeyConfirmation: vi.fn(),
  isAdminPasskeySupported: vi.fn(),
  isAdminElevationPending: vi.fn(),
  submitAdminPassword: vi.fn(),
}));

vi.mock('@trustroots/users/client/api/passkeys.api.ts', () => ({
  confirmAdminWithPasskey: vi.fn(),
}));

const mockedIsPending = vi.mocked(isAdminElevationPending);
const mockedSubmitPassword = vi.mocked(submitAdminPassword);
const mockedCancelPassword = vi.mocked(cancelAdminPassword);

describe('AdminElevationPrompt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedIsPending.mockReturnValue(false);
    vi.mocked(isAdminPasskeySupported).mockReturnValue(false);
  });

  it('opens when an elevation request arrives and submits the password', () => {
    render(<AdminElevationPrompt />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => window.dispatchEvent(new Event('trustroots:admin-elevation')));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/next half hour/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'ExamplePassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(mockedSubmitPassword).toHaveBeenCalledWith('ExamplePassword123!');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers passkeys and lets the member retry after the browser cancels', async () => {
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    vi.mocked(isAdminPasskeySupported).mockReturnValue(true);
    vi.mocked(confirmAdminWithPasskey)
      .mockRejectedValueOnce(new Error('Cancelled'))
      .mockResolvedValueOnce(undefined);
    try {
      render(<AdminElevationPrompt />);
      act(() => window.dispatchEvent(new Event('trustroots:admin-elevation')));
      fireEvent.click(screen.getByRole('button', { name: 'Use a passkey' }));

      const password = screen.getByLabelText('Current password');
      expect(password).toBeDisabled();
      fireEvent.submit(password.closest('form')!);
      expect(mockedSubmitPassword).not.toHaveBeenCalled();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Passkey confirmation did not complete.',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Use a passkey' }));

      await waitFor(() =>
        expect(finishAdminPasskeyConfirmation).toHaveBeenCalledOnce(),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps password confirmation available in browsers without WebAuthn', () => {
    vi.stubGlobal('PublicKeyCredential', undefined);
    vi.mocked(isAdminPasskeySupported).mockReturnValue(true);
    mockedIsPending.mockReturnValue(true);
    try {
      render(<AdminElevationPrompt />);
      expect(
        screen.queryByRole('button', { name: 'Use a passkey' }),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText('Current password')).toBeEnabled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('requires a password before continuing', () => {
    render(<AdminElevationPrompt />);
    act(() => window.dispatchEvent(new Event('trustroots:admin-elevation')));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Enter your current password.',
    );
    expect(mockedSubmitPassword).not.toHaveBeenCalled();
  });

  it('cancels the request and closes the prompt', () => {
    render(<AdminElevationPrompt />);
    act(() => window.dispatchEvent(new Event('trustroots:admin-elevation')));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockedCancelPassword).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens immediately when a password request is already pending', () => {
    mockedIsPending.mockReturnValue(true);

    render(<AdminElevationPrompt />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
