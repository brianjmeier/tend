import { decodeWith, defineTool, done, list, refused, struct, text, valueOf, whole, type Got, type Json, type Tend } from "tend"

type Lease = { readonly tendy: string; readonly database: string; readonly usedAt: number }

const lease = struct<Lease>({ tendy: text, database: text, usedAt: whole })

const leasesOf = (kept: Json | null): readonly Lease[] => {
  const read = decodeWith(list(lease), kept ?? [])
  return read.kind === "decoded" ? read.value : []
}

const leasesIn = async (tend: Tend): Promise<readonly Lease[]> => leasesOf(await tend.store.get("leases"))

const changeLeases = (tend: Tend, change: (held: readonly Lease[]) => readonly Lease[]) =>
  tend.store.update("leases", (kept) => change(leasesOf(kept)).map((held) => ({ ...held })))

const idleLeases = async (tend: Tend): Promise<readonly Lease[] | null> => {
  const limit = tend.setting("databases.idleLimit", whole)
  if (limit.kind === "refused") throw new Error(limit.refusal.why)
  const now = tend.world.clock.now()
  const idle = (await leasesIn(tend)).filter((held) => now - held.usedAt > limit.value)
  return idle.length === 0 ? null : idle
}

const takeBack = async (tend: Tend, idle: readonly Lease[]) => {
  const taken = new Set(idle.map((held) => held.database))
  await changeLeases(tend, (held) => held.filter((one) => !taken.has(one.database)))
  return { kind: "settled" } as const
}

export default defineTool({
  id: "databases",
  settings: [{ id: "databases.idleLimit", label: "Take a database back after it sits unused this many milliseconds", default: 86_400_000, control: { kind: "json" } }],
  secrets: [],
  actions: {
    lease: {
      says: "Leases a database to the calling Tendy and answers its name; a Tendy that holds one gets the same one back.",
      input: {},
      onlyReads: false,
      call: async (tend) => {
        if (tend.caller.who.kind !== "tendy") return refused("denied", "a database is leased to a Tendy")
        const tendy = tend.caller.who.tendy
        const now = tend.world.clock.now()
        await changeLeases(tend, (held) => {
          const database = held.find((one) => one.tendy === tendy)?.database ?? `db-${held.length + 1}`
          return [...held.filter((one) => one.tendy !== tendy), { tendy, database, usedAt: now }]
        })
        const own = (await leasesIn(tend)).find((one) => one.tendy === tendy)
        return own === undefined ? refused("gone", "the call ended before the lease was kept") : done("database", own.database)
      },
    },
    held: {
      says: "The database the calling Tendy holds, or null.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const who = tend.caller.who
        const own = (await leasesIn(tend)).find((one) => who.kind === "tendy" && one.tendy === who.tendy)
        return done("database", own?.database ?? null)
      },
    },
    release: {
      says: "Gives the calling Tendy's database back.",
      input: {},
      onlyReads: false,
      call: async (tend) => {
        const who = tend.caller.who
        await changeLeases(tend, (held) => held.filter((one) => who.kind !== "tendy" || one.tendy !== who.tendy))
        return done("released", true)
      },
    },
  },
  listens: [{ id: "take-back-idle", every: 3_600_000, when: idleLeases, then: takeBack }],
  publishes: {
    leases: {
      shape: "list",
      every: 60_000,
      read: async (tend) => ({
        from: "databases",
        items: (await leasesIn(tend)).map((held) => ({ id: held.database, title: held.database, end: held.tendy, word: null, tone: "plain" })),
      }),
    },
  },
  ended: async (tend, tendy) => {
    await changeLeases(tend, (held) => held.filter((one) => one.tendy !== tendy))
  },
})

export const databases = {
  lease: async (tend: Tend): Promise<Got<string>> => valueOf(await tend.call("databases.lease", {}), "database", text),
  held: async (tend: Tend): Promise<string | null> => {
    const held = valueOf(await tend.call("databases.held", {}), "database", text)
    return held.kind === "value" ? held.value : null
  },
}
