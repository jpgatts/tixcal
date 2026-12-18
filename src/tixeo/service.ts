// The background's Tixeo operations, on the browser's Tixeo web session.
//
// Facade re-exporting account management (./accounts.ts) and meeting
// operations (./meetings.ts), both running through ./session-runner.ts.

export { accounts, addAccount, portal, removeAccount, saveOptions, status } from './accounts';
export {
  createFromDraft,
  type DeletedOccurrences,
  deleteById,
  deleteForDeletedEvent,
  updateFromDraft,
} from './meetings';
