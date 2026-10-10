import { expect, test } from "bun:test"
import { createUpdateHolds } from "./update-holds"

const world = () => {
  const state: { conversations: number; remote: number; deploy: string | null; lease: string | undefined } = { conversations: 0, remote: 0, deploy: null, lease: undefined }
  let leases = 0
  const holds = createUpdateHolds({
    conversations: {
      activeForUpdate: () => state.conversations,
      holdIfIdle: () => {
        if (state.conversations !== 0 || state.lease !== undefined) return undefined
        const lease = `lease-${leases += 1}`
        state.lease = lease
        return { lease, close: () => { state.lease = undefined; return false } }
      },
      prepareUpdate: async () => { throw new Error("A timed hold was not asked for.") },
      prepareForcedUpdate: async () => { throw new Error("A forced hold was not asked for.") },
    },
    remote: { admittedOperations: () => state.remote },
    deploys: { deploying: () => state.deploy },
    onCommittedClose: () => {},
  })
  return { state, holds }
}

test("a hold is taken only when no conversation, remote operation or deploy is running", () => {
  const { state, holds } = world()
  state.remote = 1
  expect(holds.holdIfIdle()).toBeUndefined()
  state.remote = 0
  state.deploy = "dev-brian"
  expect(holds.holdIfIdle()).toBeUndefined()
  expect(holds.waiting()).toEqual({ conversations: 0, remote: 0, deploy: "dev-brian" })
  state.deploy = null
  state.conversations = 2
  expect(holds.holdIfIdle()).toBeUndefined()
  expect(holds.waiting()).toEqual({ conversations: 2, remote: 0, deploy: null })
  expect(state.lease).toBeUndefined()
  state.conversations = 0
  expect(holds.holdIfIdle()?.lease).toBe("lease-1")
  expect(holds.waiting()).toEqual({ conversations: 0, remote: 0, deploy: null })
})
