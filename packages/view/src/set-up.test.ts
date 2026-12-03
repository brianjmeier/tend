import { describe, expect, test } from "bun:test"

import type { Json, MachineEntry, MachineLink } from "../../protocol/src/index"
import { FIXTURE_NOW, fixture } from "./fake"
import { phoneWordsFor } from "./phone-line"
import { ALL_LINKED, homeElsewhereShown, homeOutOf, homeRuns, laddersFor, hostsAwayWords, keptRefusal, linkedMachinesOf, linkedNamed, nameTaken, NO_SSH_HOSTS, NONE_LINKED, programOffersOf, READING_HOSTS, unlinkLines, type HostsRead, type LinkedSeen, type ProgramsRead } from "./set-up"

const DOWN: MachineLink["link"] = { kind: "down", since: "2026-11-11T11:00:00.000Z" }

const linkOf = (machine: string, host: string, link: MachineLink["link"], start: MachineLink["start"], ownHandOff: MachineLink["ownHandOff"]): MachineLink => ({ machine, host, link, seen: null, build: null, start, ownHandOff })

const CLEAR: MachineLink["ownHandOff"] = { kind: "clear" }

const hostsRead = (hosts: readonly string[], notes: readonly string[]): HostsRead => ({ kind: "read", hosts: { hosts, notes } })

const here = (links: readonly MachineLink[], entries: readonly MachineEntry[]): LinkedSeen => ({ kind: "here", links, entries })

describe("the linked machines, as rows, read the same way the first screen reads them", () => {
  test("each machine kept is a row with its name and the ssh host that reaches it, in the order kept, saying how its link stands", () => {
    const links = [linkOf("devbox", "tend-devbox", { kind: "connected" }, { kind: "steady" }, CLEAR), linkOf("studio", "studio", DOWN, { kind: "starting" }, CLEAR)]
    const shown = linkedMachinesOf({ devbox: "tend-devbox", studio: "studio" }, here(links, []), hostsRead([], []), FIXTURE_NOW)
    expect([shown.rows, shown.none]).toEqual([
      [
        { machine: "devbox", host: "tend-devbox", stage: { kind: "connected" }, handOff: null },
        { machine: "studio", host: "studio", stage: { kind: "connecting", words: "starting Tend on studio" }, handOff: null },
      ],
      null,
    ])
  })

  test("a link that failed says why, a hand-off of your folder that failed says why beside it, and a machine not heard says how lately it was", () => {
    const failed = linkOf("devbox", "devbox", DOWN, { kind: "failed", why: "the ssh host devbox did not answer" }, CLEAR)
    const handOff = linkOf("studio", "studio", { kind: "connected" }, { kind: "steady" }, { kind: "failed", why: "your folder was not handed to studio: the disk is full" })
    const heard: MachineEntry = { kind: "notConnected", machine: "attic", lastConnected: "2026-11-11T09:30:00.000Z", reach: { kind: "trying" }, redials: true }
    const shown = linkedMachinesOf({ devbox: "devbox", studio: "studio", attic: "attic" }, here([failed, handOff], [heard]), hostsRead([], []), FIXTURE_NOW)
    expect(shown.rows).toEqual([
      { machine: "devbox", host: "devbox", stage: { kind: "failed", words: "Tend did not start on devbox: the ssh host devbox did not answer" }, handOff: null },
      { machine: "studio", host: "studio", stage: { kind: "connected" }, handOff: "your folder was not handed to studio: the disk is full" },
      { machine: "attic", host: "attic", stage: { kind: "notConnected", heard: "last heard 2h ago" }, handOff: null },
    ])
  })

  test("with no machine kept, it says none is linked yet, and nothing is refused", () => {
    expect(linkedMachinesOf({}, here([], []), hostsRead([], []), FIXTURE_NOW)).toMatchObject({ rows: [], none: NONE_LINKED, refused: null })
    expect(NONE_LINKED).toBe("No machine is linked yet.")
  })

  test("a kept value the rows cannot read is said in words, whole, beside the rows it can read, and never as none linked", () => {
    for (const kept of [null, "devbox", ["devbox"]]) expect(linkedMachinesOf(kept, here([], []), hostsRead([], []), FIXTURE_NOW)).toMatchObject({ rows: [], none: null, refused: keptRefusal(kept) })
    const mixed = linkedMachinesOf({ devbox: 3, studio: "studio" }, here([], []), hostsRead([], []), FIXTURE_NOW)
    expect([mixed.rows.map((row) => row.machine), mixed.none, mixed.refused]).toEqual([["studio"], null, keptRefusal({ devbox: 3, studio: "studio" })])
    expect(keptRefusal({ devbox: 3 })).toBe('What is kept for the linked machines is not each machine\'s name and the ssh host that reaches it, so Tend follows none of them: {"devbox":3}')
  })

  test("a name is taken when a machine kept already has it, and the same words answer the offer and the name typed", () => {
    const kept = { studio: "studio-old", box: "devbox" }
    expect([nameTaken(kept, "box"), nameTaken(kept, "studio-2"), nameTaken(kept, "studio")]).toEqual(["box already names the machine reached by devbox: give this one a name of its own", null, linkedMachinesOf(kept, here([], []), hostsRead(["studio"], []), FIXTURE_NOW).offers[0]!.taken])
  })

  test("Add a machine offers each ssh host not linked yet, named as the host is, and a host already reached is not offered again", () => {
    const shown = linkedMachinesOf({ box: "devbox" }, here([], []), hostsRead(["devbox", "studio", "attic"], []), FIXTURE_NOW)
    expect([shown.offers, shown.notes]).toEqual([
      [
        { host: "studio", name: "studio", taken: null },
        { host: "attic", name: "attic", taken: null },
      ],
      [],
    ])
  })

  test("a host whose name already names a linked machine is offered with the words that say so, for a name of its own", () => {
    const shown = linkedMachinesOf({ studio: "studio-old" }, here([], []), hostsRead(["studio"], []), FIXTURE_NOW)
    expect(shown.offers).toEqual([{ host: "studio", name: "studio", taken: "studio already names the machine reached by studio-old: give this one a name of its own" }])
  })

  test("each state of the ssh hosts has words: reading, none left, none named, the config's own note, a refusal whole", () => {
    const notesOf = (hosts: HostsRead, kept: { readonly [name: string]: string }) => linkedMachinesOf(kept, here([], []), hosts, FIXTURE_NOW).notes
    const missing = "~/.ssh/config is not there, so no ssh hosts are offered."
    expect([
      notesOf({ kind: "reading" }, {}),
      notesOf(hostsRead(["devbox"], []), { devbox: "devbox" }),
      notesOf(hostsRead([], []), {}),
      notesOf(hostsRead([], [missing]), {}),
      notesOf({ kind: "refused", why: "the ssh hosts are read on the machine you sit at, and devbox is a machine it links" }, {}),
    ]).toEqual([[READING_HOSTS], [ALL_LINKED], [NO_SSH_HOSTS], [missing], ["the ssh hosts are read on the machine you sit at, and devbox is a machine it links"]])
    expect([READING_HOSTS, ALL_LINKED]).toEqual(["Reading the ssh hosts in ~/.ssh/config.", "Every ssh host in ~/.ssh/config is linked."])
  })

  test("on a linked machine, its rows show name and host alone, nothing there can be changed, and the words say machines are linked from the machine you sit at", () => {
    const shown = linkedMachinesOf({ studio: "studio" }, { kind: "away", machine: "devbox" }, hostsRead(["attic"], []), FIXTURE_NOW)
    expect(shown).toEqual({ rows: [{ machine: "studio", host: "studio", stage: null, handOff: null }], none: null, refused: null, changes: false, offers: [], notes: [hostsAwayWords("devbox")] })
    expect(hostsAwayWords("devbox")).toBe("Machines are linked from the machine you sit at, and devbox is a machine it links.")
    expect(linkedMachinesOf({}, here([], []), hostsRead([], []), FIXTURE_NOW).changes).toBe(true)
  })

  test("a machine is linked under the name given, beside what is kept, and the value kept stays a map of name to host", () => {
    expect(linkedNamed({ devbox: "tend-devbox" }, "attic-2", "attic")).toEqual({ devbox: "tend-devbox", "attic-2": "attic" })
    expect(linkedNamed(null, "studio", "studio")).toEqual({ studio: "studio" })
  })

  test("removing a machine says what stops, and that Tend on that machine itself is left running", () => {
    expect(unlinkLines({ machine: "devbox", host: "tend-devbox", stage: null, handOff: null })).toEqual([
      "Tend stops linking to devbox through the ssh host tend-devbox.",
      "Tendies on devbox are no longer reached from here.",
      "Tend keeps running on devbox itself: stop its daemon in devbox's section first to end it there.",
    ])
  })
})

describe("a garden read where Home cannot be started", () => {
  test("with no Home yet it says Home is started on the Mac, and how; with Home there it says nothing, so the garden opens", () => {
    const noHome = { ...fixture(), tendies: [], machines: [{ kind: "here" as const, machine: "local" }] }
    const unheard = { ...fixture(), tendies: [], machines: [] }
    const shown = phoneWordsFor("phone").homeElsewhere
    expect([homeElsewhereShown(noHome, shown), homeElsewhereShown(unheard, shown), homeElsewhereShown(fixture(), shown)]).toEqual([shown, shown, null])
  })
})

describe("the screen of a window whose Home is not on its machine", () => {
  const SHED: MachineEntry = { kind: "here", machine: "the shed" }
  const loftConnected = (listed: boolean): MachineEntry => ({ kind: "connected", machine: "the loft", listed })
  const LOFT_UNHEARD: MachineEntry = { kind: "notConnected", machine: "the loft", lastConnected: null, reach: { kind: "trying" }, redials: true }
  const ATTIC_HEARD: MachineEntry = { kind: "notConnected", machine: "the attic", lastConnected: "2026-11-11T11:25:00.000Z", reach: { kind: "trying" }, redials: true }
  const on = (machines: readonly MachineEntry[]) => ({ ...fixture(), tendies: [], machines })
  const TO_LOFT = { kind: "away", to: { kind: "machine", machine: "the loft" } } as const
  const UNNAMED = { kind: "away", to: { kind: "unnamed" } } as const
  const AGAIN = "Start a new, empty Home"
  const NONE_LINKED = "No machine is linked to this one."
  const READ_NONE = { kind: "read", links: [] } as const

  test("away to a named machine that has not answered says it has not been heard from, offers to try it again, and no new Home", () => {
    expect(homeOutOf(TO_LOFT, on([SHED, LOFT_UNHEARD]), READ_NONE, FIXTURE_NOW)).toEqual({
      title: "Home was moved from this machine to the loft.",
      rows: [{ machine: "the loft", stage: { kind: "notConnected", heard: "not heard from yet" }, words: "The loft has not been heard from yet.", retry: "Try again" }],
      none: null,
      settings: "Machine settings",
      again: null,
    })
  })

  test("away to a machine that is connected and has listed no Home says so, and offers a new Home", () => {
    expect(homeOutOf(TO_LOFT, on([SHED, loftConnected(true)]), READ_NONE, FIXTURE_NOW)).toEqual({
      title: "Home was moved from this machine to the loft.",
      rows: [{ machine: "the loft", stage: { kind: "holdsNoHome" }, words: "The loft is connected and holds no Home.", retry: null }],
      none: null,
      settings: "Machine settings",
      again: AGAIN,
    })
  })

  test("a connected machine whose listing has not been read yet has not answered, so no new Home is offered", () => {
    const shown = homeOutOf(TO_LOFT, on([SHED, loftConnected(false)]), READ_NONE, FIXTURE_NOW)
    expect([shown.rows, shown.again]).toEqual([[{ machine: "the loft", stage: { kind: "connected" }, words: "The loft is connected and has not yet said whether it holds Home.", retry: null }], null])
  })

  test("unheard names every machine Home could be on, and offers a new Home once each has said it holds none", () => {
    const shown = homeOutOf({ kind: "unheard" }, on([SHED, loftConnected(true)]), READ_NONE, FIXTURE_NOW)
    expect([shown.title, shown.rows.map((row) => row.words), shown.again]).toEqual(["Home is not on this machine.", ["The loft is connected and holds no Home."], AGAIN])
  })

  test("with two machines of which one has not answered, each says what is true of it and no new Home is offered", () => {
    const shown = homeOutOf(UNNAMED, on([SHED, loftConnected(true), ATTIC_HEARD]), READ_NONE, FIXTURE_NOW)
    expect([shown.title, shown.rows.map((row) => [row.words, row.retry]), shown.again]).toEqual([
      "Home was moved from this machine.",
      [
        ["The loft is connected and holds no Home.", null],
        ["The attic is not connected, last heard 5m ago.", "Try again"],
      ],
      null,
    ])
  })

  test("a machine whose start failed says why, and offers to try again", () => {
    const failed = linkOf("the loft", "loft-host", DOWN, { kind: "failed", why: "the disk is full" }, CLEAR)
    const shown = homeOutOf(TO_LOFT, on([SHED, LOFT_UNHEARD]), { kind: "read", links: [failed] }, FIXTURE_NOW)
    expect(shown.rows).toEqual([{ machine: "the loft", stage: { kind: "failed", words: "Tend did not start on the loft: the disk is full" }, words: "Tend did not start on the loft: the disk is full.", retry: "Try again" }])
  })

  test("away to a machine that holds none, with another linked machine not answering, leads with the named machine, rows the other, and offers no new Home", () => {
    const shown = homeOutOf(TO_LOFT, on([SHED, ATTIC_HEARD, loftConnected(true)]), READ_NONE, FIXTURE_NOW)
    expect([shown.rows.map((row) => row.words), shown.again]).toEqual([["The loft is connected and holds no Home.", "The attic is not connected, last heard 5m ago."], null])
  })

  test("with no machine linked, it says so in a row's place and offers a new Home, away or unheard", () => {
    const said = (out: Parameters<typeof homeOutOf>[0]) => {
      const shown = homeOutOf(out, on([SHED]), READ_NONE, FIXTURE_NOW)
      return [shown.rows, shown.none, shown.again]
    }
    expect([said(UNNAMED), said({ kind: "unheard" })]).toEqual([
      [[], NONE_LINKED, AGAIN],
      [[], NONE_LINKED, AGAIN],
    ])
  })

  test("before the links are read, a window with no machine listed says nothing of none and offers no new Home", () => {
    const shown = homeOutOf(UNNAMED, on([SHED]), { kind: "reading" }, FIXTURE_NOW)
    expect([shown.rows, shown.none, shown.again]).toEqual([[], null, null])
  })

  test("a daemon whose links name a machine its entries do not list rows that machine, and offers no new Home", () => {
    const down = linkOf("the loft", "loft-host", DOWN, { kind: "steady" }, CLEAR)
    const shown = homeOutOf(UNNAMED, on([SHED]), { kind: "read", links: [down] }, FIXTURE_NOW)
    expect([shown.rows.map((row) => [row.machine, row.words]), shown.none, shown.again]).toEqual([[["the loft", "The loft has not been heard from yet."]], null, null])
  })
})

describe("whether Home can answer", () => {
  const ON = { name: "claude-code", kind: "claude-code", machine: "local", executable: "/opt/claude", on: true }
  const RUNG = { program: "claude-code", credential: { kind: "own" }, model: null, effort: null }
  const LADDER = { name: "agents", rungs: [RUNG], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }

  const MAP = { name: "drawn", serves: ["rest"], start: "a", cards: [{ id: "a", route: RUNG, at: { x: 0, y: 0 } }], lines: [] }

  test("whenever Home keeps a program that is on, with or without a fallback map", () => {
    expect([homeRuns([ON]), homeRuns([ON, { ...ON, name: "pi", on: false }]), homeRuns([]), homeRuns([{ ...ON, on: false }]), homeRuns(null)]).toEqual([true, true, false, false, false])
  })

  test("a program added where no fallback map is kept brings the Accounts map and the Models map Standard for everything: that program on the machine's own sign-in, restoring, and the model it chooses", () => {
    expect(laddersFor([], "pi")).toEqual([
      { kind: "accounts", name: "Standard", applies: { kind: "everything" }, start: "account-1", cards: [{ id: "account-1", program: "pi", credential: { kind: "own" }, serves: [{ kind: "default" }], restore: true, at: { x: 0, y: 0 } }], lines: [] },
      { kind: "models", name: "Standard", applies: { kind: "everything" }, start: "model-1", cards: [{ id: "model-1", target: { kind: "default" }, effort: null, at: { x: 0, y: 0 } }], lines: [] },
    ])
    expect(laddersFor(null, "pi")).toEqual(laddersFor([], "pi"))
    expect([laddersFor([LADDER], "pi"), laddersFor([MAP], "pi")]).toEqual([null, null])
  })

  test("where nothing kept has a card, Standard is added beside the ones kept, in place of empty ones of its name, a kept ladder written as its two maps", () => {
    const empty = { ...LADDER, rungs: [] }
    const emptyMaps = ["accounts", "models"].map((kind) => ({ kind, name: "agents", applies: { kind: "everything" }, start: null, cards: [], lines: [] }))
    const main = laddersFor([], "pi") as readonly Json[]
    expect(laddersFor([empty], "pi")).toEqual([...emptyMaps, ...main])
    expect(laddersFor([{ ...empty, name: "main" }, empty], "pi")).toEqual([...emptyMaps, ...main])
    expect(laddersFor([{ ...empty, name: "Standard" }, { ...empty, name: "main" }, empty], "pi")).toEqual([...emptyMaps, ...main])
  })
})

describe("the programs a garden can add", () => {
  const MACHINES = [
    { value: "local", label: "the machine you sit at" },
    { value: "devbox", label: "devbox" },
  ]
  const LOCAL: ProgramsRead = {
    kind: "read",
    found: [
      { kind: "found", adapter: "claude-code", called: "Claude Code", path: "/opt/claude" },
      { kind: "found", adapter: "pi", called: "Pi", path: "/opt/pi" },
      { kind: "missing", adapter: "codex", called: "Codex" },
    ],
  }
  const KEPT = [{ name: "claude-code", kind: "claude-code", machine: "local", executable: "/opt/claude", on: false }]

  test("each program Tend has an adapter for is a line per machine: one found is added whole in one press, one kept already says so and whether it is on, and one not found says where it was not found", () => {
    const shown = programOffersOf([MACHINES[0]!], new Map([["local", LOCAL]]), KEPT)
    expect(shown).toEqual({
      offers: [
        { kind: "added", key: "local:claude-code", adapter: "claude-code", called: "Claude Code", where: "the machine you sit at", path: "/opt/claude", on: false },
        { kind: "add", key: "local:pi", adapter: "pi", called: "Pi", where: "the machine you sit at", path: "/opt/pi", entry: { name: "pi", kind: "pi", machine: "local", executable: "/opt/pi", on: true } },
        { kind: "missing", key: "local:codex", adapter: "codex", called: "Codex", where: "the machine you sit at" },
      ],
      notes: [],
    })
  })

  test("a program kept at another path is offered at the path found, under a name of its own", () => {
    const elsewhere = [{ ...KEPT[0]!, executable: "/home/me/claude" }]
    expect(programOffersOf([MACHINES[0]!], new Map([["local", LOCAL]]), elsewhere).offers[0]).toEqual({
      kind: "add",
      key: "local:claude-code",
      adapter: "claude-code",
      called: "Claude Code",
      where: "the machine you sit at",
      path: "/opt/claude",
      entry: { name: "claude-code-local", kind: "claude-code", machine: "local", executable: "/opt/claude", on: true },
    })
  })

  test("a name is given that no kept program has, however many of its kind are kept on that machine", () => {
    const named = (name: string, executable: string): Json => ({ name, kind: "pi", machine: "local", executable, on: true })
    const kept = [named("pi", "/a/pi"), named("pi-local", "/b/pi"), named("pi-local-2", "/c/pi")]
    const offered = programOffersOf([MACHINES[0]!], new Map([["local", LOCAL]]), kept).offers[1]
    expect(offered?.kind === "add" ? offered.entry : null).toEqual(named("pi-local-3", "/opt/pi"))
  })

  test("a machine still being read, and one that could not be read, each say so in place of their lines", () => {
    const reads = new Map<string, ProgramsRead>([["devbox", { kind: "refused", why: "devbox is not connected" }]])
    expect(programOffersOf(MACHINES, reads, [])).toEqual({ offers: [], notes: ["Looking for programs on the machine you sit at.", "The programs on devbox could not be read: devbox is not connected"] })
  })
})
