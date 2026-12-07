import { actsFor, defineRole, defineToolkit, done, getTendy, type Json, type Output, type Role, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { KEEPERS_PASS } from "./backlog"
import { FACT_PREFIXES } from "./builds"
import { HEARD } from "./heard"
import upkeep from "./index"

export type Invented = { readonly path: string; readonly id: string | null; readonly status: string | null; readonly created: string; readonly title: string; readonly landed: string | null; readonly first: "fields" | "title" }

const landedTicket = (folder: string, file: string, id: string | null, status: string | null, created: string, title: string, first: "fields" | "title", landed: string | null): Invented => ({ path: `backlog/${folder}/issues/${file}.md`, id, status, created, title, landed, first })

const ticket = (folder: string, file: string, id: string | null, status: string | null, created: string, title: string, first: "fields" | "title"): Invented => landedTicket(folder, file, id, status, created, title, first, null)

const SHELF = "shelf-lights"
const BENCH = "moss-bench"
const POTS = "fern-pots"

export const TICKETS: readonly Invented[] = [
  ticket(SHELF, "01-dim-at-dusk", "SHL-01", "done", "2025-11-01", "The shelf lights dim at dusk", "fields"),
  ticket(SHELF, "02-warm-white", "SHL-02", "done", "2025-11-02", "The shelf lights are warm white", "title"),
  ticket(SHELF, "03-timer", "SHL-03", "done", "2025-11-03", "A timer turns the shelf off at night", "fields"),
  ticket(SHELF, "04-switch-by-door", "SHL-04", "done", "2025-11-04", "A switch by the door", "title"),
  ticket(SHELF, "05-no-flicker", "SHL-05", "done", "2025-11-05", "The lights do not flicker", "fields"),
  ticket(SHELF, "06-cable-hidden", "SHL-06", "done", "2025-11-06", "The cable runs behind the shelf", "title"),
  ticket(SHELF, "07-second-shelf", "SHL-07", "done", "2025-11-07", "The second shelf has lights too", "fields"),
  ticket(SHELF, "08-brightness", "SHL-08", "done", "2025-11-08", "Brightness is set in steps", "title"),
  ticket(SHELF, "09-spare-bulbs", "SHL-09", "done", "2025-11-09", "Spare bulbs sit in the drawer", "fields"),
  ticket(SHELF, "10-dust-cover", "SHL-10", "done", "2025-11-10", "A cover keeps the dust off", "title"),
  ticket(SHELF, "11-colour-names", "SHL-11", "done", "2025-11-11", "Each colour has a name", "fields"),
  ticket(SHELF, "20-motion-sensor", "SHL-20", "ready-for-agent", "2025-12-20", "A motion sensor wakes the lights", "title"),
  ticket(SHELF, "21-battery-backup", "SHL-21", "ready-for-agent", "2025-12-21", "The lights keep a battery for power cuts", "fields"),
  ticket(SHELF, "30-disco-mode", "SHL-30", "wontfix", "2025-12-01", "The lights blink in time to music", "title"),
  ticket(SHELF, "31-voice", "SHL-31", "wontfix", "2025-12-02", "The lights answer to a voice", "fields"),
  ticket(BENCH, "01-wood", "MOS-01", "ready-for-human", "2025-12-30", "Choose the wood for the bench", "title"),
  ticket(BENCH, "02-colour", "MOS-02", "ready-for-human", "2026-01-02", "Choose the stain for the bench", "fields"),
  ticket(BENCH, "03-wobble", "MOS-03", "needs-triage", "2026-01-03", "The bench wobbles on the left", "title"),
  ticket(BENCH, "04-cushion", "MOS-04", "needs-triage", "2026-01-04", "The bench gets a cushion", "fields"),
  ticket(BENCH, "05-sanded", "MOS-05", "ready-for-agent", "2025-12-10", "The bench is sanded smooth", "title"),
  ticket(BENCH, "06-legs", "MOS-06", "ready-for-agent", "2025-12-05", "The legs are cut to one height", "fields"),
  ticket(BENCH, "08-armrest", "MOS-08", "needs-triage", "2026-01-01", "The bench has an armrest", "title"),
  ticket(BENCH, "09-notes", null, null, "2025-12-15", "Notes on benches seen elsewhere", "fields"),
  ticket(BENCH, "10-length", "MOS-10", "needs-info", "2025-12-18", "How long the bench should be", "title"),
  ticket(BENCH, "11-moss", "MOS-11", "sleeping", "2025-12-19", "Moss grows on the bench", "fields"),
  ticket(POTS, "03-drainage", "POT-03", "in-review", "2025-12-28", "The pots drain through the bottom", "title"),
  ticket(POTS, "04-saucers", "POT-04", "in-review", "2026-01-02", "Each pot sits on a saucer", "fields"),
  ticket(POTS, "05-labels", "POT-05", "in-review", "2025-12-22", "Each pot has a label", "title"),
  ticket(POTS, "06-glaze", "POT-06", "in-review", "2025-12-23", "The pots are glazed inside", "fields"),
  ticket(POTS, "07-stack", "POT-07", "in-review", "2025-12-24", "The pots stack when empty", "title"),
  landedTicket(POTS, "08-handles", "POT-08", "done", "2025-12-26", "The big pots have handles", "fields", "aaaa1111bbbb2222cccc3333dddd4444eeee5555"),
  landedTicket(POTS, "09-rims", "POT-09", "done", "2025-12-27", "The rims are rounded", "title", "ffff6666aaaa7777bbbb8888cccc9999dddd0000"),
]

export const README_ORDER = [`backlog/${SHELF}/issues/20-motion-sensor.md`, `backlog/${SHELF}/issues/21-battery-backup.md`, `backlog/${BENCH}/issues/01-wood.md`]

export const textOf = (one: Invented): string => {
  const fields = [one.id === null ? null : `ID: ${one.id}`, one.status === null ? null : `Status: ${one.status}`, "Type: task", `Created: ${one.created}`, one.landed === null ? null : `Landed: ${one.landed}`].filter((line) => line !== null)
  const title = one.id === null || one.first === "fields" ? `# ${one.title}` : `# ${one.id} — ${one.title}`
  const body = "## Why\n\nFern asked for it.\n\n## Comments\n\nStatus: done\n"
  return one.first === "fields" ? `${fields.join("\n")}\n\n${title}\n\n${body}` : `${title}\n\n${fields.join("\n")}\n\n${body}`
}

export const readmeText = (paths: readonly string[]): string => `# Backlog\n\n| Ticket | Type | Status |\n| --- | --- | --- |\n${paths.map((path) => `| [A ticket](${path.slice("backlog/".length)}) | task | open |`).join("\n")}\n`

export const blobOf = (text: string): string => {
  const hashed = Bun.hash.wyhash(text).toString(16).padStart(16, "0")
  return `${hashed}${hashed}${hashed}`.slice(0, 40)
}

export type Repository = { readonly head: string; readonly files: ReadonlyMap<string, string>; readonly before: readonly string[] }

export const repositoryOf = (head: string, tickets: readonly Invented[], order: readonly string[]): Repository => ({ head, files: new Map([["backlog/README.md", readmeText(order)], ...tickets.map((one) => [one.path, textOf(one)] as const)]), before: [] })

export const blobAt = (repository: Repository, path: string): string => blobOf(repository.files.get(path) ?? "")

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

export const said = (stdout: string): Output => ({ exit: { kind: "code", code: 0 }, stdout: bytes(stdout), stderr: new Uint8Array() })

export const failedWith = (stderr: string): Output => ({ exit: { kind: "code", code: 128 }, stdout: new Uint8Array(), stderr: bytes(stderr) })

export type Commit = { readonly at: string; readonly message: string }

const seconds = (at: string): number => Date.parse(at) / 1000

export const KEEPER = defineRole({ id: "upkeep", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "upkeep.desk", helpers: [], carries: [], worksIn: { kind: "reading" }, programTools: "all", palette: "role-1", offeredFirst: false })

export const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

export const SHED = "https://github.com/o/shed.git"

export type Row = { readonly id: string; readonly reference: string | null; readonly title: string; readonly end: string; readonly word: string | null; readonly tone: string; readonly group: string; readonly address: string | null }

export type Board = { readonly from: string; readonly groups: readonly { readonly name: string; readonly waits: boolean }[]; readonly items: readonly Row[] }

export const BUILDER = defineRole({ id: "upkeep-builder", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.blank", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-3", offeredFirst: false })

export const REVIEWER = defineRole({ id: "reviewer", tools: ["review.work", "review.post"], listens: [], skills: [], settings: [], secrets: [], board: "board.blank", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-4", offeredFirst: false })

export const REVIEW = defineToolkit({
  id: "review",
  name: "Review",
  settings: [],
  secrets: [],
  tools: {
    work: { says: "The work you were handed to review.", input: {}, onlyReads: true, call: null },
    post: { says: "Posts your review of the work you were handed.", input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" }, onlyReads: false, call: null },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})

export const REPORTER = defineRole({ id: "builder", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.blank", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-2", offeredFirst: false })

const FACTS = ["trouble:", HEARD, ...FACT_PREFIXES]

const factsIn = async (tend: Tend): Promise<Json> => {
  const keys = (await tend.store.keys()).filter((key) => FACTS.some((prefix) => key.startsWith(prefix)))
  return Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await tend.store.get(key)] as const)))
}

const PEEK_SAYS = "Answers what Upkeep keeps, for a test."

const SEED_SAYS = "Keeps a fact as a test seeds it."

const BUILDER_SAYS = "Starts a Builder holding Upkeep's part builder, for a test."

const builderStarted = async (tend: Tend, name: string): Promise<Json> => {
  const started = await tend.startHanded({ role: "upkeep-builder", parent: actsFor(tend.caller), name, brief: "Build the motion sensor.", machine: null, route: null, once: null, from: "brief", reads: { kind: "tip" } }, ["builder"])
  return started.kind === "done" ? (started.done["started"] ?? null) : null
}

export const peeking = {
  ...upkeep,
  tools: {
    ...upkeep.tools,
    peek: { says: PEEK_SAYS, input: {}, onlyReads: true, call: async (tend: Tend) => done("kept", await factsIn(tend)) },
    seed: { says: SEED_SAYS, input: { key: "string", value: "string" } as const, onlyReads: false, call: async (tend: Tend, input: { readonly key: string; readonly value: string }) => done("seeded", (await tend.store.put(input.key, JSON.parse(input.value))).kind) },
    builder: { says: BUILDER_SAYS, input: { name: "string" } as const, onlyReads: false, call: async (tend: Tend, input: { readonly name: string }) => done("builder", await builderStarted(tend, input.name)) },
  },
}

const CALLED: readonly (readonly [string, Json])[] = [
  ["upkeep.next", {}],
  ["upkeep.waiting", {}],
  ["upkeep.ticket", {}],
  ["upkeep.join", {}],
  ["upkeep.ask", {}],
  ["upkeep.drop", {}],
  ["upkeep.first", { ticket: "backlog/shelf-lights/issues/20-motion-sensor.md" }],
  ["upkeep.handIn", { commit: "4444444444444444444444444444444444444444" }],
  ["upkeep.land", {}],
  ["review.post", { verdict: "approve", words: "Fine." }],
]

export const shed = defineToolkit({
  id: "shed",
  name: "Shed",
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  publishes: { calls: { shape: "list", every: 60_000, read: async (tend) => ({ items: await Promise.all(CALLED.map(async ([call, input]) => (await tend.call(call, input)).kind)) }) } },
  base: true,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})

export const ROLES = [KEEPER, REPORTER, BUILDER, REVIEWER] as const

export const plantedWith = (roles: readonly Role[]) => {
  const g: Garden = garden({ toolkits: [peeking, shed, REVIEW], roles: [...roles] })
  const keeper = idOf(g.wear("upkeep"))
  const checkout = `/worktrees/${keeper}`
  g.choose("repository", SHED)
  g.choose("automations", "off")
  g.clone(SHED)
  g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: said("") })
  const serveAt = (where: string, repository: Repository, commits: readonly Commit[]) => {
    const at = (args: readonly string[]) => ["-C", where, ...args]
    const blobs = [...repository.files].map(([path, text]) => ({ path, text, blob: blobOf(text) }))
    g.world.processes.scriptArgs("git", at(["rev-parse"]), { kind: "ends", output: said(`${repository.head}\n`) })
    g.world.processes.scriptArgs("git", at(["ls-tree"]), { kind: "ends", output: said(blobs.map((one) => `100644 blob ${one.blob}\t${one.path}\0`).join("")) })
    g.world.processes.scriptArgs("git", at(["cat-file"]), { kind: "ends", output: said(blobs.map((one) => `${one.blob} blob ${bytes(one.text).length}\n${one.text}\n`).join("")) })
    blobs.forEach((one) => g.world.processes.scriptArgs("git", at(["cat-file", "blob", one.blob]), { kind: "ends", output: said(one.text) }))
    g.world.processes.scriptArgs("git", at(["log", repository.head]), { kind: "ends", output: said(commits.map((one) => `\x1e${seconds(one.at)}\x1f${one.message}\n`).join("")) })
    g.world.processes.scriptArgs("git", at(["log", repository.head, `--since=${KEEPERS_PASS}`]), { kind: "ends", output: said(blobs.filter((one) => !repository.before.includes(one.path)).map((one) => `\n${one.path}\n`).join("")) })
    return new Map(blobs.map((one) => [one.blob, one.path]))
  }
  const serve = (repository: Repository, commits: readonly Commit[]) => serveAt(checkout, repository, commits)
  const ran = () => g.world.processes.ran().filter((one) => one.program === "git" && one.args[0] === "-C").map((one) => one.args.slice(2))
  const fetches = () => g.world.processes.ran().filter((one) => one.program === "git" && one.args[0] === "fetch").length
  const asked = () => g.world.processes.ran().filter((one) => one.args[2] === "cat-file").map((one) => new TextDecoder().decode(one.stdin).trim().split("\n"))
  const board = async (): Promise<Board> => {
    await g.advance(60_000)
    const read = g.reading(keeper, "upkeep.backlog", {})
    if (read === null || read.kind !== "read") throw new Error(`the backlog was not read: ${JSON.stringify(read)}`)
    return read.value as unknown as Board
  }
  const failure = async (): Promise<Json> => {
    await g.advance(60_000)
    return g.reading(keeper, "upkeep.backlog", {}) as unknown as Json
  }
  const reporter = (name: string): Tend => {
    const tendy = idOf(g.wear("builder"))
    const entry = getTendy(g.roster.roster(), tendy)
    if (entry === null) throw new Error("the reporter is not on the roster")
    g.roster.put({ ...entry, name })
    return g.tendOf(tendy)
  }
  const reporterOn = async (name: string, machine: string): Promise<Tend> => {
    const started = await g.press(g.home).start({ name, role: "builder", parent: g.home, brief: "", machine, route: null, once: null, reads: { kind: "tip" }, tells: "nobody" })
    const entry = g.roster.roster().entries.find((one) => started.kind === "done" && String(one.id) === started.done["started"])
    if (entry === undefined) throw new Error(`the reporter was not started: ${JSON.stringify(started)}`)
    return g.tendOf(entry.id)
  }
  const kept = async (): Promise<Json> => {
    const answer = await g.tendOf(keeper).call("upkeep.peek", {})
    return answer.kind === "done" ? (answer.done["kept"] ?? null) : null
  }
  return { g, keeper, checkout, serve, serveAt, ran, fetches, asked, board, failure, reporter, reporterOn, kept }
}

export const planted = () => plantedWith(ROLES)
