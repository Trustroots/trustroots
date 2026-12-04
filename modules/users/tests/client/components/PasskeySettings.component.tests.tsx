import React from 'react';
import '@testing-library/jest-dom/vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import PasskeySettings from '../../../client/components/PasskeySettings.component';
import * as api from '../../../client/api/passkeys.api';

vi.mock('../../../client/api/passkeys.api');
const mocked = vi.mocked(api);
const key = { id: 'fictional-key', label: 'Laptop', createdAt: '2026-01-01' };

describe('Staff passkey settings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocked.getPasskeys.mockResolvedValue([key]);
    mocked.registerPasskey.mockResolvedValue();
    mocked.removePasskey.mockResolvedValue();
  });
  function credentials() {
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'fictional-password' },
    });
    fireEvent.change(screen.getByLabelText('Authenticator or recovery code'), {
      target: { value: '123456' },
    });
  }
  it('loads member credentials and adds a named passkey', async () => {
    renderWithQueries(<PasskeySettings />);
    await screen.findByText('Laptop');
    credentials();
    fireEvent.change(screen.getByLabelText('Passkey name'), {
      target: { value: 'Phone' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    await screen.findByText('Passkey added.');
    expect(mocked.registerPasskey).toHaveBeenCalledWith(
      'fictional-password',
      '123456',
      'Phone',
    );
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('Authenticator or recovery code')).toHaveValue(
      '',
    );
  });
  it('requires credentials to remove a passkey', async () => {
    renderWithQueries(<PasskeySettings />);
    const remove = await screen.findByRole('button', {
      name: 'Remove passkey Laptop',
    });
    expect(remove).toBeDisabled();
    credentials();
    fireEvent.click(remove);
    await screen.findByText('Passkey removed.');
    expect(mocked.removePasskey).toHaveBeenCalledWith(
      key.id,
      'fictional-password',
      '123456',
    );
  });
  it('shows loading and operation failures', async () => {
    mocked.getPasskeys.mockRejectedValueOnce(new Error('Unavailable'));
    mocked.registerPasskey.mockRejectedValueOnce({
      response: { data: { message: 'Try another device.' } },
    });
    renderWithQueries(<PasskeySettings />);
    await screen.findByText('Could not load passkeys.');
    credentials();
    fireEvent.change(screen.getByLabelText('Passkey name'), {
      target: { value: 'Phone' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    await screen.findByText('Try another device.');
    mocked.registerPasskey.mockRejectedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    await screen.findByText('Passkey request was not completed.');
    mocked.registerPasskey.mockRejectedValueOnce(
      new Error('Device request cancelled.'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add passkey' }));
    await screen.findByText('Device request cancelled.');
  });
  it('shows the site configuration error when passkey settings are unavailable', async () => {
    const message = 'Passkeys are not configured for this site.';
    mocked.getPasskeys.mockRejectedValueOnce({
      response: { data: { message } },
    });
    renderWithQueries(<PasskeySettings />);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });
});
