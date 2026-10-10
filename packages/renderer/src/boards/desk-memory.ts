import type { TendClientPort } from "../../../protocol/src/client"

type Write = { flying: boolean; waiting?: string | null }
const queues = new WeakMap<TendClientPort, Map<string, Write>>()

export const rememberDeskFor = (client: TendClientPort) => (session: string, desk: string | null): void => {
  let sessions = queues.get(client)
  if (sessions === undefined) {
    sessions = new Map()
    queues.set(client, sessions)
  }
  let held = sessions.get(session)
  if (held === undefined) {
    held = { flying: false }
    sessions.set(session, held)
  }
  held.waiting = desk
  if (held.flying) return
  held.flying = true
  const queue = held
  void (async () => {
    while (queue.waiting !== undefined) {
      const next = queue.waiting
      queue.waiting = undefined
      await client.sessions.desk(session, next).catch(() => {})
    }
    queue.flying = false
  })()
}
