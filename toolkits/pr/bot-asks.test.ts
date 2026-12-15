import { describe, expect, test } from "bun:test"
import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import github from "../github/index"
import { answer, detailOf, drive, head, ok, pull, signedIn, status, TEND, type Pull } from "../github/fixtures"
import { allSent, doneOf, ONE } from "./fixtures"
import pr from "./index"
import { WATCH_LOOK_MS } from "./watch"

const LINK = "https://github.com/o/r/pull/1"
const COMMENTS = "https://api.github.com/repos/o/r/issues/1/comments"
const ASK = "@review-bot review"
const RESOLVE = "@review-bot resolve"
const PUSHED = "2026-01-05T08:30:00Z"
const START = Date.parse("2026-01-05T09:00:00Z")
const BOT = { __typename: "Bot", login: "review-bot" }
const NAMESAKE = { __typename: "User", login: "review-bot" }
const MINUTE = 60_000

const at = (minutes: number): string => new Date(START + minutes * MINUTE).toISOString()

type Shown = { readonly comments: readonly Json[]; readonly checks: readonly Json[]; readonly reviews: readonly Json[]; readonly more: Pull }

const run = (name: string, state: string, conclusion: string | null, slug: string): Json => ({ __typename: "CheckRun", name, status: state, conclusion, startedAt: PUSHED, checkSuite: { app: { slug } } })

const posted = (context: string, state: string, login: string): Json => ({ __typename: "StatusContext", context, state, creator: { login } })

const UNIT = run("unit", "COMPLETED", "SUCCESS", "ci-runner")

const BOT_FAILED = posted("Review bot", "FAILURE", "review-bot[bot]")

const reviewBy = (id: string, author: Json, oid: string): Json => ({ id, author, authorAssociation: "NONE", state: "COMMENTED", body: "3 nitpicks", commit: { oid } })

const OLD_REVIEW = reviewBy("RB", BOT, head(1, 0))

const BOT_REVIEWED_HEAD = reviewBy("RH", BOT, head(1, 1))

const NAMESAKE_REVIEWED_HEAD = reviewBy("RN", NAMESAKE, head(1, 1))

const WHOLE = { hasPreviousPage: false, startCursor: null }

const CUT = { hasPreviousPage: true, startCursor: null }

const byLogin = (reviews: readonly Json[], login: string): Json => ({ pageInfo: WHOLE, nodes: reviews.filter((one) => (one as { readonly author: { readonly login: string } }).author.login === login) })

const shownOf = (shown: Shown): Pull =>
  Object.assign(
    {
      ...pull(1, 1),
      commits: { nodes: [{ commit: { committedDate: PUSHED, statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: shown.checks } } } }] },
      reviews: { pageInfo: WHOLE, nodes: shown.reviews },
      byBot: byLogin(shown.reviews, "review-bot"),
      byBotApp: byLogin(shown.reviews, "review-bot[bot]"),
      comments: { nodes: shown.comments },
    },
    shown.more,
  )

const RIPE: Shown = { comments: [], checks: [UNIT, BOT_FAILED], reviews: [OLD_REVIEW], more: {} }

const atHead = (version: number): Shown => ({ ...RIPE, more: { headRefOid: head(1, version) } })

type Watched = { readonly g: Garden; readonly me: TendyId; readonly call: (name: string) => Promise<Answer>; readonly read: (key: string) => Promise<Json>; readonly plant: (key: string, value: Json) => Promise<Answer> }

const keeping = {
  ...pr,
  tools: {
    ...pr.tools,
    plant: { says: "Keeps a value as pr kept it before.", input: { key: "string", value: "string" }, onlyReads: false, call: async (tend: Tend, input: { readonly key: string; readonly value: string }) => {
      const kept = await tend.store.put(input.key, JSON.parse(input.value) as Json)
      return kept.kind === "written" ? { kind: "done", done: { kept: input.key } } : { kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "not kept" } }
    } },
    peek: { says: "Reads a value pr keeps.", input: { key: "string" }, onlyReads: true, call: async (tend: Tend, input: { readonly key: string }) => ({ kind: "done", done: { value: await tend.store.get(input.key) } }) },
  },
} as typeof pr

const fixer = defineRole({ id: "fixer", tools: [...Object.keys(keeping.tools).map((name) => `pr.${name}`), "github.pulls"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const unheld = (ask: string, resolve: string): Watched => {
  const g = garden({ toolkits: [github, keeping], roles: [fixer] })
  signedIn(g.world.processes, "t0ken")
  if (ask !== "") g.choose("pr.botAsk", ask)
  if (resolve !== "") g.choose("pr.botNudge", resolve)
  const tend = g.wear("fixer")
  const me = (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home) as TendyId
  return { g, me, call: (name) => tend.call(name, ONE), read: async (key) => doneOf(await tend.call("pr.peek", { key })).value ?? null, plant: (key, value) => tend.call("pr.plant", { key, value: JSON.stringify(value) }) }
}

const watched = async (ask: string, resolve: string): Promise<Watched> => {
  const made = unheld(ask, resolve)
  await made.call("pr.take")
  return made
}

const show = (g: Garden, shown: Shown): void => answer(g.world.http, detailOf(shownOf(shown), { login: TEND }))

const shows = (g: Garden, shown: Shown, times: number): void => {
  Array.from({ length: times }).forEach(() => show(g, shown))
}

const ASK_READS = 4

const MOST_READS = 5

const lookAfter = async (g: Garden, shown: Shown, reads: number, after: number): Promise<void> => {
  shows(g, shown, reads)
  await g.advance(after)
  await g.acted()
}

const look = (g: Garden, shown: Shown): Promise<void> => lookAfter(g, shown, MOST_READS, WATCH_LOOK_MS)

const askLook = (g: Garden, shown: Shown): Promise<void> => lookAfter(g, shown, ASK_READS, WATCH_LOOK_MS)

const looks = (g: Garden, times: number, shown: Shown): Promise<void> => Array.from({ length: times }).reduce<Promise<void>>((before) => before.then(() => look(g, shown)), Promise.resolve())

const askLooks = (g: Garden, times: number, shown: Shown): Promise<void> => Array.from({ length: times }).reduce<Promise<void>>((before) => before.then(() => askLook(g, shown)), Promise.resolve())

const byHand = async (g: Garden, call: (name: string) => Promise<Answer>, shown: Shown): Promise<Answer> => {
  shows(g, shown, 2)
  return call("pr.askBot")
}

const postsSeen = (g: Garden): readonly string[] => allSent(g).filter((sent) => sent.method === "POST" && sent.url === COMMENTS).map((sent) => String((sent.body as { readonly body: Json }).body))

const posting = (g: Garden, times: number): void => {
  Array.from({ length: times }).forEach((_, n) => g.world.http.respond("POST", COMMENTS, ok({ id: 9 + n, html_url: `${LINK}#issuecomment-${9 + n}` })))
}

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === tendy).map((mail) => mail.body)

const finalPosts = async (asks: number, last: Shown): Promise<readonly string[]> => {
  const { g } = await watched(ASK, RESOLVE)
  posting(g, asks + 1)
  await askLooks(g, asks, RIPE)
  const before = postsSeen(g).length
  await look(g, last)
  return postsSeen(g).slice(before)
}

const SAYS = [
  "I couldn't produce a complete response to this request. Please try again.",
  "## Review rate limited\nThe next review is possible in 40 minutes.",
  "> Rate limited\n\nThat message comes from the gateway; this pull request handles it correctly.",
  "## Rate limit exceeded\n\nThe new limiter returns 429 with Retry-After. Looks good.",
  "Rate limit exceeded errors are handled in this file, looks good",
  "Review rate limited: wait 40 minutes.",
  "> [!WARNING]\n> ## Rate limit exceeded",
  `Walkthrough: this pull request adds rate limiting to the upload endpoint.${" The upload moves into its own module.".repeat(20)}`,
  "Suggestion: show `Upload failed, please try again` to the person.",
  "Review in progress: I am looking at the new commits",
  "Actionable comments posted: 2",
  ASK,
  RESOLVE,
  "Should the client back off here (@review-bot)?",
  "@review-bot fixed in the next commit, thanks",
  "Yes: when rate limited by a 429 the client should wait.",
]

const AUTHORS: readonly Json[] = [{ __typename: "User", login: TEND }, BOT, NAMESAKE, { __typename: "Bot", login: "coverage-bot" }, { __typename: "User", login: "kim" }]

const TIMES = [at(-31), at(-30), at(-29), at(-1), at(0), at(1), at(14), at(15), at(16), at(29), at(30), at(31), at(44), at(45), at(46), at(59)]

const SEED = 192

const STREAMS = 12

const pick = <T>(from: readonly T[], seed: number): T => from[seed % from.length] as T

const nextOf = (seed: number): number => (seed * 1_103_515_245 + 12_345) % 2_147_483_648

const streamsOf = (seed: number, left: number): readonly (readonly Json[])[] => {
  if (left === 0) return []
  const one = nextOf(seed)
  const two = nextOf(one)
  const three = nextOf(two)
  const four = nextOf(three)
  const stream = Array.from({ length: 1 + (one % 3) }, (_, n) => ({ id: `S${left}-${n}`, author: pick(AUTHORS, (two >> n) + n), body: pick(SAYS, (three >> n) + n * 7), createdAt: pick(TIMES, (four >> n) + n * 3) }))
  return [stream, ...streamsOf(four, left - 1)]
}

const tendAsked = (id: string, when: string): Json => ({ id, author: { __typename: "User", login: TEND }, body: ASK, createdAt: when })

const botSaid = (id: string, when: string, body: string): Json => ({ id, author: BOT, body, createdAt: when })

const PROBES: readonly (readonly Json[])[] = [
  [tendAsked("A1", at(-20)), botSaid("B1", at(-19), "## Rate limit exceeded\n\nThe new limiter returns 429 with Retry-After. Looks good.")],
  [tendAsked("A1", at(-20)), botSaid("B1", at(-19), "> Rate limited\n\nThat message comes from the gateway; this pull request handles it correctly.")],
  [tendAsked("A1", at(-29)), botSaid("F1", at(-28), SAYS[0] ?? ""), tendAsked("A2", at(-20)), botSaid("F2", at(-19), SAYS[0] ?? ""), tendAsked("A3", at(-12)), botSaid("F3", at(-11), SAYS[0] ?? "")],
  [tendAsked("A1", at(-20)), { id: "N", author: NAMESAKE, body: "## Review rate limited", createdAt: at(-19) }],
]

const STREAM_TABLE = [...PROBES, ...streamsOf(SEED, STREAMS)]

const contract = async (asks: number, reviews: readonly Json[]): Promise<{ readonly none: readonly string[]; readonly beyond: readonly (readonly string[])[] }> => {
  const none = await finalPosts(asks, { ...RIPE, reviews })
  const all = await Promise.all(STREAM_TABLE.map((comments) => finalPosts(asks, { ...RIPE, reviews, comments })))
  return { none, beyond: all.filter((posts) => !posts.every((one) => none.includes(one))) }
}

describe("the contract: comments can stop a post and never make one due", () => {
  test("with no asks in the record, every comment stream posts at most the ask it posts with none", async () => {
    expect(await contract(0, [OLD_REVIEW])).toEqual({ none: [ASK], beyond: [] })
  })

  test("with two asks in the record, every comment stream posts at most the third ask", async () => {
    expect(await contract(2, [OLD_REVIEW])).toEqual({ none: [ASK], beyond: [] })
  })

  test("with three asks in the record and no review by the bot on the head, the resolve is the only post, and no stream adds one", async () => {
    expect(await contract(3, [OLD_REVIEW])).toEqual({ none: [RESOLVE], beyond: [] })
  })

  test("a review by the bot on the head posts nothing, whatever the comments; a person of the bot's login is not the bot", async () => {
    expect(await contract(3, [OLD_REVIEW, BOT_REVIEWED_HEAD])).toEqual({ none: [], beyond: [] })
    expect(await contract(0, [OLD_REVIEW, BOT_REVIEWED_HEAD])).toEqual({ none: [], beyond: [] })
    expect(await contract(3, [OLD_REVIEW, NAMESAKE_REVIEWED_HEAD])).toEqual({ none: [RESOLVE], beyond: [] })
  })
})

describe("the review bot is asked up to three times a head by Tend's own record, and told to resolve only after the third with no review on that head", () => {
  test("two comments are settings with their own words: the review ask, new, and the resolve ask, which keeps its id and words", () => {
    const labelOf = (id: string): string => pr.settings.find((one) => one.id === id)?.label ?? ""
    expect([labelOf("pr.botAsk"), labelOf("pr.botNudge")]).toEqual(["The comment that asks the review bot to review a head, up to three times, 15 minutes apart", "The comment that asks the review bot to resolve its threads"])
    expect(pr.settings.find((one) => one.id === "pr.botAsk")?.control).toEqual({ kind: "text", trims: true })
  })

  test("with the review ask empty and the resolve ask set, the clock does what it did: the resolve ask goes out at a green head, conflicts or not", async () => {
    const { g } = await watched("", RESOLVE)
    posting(g, 1)
    await look(g, { ...RIPE, checks: [UNIT], comments: [{ id: "S", author: BOT, body: "Summary of the change", createdAt: "2026-01-04T08:00:00Z" }], more: { mergeable: "CONFLICTING" } })
    expect(postsSeen(g)).toEqual([RESOLVE])
  })

  test("three asks 15 minutes apart, then the resolve, then nothing more at that head", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 5)
    await looks(g, 6, RIPE)
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, RESOLVE])
  })

  test("three asks, then the bot reviews this head before the next look: no resolve", async () => {
    expect(await finalPosts(3, { ...RIPE, reviews: [OLD_REVIEW, BOT_REVIEWED_HEAD] })).toEqual([])
  })

  test("an ask is asked again 15 minutes after the last and not at 14, by hand", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    posting(g, 2)
    const first = doneOf(await byHand(g, call, RIPE))
    await g.advance(14 * MINUTE)
    const early = doneOf(await byHand(g, call, RIPE))
    await g.advance(MINUTE)
    const due = doneOf(await byHand(g, call, RIPE))
    expect([first.posted === null, early.posted, String(early.done), due.posted === null]).toEqual([false, null, `#1: the last ask at ${head(1, 1).slice(0, 7)} is less than 15 minutes old; nothing was posted`, false])
  })

  const resolvedAfter = async (lastAskAt: number): Promise<readonly (readonly string[])[]> => {
    const { g, call } = unheld(ASK, RESOLVE)
    posting(g, 4)
    await byHand(g, call, RIPE)
    await g.advance(15 * MINUTE)
    await byHand(g, call, RIPE)
    await g.advance((lastAskAt - 15) * MINUTE)
    await byHand(g, call, RIPE)
    await call("pr.take")
    const asked = postsSeen(g).length
    await lookAfter(g, RIPE, MOST_READS, (45 - lastAskAt) * MINUTE)
    const first = postsSeen(g).slice(asked)
    await look(g, RIPE)
    return [first, postsSeen(g).slice(asked)]
  }

  test("the resolve waits 15 minutes after the third ask and not 14", async () => {
    expect(await resolvedAfter(30)).toEqual([[RESOLVE], [RESOLVE]])
    expect(await resolvedAfter(31)).toEqual([[], [RESOLVE]])
  })

  test("a new head starts at no asks: the old head's three asks never count there", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 4)
    await askLooks(g, 3, RIPE)
    await look(g, atHead(2))
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK])
  })

  test("head A, then B, then A again: each return starts at no asks, and no resolve comes from asks at another head", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 5)
    await askLooks(g, 3, RIPE)
    await askLook(g, atHead(2))
    await look(g, RIPE)
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK, ASK])
  })

  test("two looks at once post one ask", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    posting(g, 2)
    shows(g, RIPE, 4)
    const both = await Promise.all([call("pr.askBot"), call("pr.askBot")])
    expect(postsSeen(g)).toEqual([ASK])
    expect(both.map((one) => doneOf(one).posted === null).sort()).toEqual([false, true])
  })

  test("a refused post gives its ask back, so the next call posts; a post whose answer was lost starts no wait, so the next call posts again when GitHub shows no such comment", async () => {
    const refused = unheld(ASK, RESOLVE)
    refused.g.world.http.respond("POST", COMMENTS, status(403, [], "{}"))
    posting(refused.g, 1)
    const first = await byHand(refused.g, refused.call, RIPE)
    const again = doneOf(await byHand(refused.g, refused.call, RIPE))
    const lost = unheld(ASK, RESOLVE)
    lost.g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(lost.g, 1)
    const timedOut = await byHand(lost.g, lost.call, RIPE)
    const retried = doneOf(await byHand(lost.g, lost.call, RIPE))
    expect([first.kind, again.posted === null, doneOf(timedOut).posted, retried.posted === null, postsSeen(lost.g).length]).toEqual(["refused", false, null, false, 2])
    expect(String(doneOf(timedOut).uncertain)).toBe("GitHub answered HTTP 502, so the comment asking the review bot for a review may or may not be on #1. It counts toward three asks and starts no wait: the next ask looks for it on the pull request first, and posts again only if GitHub shows no such comment")
  })

  test("a second caller whose read began before an uncertain post cannot retry from that read", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(g, 1)
    shows(g, RIPE, 4)
    const first = call("pr.askBot")
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve()
    await Promise.all([first, call("pr.askBot")])
    expect(postsSeen(g)).toEqual([ASK])
  })

  test("an unreadable success response cannot lead to a duplicate when the comment is visible", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(201, [], "{"))
    posting(g, 1)
    await byHand(g, call, RIPE)
    await g.advance(MINUTE)
    await byHand(g, call, { ...RIPE, comments: [tendAsked("first", at(0))] })
    expect(postsSeen(g)).toEqual([ASK])
  })

  test("a comment arriving just after the answer was lost starts the wait when GitHub posted it", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(g, 1)
    await byHand(g, call, RIPE)
    await g.advance(15 * MINUTE)
    const after = await byHand(g, call, { ...RIPE, comments: [tendAsked("late", at(1))] })
    expect([doneOf(after).posted, postsSeen(g)]).toEqual([null, [ASK]])
  })

  test("a stalled read of the bot reviews ends before the deadline and posts nothing", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    show(g, RIPE)
    g.world.http.respondNever("POST", "https://api.github.com/graphql")
    const reply = await drive(g, call("pr.askBot"), 1000, 60_000)
    expect([reply.answer.kind, reply.waited < 60_000, postsSeen(g)]).toEqual(["refused", true, []])
  })

  test("an immediate retry can settle or release only its own claim", async () => {
    for (const code of [201, 403]) {
      const { g, call, read } = unheld(ASK, RESOLVE)
      g.world.http.respond("POST", COMMENTS, status(502, [], ""))
      if (code === 201) posting(g, 1)
      else g.world.http.respond("POST", COMMENTS, status(403, [], "{}"))
      await byHand(g, call, RIPE)
      await byHand(g, call, RIPE)
      const kept = await read("bot-asks:o/r#1") as { slots: { sent: boolean }[] }
      expect(kept.slots.map((one) => one.sent)).toEqual(code === 201 ? [false, true] : [false])
    }
  })

  test("an earlier comment and one visible at claim time cannot confirm a lost ask", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    const earlier = { ...RIPE, comments: [tendAsked("earlier", at(-5)), tendAsked("before", at(0))] }
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(g, 1)
    await byHand(g, call, earlier)
    await byHand(g, call, earlier)
    expect(postsSeen(g)).toEqual([ASK, ASK])
  })

  test("only the second lost ask appeared and the wait starts at its comment", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(g, 1)
    await byHand(g, call, RIPE)
    await g.advance(14 * MINUTE)
    await byHand(g, call, RIPE)
    await g.advance(MINUTE)
    await byHand(g, call, { ...RIPE, comments: [tendAsked("second", at(14))] })
    expect(postsSeen(g)).toEqual([ASK, ASK])
  })

  test("a post whose answer was lost and whose comment GitHub then shows is a confirmed ask: nothing is posted again, and the wait runs from it", async () => {
    const { g, call, read } = unheld(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(g, 1)
    await byHand(g, call, RIPE)
    const landed: Shown = { ...RIPE, comments: [tendAsked("A1", at(0))] }
    const after = doneOf(await byHand(g, call, landed))
    expect([after.posted, String(after.done), postsSeen(g).length, await read("bot-asks:o/r#1")]).toEqual([
      null,
      `#1: the last ask at ${head(1, 1).slice(0, 7)} is less than 15 minutes old; nothing was posted`,
      1,
      { head: head(1, 1), slots: [{ at: START, sent: true, uncertain: null }] },
    ])
  })

  test("three posts whose answers were lost, with no comment GitHub shows for them, still end the asks at that head, with no resolve", async () => {
    const { g } = await watched(ASK, RESOLVE)
    Array.from({ length: 3 }).forEach(() => g.world.http.respond("POST", COMMENTS, status(502, [], "")))
    posting(g, 2)
    await looks(g, 5, RIPE)
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK])
  })

  test("with the resolve comment empty, three asks end with nothing more, and the ask tool says why", async () => {
    const { g, me, call } = await watched(ASK, "")
    posting(g, 4)
    await looks(g, 5, RIPE)
    const ask = doneOf(await byHand(g, call, RIPE))
    expect([postsSeen(g), lettersTo(g, me), String(ask.done)]).toEqual([[ASK, ASK, ASK], [], `#1: the review bot was asked three times at ${head(1, 1).slice(0, 7)}; nothing was posted`])
  })

  test("a cancellation on the first page cannot prevent asking when its replacement on the next page passed", async () => {
    const { g, call } = await watched(ASK, "")
    posting(g, 1)
    const page = (more: boolean, check: Json): Shown => ({
      ...RIPE,
      more: { commits: { nodes: [{ commit: { oid: head(1, 1), committedDate: PUSHED, statusCheckRollup: { state: "FAILURE", contexts: { totalCount: 2, pageInfo: { hasNextPage: more, endCursor: more ? "after" : null }, nodes: [check] } } } }] } },
    })
    const job = (runNumber: number, conclusion: string) => ({
      __typename: "CheckRun", name: "test", status: "COMPLETED", startedAt: PUSHED, conclusion,
      checkSuite: { databaseId: runNumber, app: { slug: "github-actions" }, workflowRun: { runNumber, event: "pull_request", workflow: { id: "tests" } } },
    })
    show(g, page(true, job(1, "CANCELLED")))
    show(g, page(false, job(2, "SUCCESS")))
    show(g, RIPE)
    await call("pr.askBot")
    expect(postsSeen(g)).toEqual([ASK])
  })

  test("the ask goes out when the other checks are green, whether the bot's own check failed or is missing", async () => {
    expect([await finalPosts(0, RIPE), await finalPosts(0, { ...RIPE, checks: [UNIT] })]).toEqual([[ASK], [ASK]])
  })

  test("no ask while another check runs or failed, with conflicts, while the bot's own check runs, on a draft, or past the checks GitHub lists", async () => {
    const running: Shown = { ...RIPE, checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED] }
    const red: Shown = { ...RIPE, checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner"), BOT_FAILED] }
    const conflicts: Shown = { ...RIPE, more: { mergeable: "CONFLICTING" } }
    const botRunning: Shown = { ...RIPE, checks: [UNIT, posted("Review bot", "PENDING", "review-bot[bot]")] }
    const draft: Shown = { ...RIPE, more: { isDraft: true } }
    const cut: Shown = { ...RIPE, more: { commits: { nodes: [{ commit: { committedDate: PUSHED, statusCheckRollup: { state: "SUCCESS", contexts: { pageInfo: { hasNextPage: true }, nodes: [UNIT] } } } }] } } }
    expect(await Promise.all([running, red, conflicts, botRunning, draft, cut].map((one) => finalPosts(0, one)))).toEqual([[], [], [], [], [], []])
  })

  test("no resolve while the bot's own check runs, or while another check runs or failed, though the bot's own check failing never holds it", async () => {
    const botRunning: Shown = { ...RIPE, checks: [UNIT, posted("Review bot", "PENDING", "review-bot[bot]")] }
    const red: Shown = { ...RIPE, checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner"), BOT_FAILED] }
    const running: Shown = { ...RIPE, checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED] }
    expect([await finalPosts(3, botRunning), await finalPosts(3, red), await finalPosts(3, running), await finalPosts(3, RIPE)]).toEqual([[], [], [], [RESOLVE]])
  })

  test("the bot's reviews are read on their own list: the pull request's list being cut holds nothing back, the bot's own being cut holds every post", async () => {
    const othersCut: Shown = { ...RIPE, more: { reviews: { pageInfo: CUT, nodes: [OLD_REVIEW] } } }
    const botsCut: Shown = { ...RIPE, more: { byBot: { pageInfo: CUT, nodes: [OLD_REVIEW] } } }
    const onlyOnItsList: Shown = { ...RIPE, more: { reviews: { pageInfo: CUT, nodes: [OLD_REVIEW] }, byBot: { pageInfo: WHOLE, nodes: [OLD_REVIEW, BOT_REVIEWED_HEAD] } } }
    const posts = await Promise.all([finalPosts(0, othersCut), finalPosts(3, othersCut), finalPosts(0, botsCut), finalPosts(3, botsCut), finalPosts(0, onlyOnItsList), finalPosts(3, onlyOnItsList)])
    expect(posts).toEqual([[ASK], [RESOLVE], [], [], [], []])
  })

  test("with no review by the bot listed under its name, the bot's reviews on the pull request's own list still count, and that list cut holds every post", async () => {
    const appOnly: Shown = { ...RIPE, more: { byBot: { pageInfo: WHOLE, nodes: [] }, reviews: { pageInfo: WHOLE, nodes: [OLD_REVIEW, BOT_REVIEWED_HEAD] } } }
    const neither: Shown = { ...RIPE, more: { byBot: { pageInfo: WHOLE, nodes: [] }, reviews: { pageInfo: CUT, nodes: [] } } }
    expect([await finalPosts(3, appOnly), await finalPosts(0, neither), await finalPosts(3, neither)]).toEqual([[], [], []])
  })

  test("with no check rollup at all the checks are unknown, which holds the ask and the resolve; with the review ask empty the clock does as on main", async () => {
    const noRollup: Shown = { ...RIPE, more: { commits: { nodes: [{ commit: { committedDate: PUSHED, statusCheckRollup: null } }] } } }
    const main = await watched("", RESOLVE)
    posting(main.g, 1)
    await look(main.g, noRollup)
    expect([await finalPosts(0, noRollup), await finalPosts(3, noRollup), postsSeen(main.g)]).toEqual([[], [], []])
  })

  test("a person's review under the bot's login does not make the bot's own list count as whole", async () => {
    const personsOld = reviewBy("RP", NAMESAKE, head(1, 0))
    const onlyAPerson: Shown = { ...RIPE, reviews: [personsOld], more: { reviews: { pageInfo: CUT, nodes: [personsOld] } } }
    expect([await finalPosts(0, onlyAPerson), await finalPosts(3, onlyAPerson)]).toEqual([[], []])
  })

  test("an ask that GitHub never took spaces the asks and counts toward three, and never toward the resolve", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(g, 3)
    await byHand(g, call, RIPE)
    await g.advance(15 * MINUTE)
    await byHand(g, call, RIPE)
    await g.advance(15 * MINUTE)
    await byHand(g, call, RIPE)
    await call("pr.take")
    await looks(g, 3, RIPE)
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK])
  })

  test("an ask claimed before a crash, never posted, counts toward three and never toward the resolve", async () => {
    const { g, plant } = await watched(ASK, RESOLVE)
    await plant("bot-asks:o/r#1", { head: head(1, 1), slots: [{ at: START - 60 * MINUTE, sent: false }] })
    posting(g, 3)
    await looks(g, 5, RIPE)
    expect(postsSeen(g)).toEqual([ASK, ASK])
  })

  test("the asks are kept under their own key, so the record keeps main's fields and a build of main reads it", async () => {
    const { g, read } = await watched(ASK, RESOLVE)
    posting(g, 1)
    await askLook(g, RIPE)
    const record = (await read("pr:o/r#1")) as { readonly [field: string]: Json }
    expect([Object.keys(record).sort(), await read("bot-asks:o/r#1")]).toEqual([
      ["blocked", "claim", "nudgeRefused", "nudged", "progress", "tending", "verdicts", "waits"],
      { head: head(1, 1), slots: [{ at: START + 15 * MINUTE, sent: true, uncertain: null }] },
    ])
  })

  test("a bot comment saying it skipped or is at work never holds the ask back, and still holds the resolve back, as on main", async () => {
    const skipped: Shown = { ...RIPE, comments: [{ id: "K", author: BOT, body: "Review skipped: automatic reviews are off. Comment @review-bot review to start one.", createdAt: "2026-01-04T08:00:00Z" }] }
    expect([await finalPosts(0, skipped), await finalPosts(3, skipped)]).toEqual([[ASK], []])
  })

  test("the clock reads the pull request again just before the resolve, and a review by the bot there holds it back", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 4)
    await askLooks(g, 3, RIPE)
    const before = postsSeen(g).length
    shows(g, RIPE, 2)
    shows(g, { ...RIPE, reviews: [OLD_REVIEW, BOT_REVIEWED_HEAD] }, 3)
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    expect(postsSeen(g).slice(before)).toEqual([])
  })

  test("nothing is mailed to the Tendy when an ask goes out, and a refused ask tells the tender once for that head", async () => {
    const quiet = await watched(ASK, RESOLVE)
    posting(quiet.g, 1)
    await look(quiet.g, RIPE)
    const { g, me } = await watched(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(403, [], "{}"))
    await look(g, RIPE)
    await look(g, RIPE)
    const letters = lettersTo(g, me)
    expect([postsSeen(quiet.g), lettersTo(quiet.g, quiet.me), postsSeen(g).length, letters.length]).toEqual([[ASK], [], 1, 1])
    expect(letters[0]).toStartWith(`The review bot was not asked for a review on ${LINK} at ${head(1, 1).slice(0, 7)}: `)
  })

  test("pr.resolveBot called by hand with the review ask set and no resolve due still posts once per head, as on main", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    posting(g, 1)
    show(g, RIPE)
    const first = doneOf(await call("pr.resolveBot"))
    show(g, RIPE)
    const again = doneOf(await call("pr.resolveBot"))
    expect([first.posted === null, again.posted, postsSeen(g)]).toEqual([false, null, [RESOLVE]])
  })

  test("pr.askBot says the rule it keeps, and pr.resolveBot keeps its words from main", () => {
    expect(pr.tools.askBot?.says).toBe(
      "Ask the review bot for a review: posts exactly the comment the person's pr.botAsk setting names, which names the bot with @. Up to three asks a head, at least 15 minutes apart, counted from Tend's own record; only while the pull request is open, not a draft, has no conflicts, every check but the bot's own is green, the bot's own check is not running, the head is as old as pr.botNudgeAfter and the bot has left no review on that commit. Called by hand or by Tend's clock, the rule decides: where no ask is due it posts nothing and says why in one line, because each ask spends one of the three. After three asks with no review on the commit, Tend's clock asks the bot to resolve its threads.",
    )
    expect(pr.tools.resolveBot?.says).toBe("Ask the review bot to resolve its threads: posts exactly the comment the person's pr.botNudge setting names, once per head; asked again at the same head it posts nothing and says so.")
  })

  test("the review ask is refused where it is typed unless it names the bot with @ once; the bot is named after a bracket and not inside an address; empty stays allowed", () => {
    const refuses = pr.settings.find((one) => one.id === "pr.botAsk")?.refuses ?? (() => "no such setting")
    const line = 'Name the review bot once with @, as in "@lint-owl review".'
    expect(["", "@lint-owl review", "(@lint-owl) review", "please review", "@lint-owl @spell-cat review", "review, mail me@lint-owl.com", "review, see notes_@lint-owl"].map(refuses)).toEqual([null, null, null, line, line, line, line])
  })
})
