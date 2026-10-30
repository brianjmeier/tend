import type { AgentAccounts } from "../conversations/agent-accounts"
import type { ConversationHost } from "../conversations/conversation-host"
import type { Report } from "../runtime/report"
import type { SessionHost } from "../sessions/session-host"

export const bindAccounts = (options: {
  readonly accounts: AgentAccounts
  readonly sessions: Pick<SessionHost, "wireAccounts" | "accountSignedIn" | "accountSignedOut" | "accountRemoved" | "reconcileSignIns">
  readonly conversations: Pick<ConversationHost, "accountSignedIn">
  readonly report: Report
}): readonly (() => void)[] => {
  const { accounts, sessions, conversations, report } = options
  sessions.wireAccounts(accounts)
  const closeSignInQuestions = (program: string, account: string): void => {
    sessions.accountSignedIn(program, account).catch((error: unknown) => report("[tend] the sign-in questions could not be closed:", error))
  }
  sessions.reconcileSignIns().catch((error: unknown) => report("[tend] the open sign-in questions could not be checked at boot:", error))
  return [
    accounts.onSignedIn((program, account) => { conversations.accountSignedIn(program, account) }),
    accounts.onSignedIn(closeSignInQuestions),
    accounts.onSignedOutCleared(closeSignInQuestions),
    accounts.onSignedOut((program, account) => {
      sessions.accountSignedOut(program, account).catch((error: unknown) => report("[tend] the sign-in question of a signed-out account could not be raised:", error))
    }),
    accounts.onRemoved((program, account) => {
      sessions.accountRemoved(program, account).catch((error: unknown) => report("[tend] the sign-in questions of a removed account could not be closed:", error))
    }),
  ]
}
