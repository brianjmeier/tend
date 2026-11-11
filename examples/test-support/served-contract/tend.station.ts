import { defineStation, local, type ManagedWork, type Terminal } from "tend"
import { tmux } from "tend/terminals"
import values from "tend/settings"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"

type Region = { headline: string }
type Card = { title?: string; chips?: string[] }

const home = homedir()
const homeFile = readFile(process.env.HOME ?? home, "utf8")
void homeFile
const settings: Readonly<Record<string, unknown>> = values
void settings

const terminal: Terminal = {
  id: "owned-operation",
  spawn: () => ({
    result: Promise.resolve("terminal-session"),
    retire: async () => {},
  }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["owned-operation"] }),
}
const retiredContract: Terminal = {
  ...terminal,
  // @ts-expect-error Terminal.spawn returns an owned retirable operation.
  spawn: async () => "terminal-session",
}
void retiredContract
void tmux
const managed: ManagedWork<number> = {
  result: Promise.resolve(1),
  teardown: () => {},
}

export default defineStation<Region, Card>({ starterBoard: "blank", childRoles: [],
  id: "sample",
  title: "Sample",
  machine: local({ terminal }),
  loop: {
    every: "30s",
    async run(tend, ctx) {
      await tend.manage(() => managed)
      const loaded = await tend.stations.load({ requestId: "load-sample", source: { machine: "local", directory: "/tmp/authored" }, destinationName: "sample", operation: { kind: "create" } })
      const loadedId: string = loaded.stationId
      void loadedId
      // @ts-expect-error Managed work must register synchronously.
      void tend.manage(async () => managed)
      await tend.draw({ headline: `${ctx.sessions.length} sessions` })
      for (const session of ctx.sessions) {
        await tend.sessions.draw(session.id, { title: session.displayName })
      }
    },
  },
})
