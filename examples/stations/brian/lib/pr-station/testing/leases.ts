import { leaseIoOf } from "../lease-io"
import type { LeaseIo } from "../leases"

export const memoryLeases = (): LeaseIo => {
  const files = new Map<string, string>()
  return leaseIoOf({
    station: "fixers",
    environment: { HOME: "/home/dev" },
    files: {
      read: async (path) => files.get(path) ?? null,
      write: async (path, text) => { files.set(path, text) },
      append: async (path, text) => { files.set(path, `${files.get(path) ?? ""}${text}`) },
      list: async () => [],
    },
    workers: async () => [],
    life: async () => ({ alive: true }),
    now: () => 0,
    own: () => [],
    send: async () => {},
    wakeKeeper: async (project) => `sess-keeper-${project}`,
    git: async () => ({ exitCode: 0, stdout: "0\n" }),
    warn: () => {},
    answered: () => false,
  })
}
