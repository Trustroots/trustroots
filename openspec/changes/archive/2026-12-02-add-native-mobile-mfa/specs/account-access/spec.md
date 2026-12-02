## ADDED Requirements

### Requirement: Native mobile second-factor verification

Android and iOS SHALL let a member with existing two-factor enrolment complete password-based sign-in in the app using an authenticator or recovery code. Administrators MAY also use a passkey previously registered on the website. Passkeys SHALL use the platform credential prompt. Mobile credentials SHALL only be issued after verification under the account's current authentication requirements.

#### Scenario: An administrator verifies a second factor in the app

- **WHEN** an administrator submits a valid password and completes an available second factor in the app
- **THEN** the app receives a mobile session and opens the signed-in experience

#### Scenario: A second factor is rejected

- **WHEN** the administrator submits an invalid factor or presents an expired, consumed or stale sign-in challenge
- **THEN** the server issues no mobile session
- **AND** the app permits another eligible factor or a fresh sign-in as appropriate

#### Scenario: A passkey cannot be used

- **WHEN** the device cannot present a registered passkey or the administrator cancels the device prompt
- **THEN** the app offers authenticator or recovery code entry

## MODIFIED Requirements

### Requirement: Mobile sign-in with two-factor authentication

Android and iOS clients using the browser handoff MUST let a member with two-factor authentication complete the website sign-in in the system browser using an authenticator code, recovery code or registered passkey. The service MUST issue mobile credentials only after the browser session satisfies the account's current sign-in requirements and the app redeems an expiring code bound to its pending sign-in.

#### Scenario: Return after confirming a second factor

- **WHEN** the member successfully completes browser sign-in and confirms that the app may continue
- **THEN** the service returns a single-use code to the app and accepts it only with the verifier held by the initiating app
- **AND** the app can use and refresh the resulting mobile session

#### Scenario: Reject an incomplete or stale sign-in

- **WHEN** the browser has not completed the required second factor, the account credentials change, or the code is expired, unbound or already used
- **THEN** the service does not issue mobile credentials for that handoff
