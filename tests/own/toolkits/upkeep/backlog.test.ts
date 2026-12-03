import { describe, expect, test } from "bun:test"

import { defineRole } from "tend"
import { garden } from "tend/testing"

import { NO_CHECKOUT, mainUnreadWords } from "./backlog"
import { boardOf, type Fetch } from "./shown"
import { failedWith, idOf, LANDED_AFTER, LANDED_BEFORE, planted, README_ORDER, repositoryOf, TICKETS, textOf, type Board, type Commit } from "./fixtures"
import upkeep from "./index"

const HEAD = "0123456789abcdef0123456789abcdef01234567"

const NEXT = "89abcdef0123456789abcdef0123456789abcdef"

const NAMING: readonly Commit[] = [
  { at: "2026-01-05T07:00:00Z", message: "chore(pots): POT-030 is another ticket" },
  { at: "2026-01-05T06:00:00Z", message: "fix(pots): the pots drain through the bottom (POT-03)" },
  { at: "2025-12-30T10:00:00Z", message: "feat(pots): saucers, before POT-04 was filed" },
]

const AFTER_THE_BUILD: readonly Commit[] = [{ at: "2026-01-04T09:00:00Z", message: LANDED_AFTER }]

const served = () => {
  const planting = planted()
  planting.serve(repositoryOf(HEAD, TICKETS, README_ORDER), NAMING, AFTER_THE_BUILD)
  return planting
}

const inGroup = (board: Board, group: string) => board.items.filter((row) => row.group === group).map((row) => [row.id, row.title, row.word, row.end])

const RAW_ID = /\b[A-Z]{2,}-\d+\b/

describe("upkeep.backlog reads every ticket on origin/main and groups them by who must act next", () => {
  test("the groups come in order, the one that waits on the person first, and the list says what it holds in all", async () => {
    const board = await served().board()
    expect([board.from, board.groups, board.groups.map((group) => board.items.filter((row) => row.group === group.name).length)]).toEqual([
      "main, fetched 1 min ago · 32 tickets · 12 done · 2 dropped",
      [
        { name: "Waits on you", waits: true },
        { name: "Being built", waits: false },
        { name: "Ready", waits: false },
        { name: "Filed", waits: false },
        { name: "Landed, not in your build", waits: false },
        { name: "Latest done", waits: false },
      ],
      [2, 0, 4, 11, 1, 10],
    ])
  })

  test("Waits on you holds what is the person's to do, in the README's order and then by age", async () => {
    expect(inGroup(await served().board(), "Waits on you")).toEqual([
      ["Moss bench 1", "Choose the wood for the bench", "Yours to do", "filed 6 days ago"],
      ["Moss bench 2", "Choose the stain for the bench", "Yours to do", "filed 3 days ago"],
    ])
  })

  test("Ready is in the README's order, then the oldest first, whatever words follow its status in brackets", async () => {
    expect(inGroup(await served().board(), "Ready").map(([id]) => id)).toEqual(["Shelf lights 20", "Shelf lights 21", "Moss bench 6", "Moss bench 5"])
  })

  test("Filed holds what the keeper must look at: built and not landed, an unknown spelling, no status, and a ticket a commit on main names since it was filed", async () => {
    expect(inGroup(await served().board(), "Filed")).toEqual([
      ["Moss bench 9", "Notes on benches seen elsewhere", "Not looked at yet", "filed 21 days ago"],
      ["Moss bench 10", "How long the bench should be", "Needs facts first", "filed 18 days ago"],
      ["Moss bench 11", "Moss grows on the bench", "Its status cannot be read", "filed 17 days ago"],
      ["Fern pots 5", "Each pot has a label", "Built, not landed; the keeper settles it", "filed 14 days ago"],
      ["Fern pots 6", "The pots are glazed inside", "Built, not landed; the keeper settles it", "filed 13 days ago"],
      ["Fern pots 7", "The pots stack when empty", "Built, not landed; the keeper settles it", "filed 12 days ago"],
      ["Fern pots 3", "The pots drain through the bottom", "Landed 3 h ago, waits to be confirmed", "filed 8 days ago"],
      ["Moss bench 8", "The bench has an armrest", "Not looked at yet", "filed 4 days ago"],
      ["Fern pots 4", "Each pot sits on a saucer", "Built, not landed; the keeper settles it", "filed 3 days ago"],
      ["Moss bench 3", "The bench wobbles on the left", "Not looked at yet", "filed 2 days ago"],
      ["Moss bench 4", "The bench gets a cushion", "Not looked at yet", "filed yesterday"],
    ])
  })

  test("a done ticket whose Landed commit the build's tag lacks shows under Landed with the commit's age; one the build holds is done", async () => {
    const board = await served().board()
    expect([inGroup(board, "Landed, not in your build"), inGroup(board, "Latest done").map(([id]) => id)]).toEqual([
      [["Fern pots 8", "The big pots have handles", "Landed yesterday", "filed 10 days ago"]],
      ["Fern pots 9", "Shelf lights 11", "Shelf lights 10", "Shelf lights 9", "Shelf lights 8", "Shelf lights 7", "Shelf lights 6", "Shelf lights 5", "Shelf lights 4", "Shelf lights 3"],
    ])
  })

  test("a ticket is a numbered file under a folder's issues, a letter after its number allowed; any other file there, such as a folder's rules for agents, is not listed", async () => {
    const planting = planted()
    const repository = repositoryOf(HEAD, TICKETS, README_ORDER)
    const files = new Map([...repository.files, ["backlog/moss-bench/issues/agent-rules.md", "# Rules for every agent on the bench\n\nRead the plan first.\n"], ["backlog/moss-bench/issues/04a-a-second-coat.md", "# A second coat of oil\n\nStatus: ready-for-agent\nCreated: 2026-01-02\n"]])
    planting.serve({ head: HEAD, files }, NAMING, AFTER_THE_BUILD)
    const board = await planting.board()
    expect([board.from, board.items.some((row) => row.title.startsWith("Rules for every agent")), board.items.find((row) => row.title === "A second coat of oil")?.group]).toEqual(["main, fetched 1 min ago · 33 tickets · 12 done · 2 dropped", false, "Ready"])
  })

  test("no row draws a ticket's id, and its title is the title alone, from either header format", async () => {
    const board = await served().board()
    const drawn = board.items.flatMap((row) => [row.id, row.title, row.word ?? "", row.end])
    expect([drawn.filter((words) => RAW_ID.test(words)), board.items.find((row) => row.id === "Shelf lights 20")?.title, board.items.find((row) => row.id === "Shelf lights 21")?.title]).toEqual([[], "A motion sensor wakes the lights", "The lights keep a battery for power cuts"])
  })

  test("it reads origin/main as last fetched, names commits that change more than the backlog, and asks the build's tag which landings it holds", async () => {
    const { board, ran } = served()
    await board()
    expect(ran().slice(0, 6)).toEqual([
      ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"],
      ["ls-tree", "-r", "-z", HEAD, "--", "backlog"],
      ["cat-file", "--batch"],
      ["log", HEAD, "--since=2025-12-22T00:00:00Z", "--format=\x1e%ct\x1f%B", "--", ".", ":(exclude)backlog"],
      ["cat-file", "--batch-check"],
      ["log", "--format=%H\x1f%ct", LANDED_AFTER, LANDED_BEFORE, "^vgarden.1", "--"],
    ])
  })

  test("a second read with main where it was runs one process and reads no ticket", async () => {
    const { board, ran, asked } = served()
    const first = await board()
    const before = ran().length
    const second = await board()
    expect([ran().slice(before), asked().length, second.items]).toEqual([[["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]], 1, first.items])
  })

  test("the parsed headers survive a restart: after it, main moving with one ticket changed reads that ticket alone", async () => {
    const { g, board, serve, asked } = served()
    await board()
    g.restart()
    const changed = TICKETS.map((one) => (one.id === "MOS-03" ? { ...one, status: "ready-for-agent" } : one))
    const blobs = serve(repositoryOf(NEXT, changed, README_ORDER), NAMING, AFTER_THE_BUILD)
    const after = await board()
    const wobble = changed.find((one) => one.id === "MOS-03")!
    expect([asked().at(-1)?.map((blob) => blobs.get(blob)), after.items.find((row) => row.id === "Moss bench 3")?.group, textOf(wobble).includes("Status: ready-for-agent")]).toEqual([[wobble.path], "Ready", true])
  })

  test("with Automations off and nobody working, it still reads", async () => {
    const planting = served()
    planting.g.automate(planting.keeper, "off")
    expect((await planting.board()).items.length).toBe(28)
  })

  test("with main not fetched into the checkout the read fails saying so", async () => {
    const { g, checkout, failure } = planted()
    g.world.processes.scriptArgs("git", ["-C", checkout, "rev-parse"], { kind: "ends", output: failedWith("") })
    expect(await failure()).toMatchObject({ kind: "failed", why: mainUnreadWords("git found no such branch") })
  })

  test("a garden with no checkout says it cannot read the backlog", async () => {
    const g = garden({ toolkits: [upkeep], roles: [defineRole({ id: "keeper", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "upkeep.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })] })
    const keeper = idOf(g.wear("keeper"))
    await g.advance(60_000)
    expect(g.reading(keeper, "upkeep.backlog", {})).toMatchObject({ kind: "failed", why: NO_CHECKOUT })
  })

  test("a row opens its ticket's text on GitHub at the commit shown, built from the repository's owner and name alone", async () => {
    const planting = served()
    planting.g.choose("repository", "https://fern@github.com/o/shed.git")
    const board = await planting.board()
    expect(board.items.find((row) => row.id === "Moss bench 1")?.address).toBe(`https://github.com/o/shed/blob/${HEAD}/backlog/moss-bench/issues/01-wood.md`)
  })

  test("a repository chosen as a folder, or as an address holding a token, gives no address, and nothing is read from git's remote", async () => {
    const folder = served()
    folder.g.choose("repository", "/home/fern/shed")
    const local = await folder.board()
    const token = served()
    token.g.choose("repository", "https://x-access-token:s3cret@github.com/o/shed.git")
    const held = await token.board()
    const ran = [...folder.ran(), ...token.ran()]
    expect([local.items.every((row) => row.address === null), held.items.every((row) => row.address === null), JSON.stringify(held).includes("s3cret"), ran.some((args) => args.includes("remote") || args.includes("config"))]).toEqual([true, true, false, false])
  })
})

describe("upkeep.backlog fetches main every 5 minutes through the daemon and says how old what it shows is", () => {
  test("the head says when main was fetched; reads in between fetch nothing, and one 5 minutes on fetches again", async () => {
    const { g, board, fetches } = served()
    const first = (await board()).from
    await g.advance(60_000)
    const later = (await board()).from
    const between = fetches()
    await g.advance(60_000)
    const again = (await board()).from
    expect([first, later, between, again, fetches()]).toEqual([
      "main, fetched 1 min ago · 32 tickets · 12 done · 2 dropped",
      "main, fetched 3 min ago · 32 tickets · 12 done · 2 dropped",
      1,
      "main, fetched just now · 32 tickets · 12 done · 2 dropped",
      2,
    ])
  })

  test("a fetch that fails keeps the rows and says so, with the age of what is shown", async () => {
    const { g, board } = served()
    const first = await board()
    g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: failedWith("fatal: could not read from remote repository") })
    await g.advance(3 * 60_000)
    const failed = await board()
    expect([failed.from, failed.items]).toEqual(["main could not be fetched; shown as fetched 5 min ago · 32 tickets · 12 done · 2 dropped", first.items])
  })

  test("a fetch that has never worked says why in Tend's own words, and claims no age for what is shown", async () => {
    const planting = served()
    planting.g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: failedWith("fatal: unable to access") })
    expect((await planting.board()).from).toBe("main could not be fetched: the repository's remote could not be reached · 32 tickets · 12 done · 2 dropped")
  })

  test("a garden with no repository says it is not fetched and why, and still lists what its checkout holds", async () => {
    const planting = served()
    planting.g.choose("repository", null)
    expect((await planting.board()).from).toBe("main, not fetched: this garden has no repository to fetch: the person chooses one on its board · 32 tickets · 12 done · 2 dropped")
  })

  test("the head's words follow the kind of answer: fetched, failed with or without a good fetch before, fetched on another machine, or refused", () => {
    const now = Date.parse("2026-01-05T09:00:00Z")
    const head = (fetch: Fetch) => (boardOf([], now, () => null, fetch) as { readonly from: string }).from
    expect([
      head({ kind: "fetched", good: now - 3 * 60_000, why: null }),
      head({ kind: "not fetched", good: now - 7 * 60_000, why: "the repository's remote could not be reached" }),
      head({ kind: "not fetched", good: null, why: "the repository's remote could not be reached" }),
      head({ kind: "elsewhere", good: null, why: "this garden stands on dev-moss, so its repository is fetched there, not here" }),
      head({ kind: "refused", good: null, why: "this garden has no repository to fetch: the person chooses one on its board" }),
    ]).toEqual([
      "main, fetched 3 min ago · 0 tickets · 0 done · 0 dropped",
      "main could not be fetched; shown as fetched 7 min ago · 0 tickets · 0 done · 0 dropped",
      "main could not be fetched: the repository's remote could not be reached · 0 tickets · 0 done · 0 dropped",
      "main, not fetched here: this garden stands on dev-moss, so its repository is fetched there, not here · 0 tickets · 0 done · 0 dropped",
      "main, not fetched: this garden has no repository to fetch: the person chooses one on its board · 0 tickets · 0 done · 0 dropped",
    ])
  })

  test("git's own words about a failed fetch are never shown, as they can name the remote's stored address", async () => {
    const planting = served()
    planting.g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: failedWith("fatal: unable to access 'https://x-access-token:s3cret@github.com/o/shed.git/'") })
    expect(JSON.stringify(await planting.board()).includes("s3cret")).toBe(false)
  })
})

describe("upkeep.backlog keeps to what it can tell apart", () => {
  test("a commit naming an id that two tickets carry marks neither as landed", async () => {
    const planting = planted()
    const pot = TICKETS.find((one) => one.id === "POT-03")
    if (pot === undefined) throw new Error("the fixture has no POT-03")
    const twin = { ...pot, path: "backlog/moss-bench/issues/08-drain.md", title: "The bench drains too" }
    planting.serve(repositoryOf(HEAD, [...TICKETS, twin], README_ORDER), NAMING, AFTER_THE_BUILD)
    const board = await planting.board()
    expect([pot.title, twin.title].map((title) => board.items.find((row) => row.title === title)?.word)).toEqual(["Built, not landed; the keeper settles it", "Built, not landed; the keeper settles it"])
  })

  test("a row's address encodes each part of the ticket's path", async () => {
    const planting = planted()
    const odd = { ...TICKETS[0]!, path: "backlog/moss-bench/issues/09-50%-oil#2.md", id: "MOS-09", status: "ready-for-agent", title: "Half the oil, twice" }
    planting.serve(repositoryOf(HEAD, [...TICKETS, odd], README_ORDER), NAMING, AFTER_THE_BUILD)
    const board = await planting.board()
    expect(board.items.find((row) => row.title === odd.title)?.address).toBe(`https://github.com/o/shed/blob/${HEAD}/backlog/moss-bench/issues/09-50%25-oil%232.md`)
  })
})
