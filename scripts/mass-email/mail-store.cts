export interface MailRecord extends Record<string, unknown> {
  _id?: unknown;
}
type Done = (error?: unknown) => void;
export interface MailStore {
  insert(record: MailRecord, callback: Done): void;
  find(query: Record<string, unknown>): {
    limit(count: number): {
      exec(callback: (error: unknown, records: MailRecord[]) => void): unknown;
    };
  };
  update(
    query: Record<string, unknown>,
    changes: Record<string, unknown>,
  ): void;
}
type StoreConstructor = new (options: {
  filename: string;
  autoload: boolean;
}) => MailStore;
// nedb is a local disk backed mongo alternative for simple local scripts
const Datastore = require('nedb') as StoreConstructor;
const mailStore = new Datastore({ filename: 'data/users.db', autoload: true });

module.exports = mailStore;
