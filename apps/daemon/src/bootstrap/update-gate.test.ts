import { expect, test } from "bun:test"
import { createUpdateGate } from "./update-gate"

const world = () => {
  const state: { conversations: number; remote: number; deploy: string | null; lease: boolean } = { conversations: 0, remote: 0, deploy: null, lease: false }
  const gate = createUpdateGate({
    conversations: { activeForUpdate: () => state.conversations, leaseOpen: () => state.lease },
    remote: { admittedOperations: () => state.remote },
    deploys: { deploying: () => state.deploy },
  })
  return { state, gate }
}

test("the daemon is idle only when no conversation, remote operation or deploy is running", () => {
  const { state, gate } = world()
  expect(gate.idle()).toBe(true)
  expect(gate.waiting()).toEqual({ conversations: 0, remote: 0, deploy: null })
  state.remote = 1
  expect(gate.idle()).toBe(false)
  state.remote = 0
  state.deploy = "dev-brian"
  expect(gate.idle()).toBe(false)
  expect(gate.waiting()).toEqual({ conversations: 0, remote: 0, deploy: "dev-brian" })
  state.deploy = null
  state.conversations = 2
  expect(gate.idle()).toBe(false)
  expect(gate.waiting()).toEqual({ conversations: 2, remote: 0, deploy: null })
  state.conversations = 0
  expect(gate.idle()).toBe(true)
})

test("the daemon is not idle while another update hold stands, so a second hold keeps saying it waits", () => {
  const { state, gate } = world()
  state.lease = true
  expect(gate.idle()).toBe(false)
  expect(gate.waiting()).toEqual({ conversations: 0, remote: 0, deploy: null })
  state.lease = false
  expect(gate.idle()).toBe(true)
})
