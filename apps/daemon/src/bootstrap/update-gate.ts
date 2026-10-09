import type { UpdateWaiting } from "../transport/daemon-server"

export type UpdateGate = {
  waiting(): UpdateWaiting
  idle(): boolean
}

export const describeWaiting = (waiting: UpdateWaiting): string =>
  `conversations ${waiting.conversations}, remote operations ${waiting.remote}, deploy ${waiting.deploy ?? "none"}`

export const NO_REMOTE_OPERATIONS = { admittedOperations: (): number => 0 }
export const NO_DEPLOYS = { deploying: (): string | null => null }

export const createUpdateGate = (sources: {
  readonly conversations: { activeForUpdate(): number; leaseOpen(): boolean }
  readonly remote: { admittedOperations(): number }
  readonly deploys: { deploying(): string | null }
}): UpdateGate => {
  const waiting = (): UpdateWaiting => ({
    conversations: sources.conversations.activeForUpdate(),
    remote: sources.remote.admittedOperations(),
    deploy: sources.deploys.deploying(),
  })
  return {
    waiting,
    idle: () => {
      const now = waiting()
      return now.conversations === 0 && now.remote === 0 && now.deploy === null && !sources.conversations.leaseOpen()
    },
  }
}
