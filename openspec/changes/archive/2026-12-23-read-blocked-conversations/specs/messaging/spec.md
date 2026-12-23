## ADDED Requirements

### Requirement: Read-only history after blocking

The website, Android app and iOS app SHALL allow both participants to read their existing visible history and report the other member while a block is active. The server SHALL prevent personal messaging in both directions. Official administrator scam warnings SHALL remain available without enabling replies.

#### Scenario: Recipient blocks a member after one welcome message

- **WHEN** the sender reopens the conversation from their inbox
- **THEN** the original message and Report action remain available without access to the recipient's profile or avatar
- **AND** a neutral notice replaces reply and hosting actions without disclosing who blocked whom or new read activity

#### Scenario: A member who blocked someone needs evidence

- **WHEN** a member opens Account and selects Blocked members
- **THEN** View past messages is offered only for existing visible conversations
- **AND** opening history or filing a report leaves the block active and the thread out of the member's inbox and unread count

#### Scenario: A reply was already open

- **WHEN** either participant attempts a personal send after a block, including a quick reply or staff outreach
- **THEN** no message or notification is created and the user remains signed in

#### Scenario: A safety warning arrives during a block

- **WHEN** an administrator issues an official scam warning to an affected member
- **THEN** the warning is stored once even if delivery is retried
- **AND** a personal message cannot use the exception or appear in an immediate warning email to the person who blocked the sender

#### Scenario: Mutual blocks and unrelated accounts

- **WHEN** both members have blocked each other
- **THEN** each can retrieve only their own permitted history in settings until all blocks are lifted
- **AND** normal permissions then apply and unrelated accounts gain no access
