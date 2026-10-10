import type { ConversationHost } from "../conversations/conversation-host"
import type { UpdateHolds, UpdateWaiting } from "../transport/daemon-server"

const UPDATE_HOLD_WAIT_MS = 30_000

export const describeWaiting = (waiting: UpdateWaiting): string =>
  `conversations ${waiting.conversations}, remote operations ${waiting.remote}, deploy ${waiting.deploy ?? "none"}`

export const NO_REMOTE_OPERATIONS = { admittedOperations: (): number => 0 }
export const NO_DEPLOYS = { deploying: (): string | null => null }

export const createUpdateHolds = (sources: {
  readonly conversations: Pick<ConversationHost, "activeForUpdate" | "holdIfIdle" | "prepareUpdate" | "prepareForcedUpdate">
  readonly remote: { admittedOperations(): number }
  readonly deploys: { deploying(): string | null }
  readonly onCommittedClose: () => void
}): UpdateHolds => ({
  waiting: () => ({
    conversations: sources.conversations.activeForUpdate(),
    remote: sources.remote.admittedOperations(),
    deploy: sources.deploys.deploying(),
  }),
  holdIfIdle: () =>
    sources.remote.admittedOperations() === 0 && sources.deploys.deploying() === null
      ? sources.conversations.holdIfIdle()
      : undefined,
  hold: signal => sources.conversations.prepareUpdate(signal, UPDATE_HOLD_WAIT_MS),
  holdForced: signal => sources.conversations.prepareForcedUpdate(signal),
  onCommittedClose: sources.onCommittedClose,
})
