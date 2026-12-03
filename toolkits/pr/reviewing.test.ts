import { describe, expect, test } from "bun:test"
import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import gardener from "../../roles/gardener/index"
import reviewer from "../../roles/reviewer/index"
import gardenToolkit from "../garden/index"
import messagesToolkit from "../messages/index"
import github from "../github/index"
import { answer, detail, detailOf, head, kindOf, ok, pull, signedIn, why } from "../github/fixtures"
import review from "../review/index"
import { ONE, planted as plantedPr, REST, reviewWords, supervisedBy, writesSent } from "./fixtures"
import pr from "./index"
import { HEAD_MOVED, notThisGarden, REVIEW_BRIEF, unchosenWords } from "./reviewing"

const LEAD = defineRole({ id: "lead", tools: ["pr.startReviewer"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const FILES = `${REST}/pulls/1/files?per_page=100&page=1`

const REVIEWS = `${REST}/pulls/1/reviews`

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const startedOf = (answered: Answer): TendyId => {
  if (answered.kind !== "done") throw new Error(`not started: ${JSON.stringify(answered)}`)
  return String(answered.done["started"]) as TendyId
}

const posts = (g: ReturnType<typeof garden>) => writesSent(g).filter((one) => one.method === "POST")

const OWN_PULL = "posted as a comment that says the verdict, because GitHub takes no verdict on one's own pull request and this one was opened by the account Tend signs in with"

const openedBy =(author: string, viewer: string) => detailOf({ ...pull(1, 1), author: { __typename: "User", login: author } }, { login: viewer })

const toldOf = (answered: Answer): readonly (Json | undefined)[] => (answered.kind === "done" ? [answered.done["reviewed"], answered.done["why"] ?? null] : [answered.kind, null])

const sentOf = (g: ReturnType<typeof garden>) =>
  posts(g).map((one) => {
    const body = one.body as { readonly event: string; readonly body: string; readonly commit_id: string }
    return [one.method, one.url, body.event, body.commit_id, ...body.body.split("\n\n").slice(0, 2)]
  })

const shown = async (g: ReturnType<typeof garden>, as: Tend, version: number): Promise<Answer> => {
  answer(g.world.http, detail(1, version))
  g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
  return as.call("review.work", {})
}

const gitRemote = (url: string) => ({ kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode(`${url}\n`), stderr: new Uint8Array() } }) as const

const planted = () => {
  const g = garden({ toolkits: [gardenToolkit, github, pr, review], roles: [LEAD, reviewer] })
  signedIn(g.world.processes, "t0ken")
  return g
}

const SHED = "https://github.com/o/shed.git"

const SHED_PULL = { owner: "o", repo: "shed", number: 4 }

const refusal = (answered: Answer): string => (answered.kind === "refused" ? `${answered.refusal.kind.kind}: ${answered.refusal.why}` : answered.kind)

const onPull = async () => {
  const g = planted()
  g.choose("repository", "https://github.com/o/r.git")
  const lead = g.wear("lead")
  const started = await lead.call("pr.startReviewer", ONE)
  const id = startedOf(started)
  const entry = () => g.roster.roster().entries.find((one) => one.id === id)!
  return { g, lead, id, entry, as: g.tendOf(id) }
}

describe("a Reviewer started on a pull request, holding the pr toolkit's reviewer part", () => {
  test("pr.startReviewer starts one Reviewer inside the caller's garden, briefed to review what it is handed, and listed review.work and review.post", async () => {
    const { g, lead, entry } = await onPull()
    const calls = g.holds(entry()).tools.map((one): string => one.call)
    expect([entry().role, entry().parent, g.record().starts.map((one) => one.brief), calls.includes("review.work"), calls.includes("review.post")]).toEqual(["reviewer", idOf(lead), [REVIEW_BRIEF], true, true] as never)
  })

  test("pr.startReviewer starts a Reviewer only on a pull request of this garden's repository, the one chosen for the garden, as an address or a checkout whose origin it reads; any other, or none chosen, is refused in words and starts nothing", async () => {
    const unchosen = planted()
    const none = await unchosen.wear("lead").call("pr.startReviewer", ONE)
    const byAddress = planted()
    byAddress.choose("repository", "git@github.com:o/r.git")
    const lead = byAddress.wear("lead")
    const elsewhere = await lead.call("pr.startReviewer", { owner: "x", repo: "r", number: 1 })
    const mine = await lead.call("pr.startReviewer", { owner: "O", repo: "R", number: 1 })
    const byFolder = planted()
    byFolder.choose("repository", "/work/shelf")
    byFolder.world.processes.scriptArgs("git", ["-C", "/work/shelf", "remote", "get-url", "origin"], gitRemote("https://github.com/o/shelf"))
    const folderLead = byFolder.wear("lead")
    const folderElsewhere = await folderLead.call("pr.startReviewer", ONE)
    const folderMine = await folderLead.call("pr.startReviewer", { owner: "o", repo: "shelf", number: 3 })
    expect([refusal(none), refusal(elsewhere), mine.kind, refusal(folderElsewhere), folderMine.kind, [unchosen, byAddress, byFolder].map((one) => one.record().starts.length)]).toEqual([
      `invalid: ${unchosenWords(false)}`,
      `denied: ${notThisGarden("x/r", "o/r")}`,
      "done",
      `denied: ${notThisGarden("o/r", "o/shelf")}`,
      "done",
      [0, 1, 1],
    ] as never)
  })

  test("a garden given its own repository by garden.chooseRepository, garden own, with none in Home, starts a Reviewer on a pull request of that repository, inside the garden", async () => {
    const g = planted()
    g.clone(SHED)
    const lead = g.wear("lead")
    const chose = await lead.call("garden.chooseRepository", { garden: "own", repository: SHED })
    const started = await lead.call("pr.startReviewer", SHED_PULL)
    const entry = g.roster.roster().entries.find((one) => started.kind === "done" && one.id === started.done["started"])
    expect([chose.kind, refusal(started), entry?.role, entry?.parent]).toEqual(["done", "done", "reviewer", idOf(lead)] as never)
  })

  test("a garden given its own repository while Home works in another starts a Reviewer on a pull request of its own, and refuses one of Home's naming its own", async () => {
    const g = planted()
    g.choose("repository", "https://github.com/o/r.git")
    g.clone(SHED)
    const lead = g.wear("lead")
    await lead.call("garden.chooseRepository", { garden: "own", repository: SHED })
    const own = await lead.call("pr.startReviewer", SHED_PULL)
    const homes = await lead.call("pr.startReviewer", ONE)
    expect([refusal(own), refusal(homes), g.record().starts.length]).toEqual(["done", `denied: ${notThisGarden("o/r", "o/shed")}`, 1] as never)
  })

  test("Home's Tendy, with no repository chosen for Home, is refused in the words that send it to start a garden inside Home and choose for it, and starts nothing", async () => {
    const g = garden({ toolkits: [gardenToolkit, messagesToolkit, github, pr, review], roles: [gardener, reviewer] })
    signedIn(g.world.processes, "t0ken")
    const started = await g.tendOf(g.home).call("pr.startReviewer", SHED_PULL)
    expect([refusal(started), g.record().starts.length]).toEqual([`invalid: ${unchosenWords(true)}`, 0] as never)
  })

  test("a Reviewer refused for want of a repository tells the Tendy the tool that chooses one and what to pass, and in Home that Home's is the person's and where to start it instead", () => {
    expect([unchosenWords(false), unchosenWords(true)]).toEqual([
      'This garden has no repository chosen, so a Reviewer has none whose pull requests it reviews: choose one with garden.chooseRepository, garden "own" and a repository garden.repositories lists as held, then start the Reviewer again',
      "Home has no repository chosen, so a Reviewer has none whose pull requests it reviews: Home's is the person's to choose, so start a garden inside Home for the reviews, choose its repository with garden.chooseRepository, naming that garden, and start the Reviewer there",
    ])
  })

  test("review.work answers the pull request's facts and the first page of its diff, read from GitHub now", async () => {
    const { g, as } = await onPull()
    answer(g.world.http, detail(1, 1))
    g.world.http.respond("GET", FILES, ok([{ filename: "src/kettle.ts", status: "modified", additions: 1, deletions: 1, changes: 2, patch: "@@ -1 +1 @@\n-cold\n+hot\n" }]))
    const read = await as.call("review.work", {})
    const done = read.kind === "done" ? (read.done as { readonly [field: string]: Json }) : {}
    expect([read.kind, done["pull"], (done["facts"] as { readonly number: number } | undefined)?.number, ((done["diff"] as { readonly files: readonly { readonly path: string }[] } | undefined)?.files ?? []).map((one) => one.path)]).toEqual(["done", ONE, 1, ["src/kettle.ts"]] as never)
  })

  test("review.post words that are only Tendy's opening are refused and nothing is posted (AFTER-220 round 3 read)", async () => {
    const { g, as } = await onPull()
    await shown(g, as, 1)
    answer(g.world.http, detail(1, 1))
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "🌱 Tendy:" })
    expect(asked.kind === "refused" ? asked.refusal.why : asked.kind).toBe("a request-changes review needs a body or line comments saying what to change")
    expect(posts(g)).toEqual([])
  })

  test("review.post words that open as Tendy already are posted under one opening (AFTER-220 review)", async () => {
    const { g, as } = await onPull()
    await shown(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "https://github.com/o/r/pull/1#pullrequestreview-40" }))
    answer(g.world.http, detail(1, 1))
    await as.call("review.post", { verdict: "approve", words: "🌱 Tendy here. abc1234: ran the kettle tests." })
    const body = String((posts(g)[0]?.body as { readonly body: string }).body)
    expect(body.split("\n\n").slice(0, 2)).toEqual([`🌱 Tendy read \`${head(1, 1).slice(0, 7)}\` and approves.`, "abc1234: ran the kettle tests."])
  })

  test("review.post on a pull request another account opened posts approve as an approval and ask for changes as a request for changes, each pinned to the head the Reviewer read: its first line says in Tendy's words the commit it read and the verdict, then its words; the answer names the verdict posted; it starts no Tendy and changes no role", async () => {
    const { g, entry, as } = await onPull()
    await shown(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "https://github.com/o/r/pull/1#pullrequestreview-40" }))
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: "https://github.com/o/r/pull/1#pullrequestreview-41" }))
    answer(g.world.http, openedBy("robin", "olive"))
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    answer(g.world.http, openedBy("robin", "olive"))
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    expect([toldOf(approved), toldOf(asked), sentOf(g), g.record().starts.length, entry().role]).toEqual([
      ["approve", null],
      ["request-changes", null],
      [
        ["POST", REVIEWS, "APPROVE", head(1, 1), `🌱 Tendy read \`${head(1, 1).slice(0, 7)}\` and approves.`, "abc1234: ran the kettle tests."],
        ["POST", REVIEWS, "REQUEST_CHANGES", head(1, 1), `🌱 Tendy read \`${head(1, 1).slice(0, 7)}\` and asks for changes.`, "src/kettle.ts:1 boils dry."],
      ],
      1,
      "reviewer",
    ] as never)
  })

  test("review.post on a pull request the signed-in account opened, its login read in any case, posts either verdict as a comment pinned to the head read that says the verdict, and the answer says why it is a comment", async () => {
    const { g, as } = await onPull()
    await shown(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "u" }))
    g.world.http.respond("POST", REVIEWS, ok({ id: 41, html_url: "u" }))
    answer(g.world.http, openedBy("Olive", "olive"))
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    answer(g.world.http, openedBy("olive", "olive"))
    const asked = await as.call("review.post", { verdict: "ask for changes", words: "src/kettle.ts:1 boils dry." })
    expect([toldOf(approved), toldOf(asked), sentOf(g)]).toEqual([
      ["comment", OWN_PULL],
      ["comment", OWN_PULL],
      [
        ["POST", REVIEWS, "COMMENT", head(1, 1), `🌱 Tendy read \`${head(1, 1).slice(0, 7)}\` and approves.`, "abc1234: ran the kettle tests."],
        ["POST", REVIEWS, "COMMENT", head(1, 1), `🌱 Tendy read \`${head(1, 1).slice(0, 7)}\` and asks for changes.`, "src/kettle.ts:1 boils dry."],
      ],
    ] as never)
  })

  test("review.post when the signed-in login cannot be read posts the verdict itself, as on another account's pull request", async () => {
    const { g, as } = await onPull()
    await shown(g, as, 1)
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "u" }))
    answer(g.world.http, detailOf({ ...pull(1, 1), author: { __typename: "User", login: "olive" } }, null))
    const approved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    expect([toldOf(approved), sentOf(g).map((one) => one[2])]).toEqual([["approve", null], ["APPROVE"]] as never)
  })

  test("a post is for the head the Reviewer was shown: once the head moved, and before any read, it is refused in words and nothing is posted on GitHub", async () => {
    const { g, as } = await onPull()
    const unread = await as.call("review.post", { verdict: "approve", words: "Looks fine." })
    await shown(g, as, 1)
    answer(g.world.http, detail(1, 2))
    const moved = await as.call("review.post", { verdict: "approve", words: "abc1234: ran the kettle tests." })
    const kinds = [unread, moved].map((one) => (one.kind === "refused" ? `${one.refusal.kind.kind}: ${one.refusal.why}` : one.kind))
    expect([kinds, posts(g).length]).toEqual([[`invalid: ${HEAD_MOVED}`, `invalid: ${HEAD_MOVED}`], 0] as never)
  })

  test("a Reviewer on a pull request whose turn ends without review.post is reminded once by code", async () => {
    const { g, id } = await onPull()
    g.endTurn(id)
    expect(g.record().mails.filter((one) => one.to === id).map((one) => one.body)).toEqual(["Your turn ended without a call to review.post, which the work you hold owes. Call review.post once that work is done."])
  })

  test("a Reviewer that ends leaves no record of its pull request behind, and its lead's other Reviewer keeps its own", async () => {
    const { g, lead, id } = await onPull()
    const other = startedOf(await lead.call("pr.startReviewer", { ...ONE, number: 2 }))
    await g.leave(id, { kind: "tendy", tendy: g.home })
    expect((await g.keys("pr")).filter((key) => key.startsWith("reviewing/"))).toEqual([`reviewing/${idOf(lead)}/${other}`])
  })

  test("two Reviewers started by one lead each read their own pull request", async () => {
    const { g, lead, as } = await onPull()
    const other = g.tendOf(startedOf(await lead.call("pr.startReviewer", { ...ONE, number: 2 })))
    await shown(g, as, 1)
    answer(g.world.http, detail(2, 1))
    g.world.http.respond("GET", `${REST}/pulls/2/files?per_page=100&page=1`, ok([]))
    await other.call("review.work", {})
    g.world.http.respond("POST", REVIEWS, ok({ id: 40, html_url: "u" }))
    g.world.http.respond("POST", `${REST}/pulls/2/reviews`, ok({ id: 41, html_url: "u" }))
    answer(g.world.http, detail(1, 1))
    await as.call("review.post", { verdict: "approve", words: "One." })
    answer(g.world.http, detail(2, 1))
    await other.call("review.post", { verdict: "approve", words: "Two." })
    expect(posts(g).map((one) => one.url)).toEqual([REVIEWS, `${REST}/pulls/2/reviews`])
  })
})

const NOT_HANDED = "nothing was posted on o/r#2: work handed to you to review is answered with review.post, and pr.review is for a pull request you were handed to review on GitHub"

const movedWords = (read: string, now: string): string => `o/r#1's head is ${now.slice(0, 7)} now, not ${read.slice(0, 7)} that you read, so this review is not posted: read it again with pr.view and pr.diff, then review the head you read`

const writing = async () => {
  const g = garden({ toolkits: [github, pr, review], roles: [LEAD, reviewer] })
  signedIn(g.world.processes, "t0ken")
  g.choose("repository", "https://github.com/o/r.git")
  const lead = g.wear("lead")
  const as = g.tendOf(startedOf(await lead.call("pr.startReviewer", ONE)))
  return { g, as }
}

describe("pr.review, a review written on GitHub for everyone (AFTER-126)", () => {
  test("a Reviewer pr.startReviewer handed a pull request reviews it on GitHub at the commit it names, the review pinned to that commit", async () => {
    const { g, as } = await writing()
    answer(g.world.http, detail(1, 1))
    g.world.http.respond("POST", REVIEWS, ok({ id: 42, html_url: "https://github.com/o/r/pull/1#pullrequestreview-42" }))
    const reviewed = await as.call("pr.review", { ...ONE, commit: head(1, 1), verdict: "approve", body: "Ran the kettle tests." })
    const sent = posts(g).map((one) => {
      const body = one.body as { readonly event: string; readonly commit_id: string }
      return [one.url, body.event, body.commit_id]
    })
    expect([reviewed.kind, sent]).toEqual(["done", [[REVIEWS, "APPROVE", head(1, 1)]]] as never)
  })

  test("at a head that moved since the commit it names, it is refused in words telling it to read again, and nothing is posted", async () => {
    const { g, as } = await writing()
    answer(g.world.http, detail(1, 2))
    const moved = await as.call("pr.review", { ...ONE, commit: head(1, 1), verdict: "approve" })
    expect([kindOf(moved), why(moved), posts(g)]).toEqual(["invalid", movedWords(head(1, 1), head(1, 2)), []] as never)
  })

  test("a pull request it was not handed is refused in words that send it to review.post, and GitHub is not called", async () => {
    const { g, as } = await writing()
    const asked = await as.call("pr.review", { ...ONE, number: 2, commit: head(2, 1), verdict: "approve" })
    expect([kindOf(asked), why(asked), g.world.http.sent()]).toEqual(["denied", NOT_HANDED, []] as never)
  })

  test("a Tendy no pull request was handed to is refused the same way, even when a supervisor allows its call; the person's press posts", async () => {
    const bare = plantedPr("t0ken")
    const refusedOne = await bare.wear("reviewer").call("pr.review", { ...ONE, number: 2, commit: head(2, 1), verdict: "approve" })
    const pressed = plantedPr("t0ken")
    answer(pressed.world.http, detail(1, 1))
    pressed.world.http.respond("POST", REVIEWS, ok({ id: 43, html_url: "u" }))
    const byPress = await pressed.press(pressed.home).call("pr.review", { ...ONE, commit: head(1, 1), verdict: "comment", body: "Looks right." })
    const worded = supervisedBy("t0ken", reviewWords)
    const byWords = await worded.wear("reviewer").call("pr.review", { ...ONE, number: 2, commit: head(2, 1), verdict: "comment", body: "Looks right." })
    expect([[kindOf(refusedOne), why(refusedOne)], byPress.kind, [kindOf(byWords), why(byWords)], bare.world.http.sent(), worded.world.http.sent()]).toEqual([["denied", NOT_HANDED], "done", ["denied", NOT_HANDED], [], []] as never)
  })

  test("it names the commit it read: a call without one is refused before anything is read", async () => {
    const { g, as } = await writing()
    const unnamed = await as.call("pr.review", { ...ONE, verdict: "approve" })
    expect([kindOf(unnamed), g.world.http.sent()]).toEqual(["invalid", []] as never)
  })
})

test("pr.review and pr.liftGate name only a way a Tendy can reach: no press that is never drawn", () => {
  const says = pr.tools as { readonly review: { readonly says: string }; readonly liftGate: { readonly says: string } }
  expect([says.review.says.includes("press"), says.liftGate.says]).toEqual([false, "Lift a pull request's gate by name. A gate lifts by itself when its check passes at the head; lifting one by hand is the person's, never a Tendy's."])
})
