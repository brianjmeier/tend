import { describe, expect, test } from "bun:test"

import { defineRole, parseCommitId, type CommitId } from "tend"
import { garden } from "tend/testing"

import { backlogOf, gitFailedWords, NO_CHECKOUT, mainUnreadWords } from "./backlog"
import { boardOf, type Fetch } from "./shown"
import { NO_BUILDS } from "./builds"
import { NO_WORK } from "./work"
import { blobAt, failedWith, idOf, planted, README_ORDER, repositoryOf, said, TICKETS, textOf, type Board, type Commit } from "./fixtures"
import upkeep from "./index"

const HEAD = "0123456789abcdef0123456789abcdef01234567"

const NEXT = "89abcdef0123456789abcdef0123456789abcdef"

const NAMING: readonly Commit[] = [
  { at: "2026-01-05T07:00:00Z", message: "chore(pots): POT-030 is another ticket" },
  { at: "2026-01-05T06:00:00Z", message: "fix(pots): the pots drain through the bottom (POT-03)" },
  { at: "2025-12-30T10:00:00Z", message: "feat(pots): saucers, before POT-04 was filed" },
]

const served = () => {
  const planting = planted()
  planting.serve(repositoryOf(HEAD, TICKETS, README_ORDER), NAMING)
  return planting
}

const inGroup = (board: Board, group: string) => board.items.filter((row) => row.group === group).map((row) => [row.id, row.title, row.word, row.end])

const RAW_ID = /\b[A-Z]{2,}-\d+\b/

describe("upkeep.backlog reads every ticket on origin/main and groups them by who must act next", () => {
  test("the groups come in order, the one that waits on the person first, and the list says what it holds in all", async () => {
    const board = await served().board()
    expect([board.from, board.groups, board.groups.map((group) => board.items.filter((row) => row.group === group.name).length)]).toEqual([
      "main, fetched 1 min ago · 32 tickets · 13 done · 2 dropped",
      [
        { name: "Waits on you", waits: true },
        { name: "Being built", waits: false },
        { name: "Ready", waits: false },
        { name: "Filed", waits: false },
        { name: "Latest done", waits: false },
      ],
      [2, 0, 4, 11, 10],
    ])
  })

  test("Waits on you holds what is the person's to do, in the README's order and then by age", async () => {
    expect(inGroup(await served().board(), "Waits on you")).toEqual([
      ["ticket:MOS-01", "Choose the wood for the bench", "Yours to do", "Moss bench · filed 6 days ago"],
      ["ticket:MOS-02", "Choose the stain for the bench", "Yours to do", "Moss bench · filed 3 days ago"],
    ])
  })

  test("Ready is in the README's order, then the oldest first", async () => {
    expect(inGroup(await served().board(), "Ready").map(([id]) => id)).toEqual(["ticket:SHL-20", "ticket:SHL-21", "ticket:MOS-06", "ticket:MOS-05"])
  })

  test("Filed holds what the keeper must look at: built and not landed, an unknown spelling, no status, and a ticket a commit on main names since it was filed", async () => {
    expect(inGroup(await served().board(), "Filed")).toEqual([
      ["path:backlog/moss-bench/issues/09-notes.md", "Notes on benches seen elsewhere", "Not looked at yet", "Moss bench · filed 21 days ago"],
      ["ticket:MOS-10", "How long the bench should be", "Needs facts first", "Moss bench · filed 18 days ago"],
      ["ticket:MOS-11", "Moss grows on the bench", "Its status cannot be read", "Moss bench · filed 17 days ago"],
      ["ticket:POT-05", "Each pot has a label", "Built, not landed; the keeper settles it", "Fern pots · filed 14 days ago"],
      ["ticket:POT-06", "The pots are glazed inside", "Built, not landed; the keeper settles it", "Fern pots · filed 13 days ago"],
      ["ticket:POT-07", "The pots stack when empty", "Built, not landed; the keeper settles it", "Fern pots · filed 12 days ago"],
      ["ticket:POT-03", "The pots drain through the bottom", "Landed 3 h ago, waits to be confirmed", "Fern pots · filed 8 days ago"],
      ["ticket:MOS-08", "The bench has an armrest", "Not looked at yet", "Moss bench · filed 4 days ago"],
      ["ticket:POT-04", "Each pot sits on a saucer", "Built, not landed; the keeper settles it", "Fern pots · filed 3 days ago"],
      ["ticket:MOS-03", "The bench wobbles on the left", "Not looked at yet", "Moss bench · filed 2 days ago"],
      ["ticket:MOS-04", "The bench gets a cushion", "Not looked at yet", "Moss bench · filed yesterday"],
    ])
  })

  test("with the commit this machine's build was made from unknown, a done ticket reads as done whatever its Landed line names, git is asked nothing of it, and Latest done holds the ten newest", async () => {
    const { board, ran } = served()
    const read = await board()
    expect([read.groups.some((group) => group.name.startsWith("Landed")), ran().some((args) => args.includes("--batch-check")), inGroup(read, "Latest done").map(([id, , word]) => [id, word])]).toEqual([
      false,
      false,
      [["ticket:POT-09", null], ["ticket:POT-08", null], ["ticket:SHL-11", null], ["ticket:SHL-10", null], ["ticket:SHL-09", null], ["ticket:SHL-08", null], ["ticket:SHL-07", null], ["ticket:SHL-06", null], ["ticket:SHL-05", null], ["ticket:SHL-04", null]],
    ])
  })

  test("a ticket is a numbered file under a folder's issues, a letter after its number allowed; any other file there, such as a folder's rules for agents, is not listed", async () => {
    const planting = planted()
    const repository = repositoryOf(HEAD, TICKETS, README_ORDER)
    const files = new Map([...repository.files, ["backlog/moss-bench/issues/agent-rules.md", "# Rules for every agent on the bench\n\nRead the plan first.\n"], ["backlog/moss-bench/issues/04a-a-second-coat.md", "# A second coat of oil\n\nStatus: ready-for-agent\nCreated: 2026-01-02\n"]])
    planting.serve({ head: HEAD, files, before: [] }, NAMING)
    const board = await planting.board()
    expect([board.from, board.items.some((row) => row.title.startsWith("Rules for every agent")), board.items.find((row) => row.title === "A second coat of oil")?.group]).toEqual(["main, fetched 1 min ago · 33 tickets · 13 done · 2 dropped", false, "Ready"])
  })

  test("no row draws a ticket's id: it is the row's key alone, nothing stands before a title, and its title is the title alone, from either header format", async () => {
    const board = await served().board()
    const drawn = board.items.flatMap((row) => [row.reference ?? "", row.title, row.word ?? "", row.end])
    expect([drawn.filter((words) => RAW_ID.test(words)), board.items.find((row) => row.id === "ticket:SHL-20")?.title, board.items.find((row) => row.id === "ticket:SHL-21")?.title]).toEqual([[], "A motion sensor wakes the lights", "The lights keep a battery for power cuts"])
    expect(board.items.filter((row) => row.reference !== null)).toEqual([])
  })

  test("it reads origin/main as last fetched, which tickets changed since the keeper's pass, and names commits that change more than the backlog, and runs nothing more before the next read", async () => {
    const { board, ran } = served()
    await board()
    expect(ran().slice(0, 6)).toEqual([
      ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"],
      ["ls-tree", "-r", "-z", HEAD, "--", "backlog"],
      ["cat-file", "--batch"],
      ["log", HEAD, "--since=2026-12-03T08:39:55Z", "--format=", "--name-only", "--", "backlog"],
      ["log", HEAD, "--since=2025-12-22T00:00:00Z", "--format=\x1e%ct\x1f%B", "--", ".", ":(exclude)backlog"],
      ["rev-parse", "--verify", "--quiet", "origin/main^{commit}"],
    ])
  })

  test("a second read with main where it was runs one process and reads no ticket", async () => {
    const { board, ran, asked } = served()
    const first = await board()
    const before = ran().length
    const second = await board()
    expect([ran().slice(before), asked().length, second.items]).toEqual([[["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]], 1, first.items])
  })

  test("reads of main at once, from the keeper and a Builder it started, ask git for main's head once and read the same board", async () => {
    const { g, keeper, checkout, board, ran } = served()
    const first = await board()
    const started = await g.tendOf(keeper).call("upkeep.builder", { name: "Fennel" })
    const entry = g.roster.roster().entries.find((one) => started.kind === "done" && String(one.id) === started.done["builder"])
    if (entry === undefined) throw new Error(`no Builder was started: ${JSON.stringify(started)}`)
    const builder = g.tendOf(entry.id)
    const before = ran().length
    g.world.processes.scriptArgs("git", ["-C", checkout, "rev-parse"], { kind: "runs" })
    const reads = Promise.all([backlogOf(g.tendOf(keeper)), backlogOf(builder), backlogOf(g.tendOf(keeper))])
    for (let turn = 0; turn < 1_000; turn += 1) await Promise.resolve()
    const asked = ran().slice(before)
    g.world.processes.scriptArgs("git", ["-C", checkout, "rev-parse"], { kind: "ends", output: said(`${HEAD}\n`) })
    const read = await reads
    expect([asked, read.map((one) => JSON.stringify(Reflect.get(Object(one), "items")))]).toEqual([[["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]], Array.from({ length: 3 }, () => JSON.stringify(first.items))])
  })

  test("a read waiting on another call's ask for main's head still reads main when that call is cancelled", async () => {
    const { g, keeper, checkout, board } = served()
    const first = await board()
    const cancelling = new AbortController()
    g.world.processes.scriptArgs("git", ["-C", checkout, "rev-parse"], { kind: "runs" })
    const cancelled = backlogOf({ ...g.tendOf(keeper), signal: cancelling.signal }).then(() => "read", () => "cancelled")
    for (let turn = 0; turn < 1_000; turn += 1) await Promise.resolve()
    const waiting = backlogOf(g.tendOf(keeper)).then((one) => JSON.stringify(Reflect.get(Object(one), "items")), (error: unknown) => String(error))
    for (let turn = 0; turn < 1_000; turn += 1) await Promise.resolve()
    cancelling.abort(new Error("the call was cancelled"))
    for (let turn = 0; turn < 1_000; turn += 1) await Promise.resolve()
    g.world.processes.scriptArgs("git", ["-C", checkout, "rev-parse"], { kind: "ends", output: said(`${HEAD}\n`) })
    expect([await cancelled, await waiting]).toEqual(["cancelled", JSON.stringify(first.items)])
  })

  test("the parsed headers survive a restart: after it, main moving with one ticket changed reads that ticket alone", async () => {
    const { g, board, serve, asked } = served()
    await board()
    g.restart()
    const changed = TICKETS.map((one) => (one.id === "MOS-03" ? { ...one, status: "ready-for-agent" } : one))
    const blobs = serve(repositoryOf(NEXT, changed, README_ORDER), NAMING)
    const after = await board()
    const wobble = changed.find((one) => one.id === "MOS-03")!
    expect([asked().at(-1)?.map((blob) => blobs.get(blob)), after.items.find((row) => row.id === "ticket:MOS-03")?.group, textOf(wobble).includes("Status: ready-for-agent")]).toEqual([[wobble.path], "Ready", true])
  })

  test("with Automations off and nobody working, it still reads", async () => {
    const planting = served()
    planting.g.automate(planting.keeper, "off")
    expect((await planting.board()).items.length).toBe(27)
  })

  test("with main not fetched into the checkout the read fails saying so", async () => {
    const { g, checkout, failure } = planted()
    g.world.processes.scriptArgs("git", ["-C", checkout, "rev-parse"], { kind: "ends", output: failedWith("") })
    expect(await failure()).toMatchObject({ kind: "failed", why: mainUnreadWords("git found no such branch") })
  })

  test("a blob cat-file reports missing fails the read of main in words and keeps nothing; a read with it present reads the ticket", async () => {
    const { g, checkout, serve, board, failure } = planted()
    const repository = repositoryOf(HEAD, TICKETS, README_ORDER)
    serve(repository, NAMING)
    const sensor = TICKETS.find((one) => one.id === "SHL-20")!
    const gone = blobAt(repository, sensor.path)
    const batch = [...repository.files].map(([path, text]) => (blobAt(repository, path) === gone ? `${gone} missing\n` : `${blobAt(repository, path)} blob ${new TextEncoder().encode(text).length}\n${text}\n`)).join("")
    g.world.processes.scriptArgs("git", ["-C", checkout, "cat-file"], { kind: "ends", output: said(batch) })
    const failed = await failure()
    serve(repository, NAMING)
    const row = (await board()).items.find((one) => one.title === sensor.title)
    expect(failed).toMatchObject({ kind: "failed", why: gitFailedWords("cat-file", `${gone} missing`) })
    expect(row?.group).toBe("Ready")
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
    expect(board.items.find((row) => row.id === "ticket:MOS-01")?.address).toBe(`https://github.com/o/shed/blob/${HEAD}/backlog/moss-bench/issues/01-wood.md`)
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

const HANDLES_LANDED = "aaaa1111bbbb2222cccc3333dddd4444eeee5555"

const RIMS_LANDED = "ffff6666aaaa7777bbbb8888cccc9999dddd0000"

const commitOf = (spelled: string): CommitId => {
  const commit = parseCommitId(spelled)
  if (typeof commit !== "string") throw new Error(`${spelled} is no commit`)
  return commit
}

const BUILT_BEFORE = commitOf("3333333333333333333333333333333333333333")

const BUILT_AFTER = commitOf("4444444444444444444444444444444444444444")

const landedAt = (planting: ReturnType<typeof planted>, known: string, notInBuild: string) => {
  planting.g.world.processes.scriptArgs("git", ["-C", planting.checkout, "cat-file", "--batch-check"], { kind: "ends", output: said(known) })
  planting.g.world.processes.scriptArgs("git", ["-C", planting.checkout, "log", "--format=%H\x1f%ct"], { kind: "ends", output: said(notInBuild) })
}

const LANDED_GROUP = "Landed, not in your build"

describe("a done ticket reads done once the build this machine runs carries its Landed commit", () => {
  test("a done ticket whose Landed commit the build's commit does not hold reads under Landed, not in your build, with when it landed; the other reads done", async () => {
    const planting = served()
    planting.g.built({ kind: "commit", commit: BUILT_BEFORE })
    landedAt(planting, `${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`, `${HANDLES_LANDED}\x1f${Date.parse("2026-01-05T06:00:00Z") / 1000}\n`)
    const board = await planting.board()
    const asked = planting.ran().filter((args) => args[0] === "log" && args[1] === "--format=%H\x1f%ct")
    expect([board.groups.map((group) => group.name), inGroup(board, LANDED_GROUP), inGroup(board, "Latest done").map(([id]) => id).slice(0, 2), asked]).toEqual([
      ["Waits on you", "Being built", "Ready", "Filed", LANDED_GROUP, "Latest done"],
      [["ticket:POT-08", "The big pots have handles", "Landed 3 h ago", "Fern pots · filed 10 days ago"]],
      ["ticket:POT-09", "ticket:SHL-11"],
      [["log", "--format=%H\x1f%ct", `^${BUILT_BEFORE}`, HANDLES_LANDED, RIMS_LANDED, "--"]],
    ])
  })

  test("once the build this machine runs is made from a commit holding it, the ticket reads done and the group is not shown", async () => {
    const planting = served()
    planting.g.built({ kind: "commit", commit: BUILT_BEFORE })
    landedAt(planting, `${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`, `${HANDLES_LANDED}\x1f${Date.parse("2026-01-05T06:00:00Z") / 1000}\n`)
    const before = await planting.board()
    planting.g.built({ kind: "commit", commit: BUILT_AFTER })
    landedAt(planting, `${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`, "")
    const after = await planting.board()
    expect([inGroup(before, LANDED_GROUP).map(([id]) => id), after.groups.some((group) => group.name === LANDED_GROUP), inGroup(after, "Latest done").map(([id]) => id).slice(0, 2), after.from]).toEqual([
      ["ticket:POT-08"],
      false,
      ["ticket:POT-09", "ticket:POT-08"],
      "main, fetched 2 min ago · 32 tickets · 13 done · 2 dropped",
    ])
  })

  test("a Landed commit git does not know in the garden's clone, or a build commit git cannot read, leaves the ticket reading done", async () => {
    const missing = served()
    missing.g.built({ kind: "commit", commit: BUILT_BEFORE })
    landedAt(missing, `${HANDLES_LANDED} missing\n${RIMS_LANDED} missing\n`, `${HANDLES_LANDED}\x1f1\n`)
    const unknownBuild = served()
    unknownBuild.g.built({ kind: "commit", commit: BUILT_BEFORE })
    landedAt(unknownBuild, `${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`, "")
    unknownBuild.g.world.processes.scriptArgs("git", ["-C", unknownBuild.checkout, "log", "--format=%H\x1f%ct"], { kind: "ends", output: failedWith(`fatal: bad revision '^${BUILT_BEFORE}'`) })
    const boards = [await missing.board(), await unknownBuild.board()]
    expect(boards.map((board) => [board.groups.some((group) => group.name === LANDED_GROUP), inGroup(board, "Latest done").map(([id]) => id).slice(0, 2)])).toEqual([
      [false, ["ticket:POT-09", "ticket:POT-08"]],
      [false, ["ticket:POT-09", "ticket:POT-08"]],
    ])
  })

  test("a second read with main and the build where they were asks git nothing of the landings", async () => {
    const planting = served()
    planting.g.built({ kind: "commit", commit: BUILT_BEFORE })
    landedAt(planting, `${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`, `${HANDLES_LANDED}\x1f1\n`)
    await planting.board()
    const before = planting.ran().length
    await planting.board()
    expect(planting.ran().slice(before)).toEqual([["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]])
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
      "main, fetched 1 min ago · 32 tickets · 13 done · 2 dropped",
      "main, fetched 3 min ago · 32 tickets · 13 done · 2 dropped",
      1,
      "main, fetched just now · 32 tickets · 13 done · 2 dropped",
      2,
    ])
  })

  test("a fetch that fails keeps the rows and says so, with the age of what is shown", async () => {
    const { g, board } = served()
    const first = await board()
    g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: failedWith("fatal: could not read from remote repository") })
    await g.advance(3 * 60_000)
    const failed = await board()
    expect([failed.from, failed.items]).toEqual(["main could not be fetched; shown as fetched 5 min ago · 32 tickets · 13 done · 2 dropped", first.items])
  })

  test("a fetch that has never worked says why in Tend's own words, and claims no age for what is shown", async () => {
    const planting = served()
    planting.g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: failedWith("fatal: unable to access") })
    expect((await planting.board()).from).toBe("main could not be fetched: the repository's remote could not be reached · 32 tickets · 13 done · 2 dropped")
  })

  test("a garden with no repository says it is not fetched and why, and still lists what its checkout holds", async () => {
    const planting = served()
    planting.g.choose("repository", null)
    expect((await planting.board()).from).toBe("main, not fetched: this garden has no repository to fetch: the person chooses one on its board · 32 tickets · 13 done · 2 dropped")
  })

  test("the head's words follow the kind of answer: fetched, failed with or without a good fetch before, fetched on another machine, or refused", () => {
    const now = Date.parse("2026-01-05T09:00:00Z")
    const head = (fetch: Fetch) => (boardOf([], () => "not open", () => NO_WORK, NO_BUILDS, now, () => null, fetch) as { readonly from: string }).from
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

describe("upkeep.backlog asks again whenever its last answer did not fetch", () => {
  test("a clock stepped back an hour reads what is kept as stale and asks again on its next read", async () => {
    const { g, board, fetches } = served()
    await board()
    g.clock.stepWall(-3_600_000)
    await board()
    expect(fetches()).toBe(2)
  })

  test("an answer that did not fetch is shown, and the next read asks again, leaving how often git runs to the daemon", async () => {
    const { g, board, fetches } = served()
    g.world.processes.scriptArgs("git", ["fetch"], { kind: "ends", output: failedWith("fatal: unable to access") })
    const first = (await board()).from
    const second = (await board()).from
    expect([first.split(" · ")[0], second.split(" · ")[0], fetches() > 1]).toEqual(["main could not be fetched: the repository's remote could not be reached", "main could not be fetched: the repository's remote could not be reached", true])
  })
})

describe("upkeep.backlog keeps to what it can tell apart", () => {
  test("a commit naming an id that two tickets carry marks neither as landed", async () => {
    const planting = planted()
    const pot = TICKETS.find((one) => one.id === "POT-03")
    if (pot === undefined) throw new Error("the fixture has no POT-03")
    const twin = { ...pot, path: "backlog/moss-bench/issues/08-drain.md", title: "The bench drains too" }
    planting.serve(repositoryOf(HEAD, [...TICKETS, twin], README_ORDER), NAMING)
    const board = await planting.board()
    expect([pot.title, twin.title].map((title) => board.items.find((row) => row.title === title)).map((row) => [row?.id, row?.word])).toEqual([
      [`path:${pot.path}`, "Built, not landed; the keeper settles it"],
      [`path:${twin.path}`, "Built, not landed; the keeper settles it"],
    ])
  })

  test("a ticket whose id is spelled as another ticket's path keeps a row of its own", async () => {
    const planting = planted()
    const wood = TICKETS.find((one) => one.id === "MOS-01")
    if (wood === undefined) throw new Error("the fixture has no MOS-01")
    const mimic = { ...wood, path: "backlog/moss-bench/issues/10-mimic.md", id: "backlog/moss-bench/issues/11-plain.md", title: "An id spelled as a path" }
    const plain = { ...wood, path: "backlog/moss-bench/issues/11-plain.md", id: null, title: "A ticket with no id" }
    planting.serve(repositoryOf(HEAD, [...TICKETS, mimic, plain], README_ORDER), NAMING)
    const board = await planting.board()
    expect(new Set(board.items.map((row) => row.id)).size).toBe(board.items.length)
  })

  test("a row's address encodes each part of the ticket's path", async () => {
    const planting = planted()
    const odd = { ...TICKETS[0]!, path: "backlog/moss-bench/issues/09-50%-oil#2.md", id: "MOS-09", status: "ready-for-agent", title: "Half the oil, twice" }
    planting.serve(repositoryOf(HEAD, [...TICKETS, odd], README_ORDER), NAMING)
    const board = await planting.board()
    expect(board.items.find((row) => row.title === odd.title)?.address).toBe(`https://github.com/o/shed/blob/${HEAD}/backlog/moss-bench/issues/09-50%25-oil%232.md`)
  })
})
