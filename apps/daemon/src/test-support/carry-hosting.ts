import { testClock } from "../../../../packages/protocol/src/test-clock"
import { nodeCarryFilesystem, type CarryHosting } from "../machines/remote-hosting"
import type { CarryOwner } from "../machines/remote-carries"

export const carryHostingWithoutSteps = (): CarryHosting => ({
  filesystem: nodeCarryFilesystem,
  run: async ({ command }) => { throw new Error(`This fixture runs no carry step: ${command}`) },
  timers: testClock({ startsAt: 0 }),
  clock: testClock({ startsAt: 0 }),
  log: () => {},
  runDeadlineMs: 1_000,
})

export const carryOwnerWithoutTrees = (): CarryOwner => ({
  readFile: async (path) => { throw new Error(`This fixture carries no tree: ${path}`) },
  requests: {
    open: async ({ kind }) => { throw new Error(`This fixture opens no ${kind} request.`) },
    list: async () => ({ requests: [] }),
    forget: async ({ id }) => { throw new Error(`This fixture forgets no request: ${id}`) },
  },
})
