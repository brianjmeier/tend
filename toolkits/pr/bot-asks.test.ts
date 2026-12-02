import { describe, expect, test } from "bun:test"
import type { Answer, Json, TendyId } from "tend"
import type { Garden } from "tend/testing"

import { answer, detailOf, head, ok, pull, status, TEND, type Pull } from "../github/fixtures"
import { allSent, doneOf, ONE, planted } from "./fixtures"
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

const shownOf = (shown: Shown): Pull =>
  Object.assign(
    {
      ...pull(1, 1),
      commits: { nodes: [{ commit: { committedDate: PUSHED, statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: shown.checks } } } }] },
      reviews: { pageInfo: { hasPreviousPage: false, startCursor: null }, nodes: shown.reviews },
      comments: { nodes: shown.comments },
    },
    shown.more,
  )

const RIPE: Shown = { comments: [], checks: [UNIT, BOT_FAILED], reviews: [OLD_REVIEW], more: {} }

const atHead = (version: number): Shown => ({ ...RIPE, more: { headRefOid: head(1, version) } })

type Watched = { readonly g: Garden; readonly me: TendyId; readonly call: (name: string) => Promise<Answer> }

const unheld = (ask: string, resolve: string): Watched => {
  const g = planted("t0ken")
  if (ask !== "") g.choose("pr.botAsk", ask)
  if (resolve !== "") g.choose("pr.botNudge", resolve)
  const tend = g.wear("fixer")
  const me = (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home) as TendyId
  return { g, me, call: (name) => tend.call(name, ONE) }
}

const watched = async (ask: string, resolve: string): Promise<Watched> => {
  const made = unheld(ask, resolve)
  await made.call("pr.take")
  return made
}

const show = (g: Garden, shown: Shown): void => answer(g.world.http, detailOf(shownOf(shown), { login: TEND }))

const look = async (g: Garden, shown: Shown): Promise<void> => {
  show(g, shown)
  show(g, shown)
  await g.advance(WATCH_LOOK_MS)
  await g.acted()
}

const looks = (g: Garden, times: number, shown: Shown): Promise<void> => Array.from({ length: times }).reduce<Promise<void>>((before) => before.then(() => look(g, shown)), Promise.resolve())

const postsSeen = (g: Garden): readonly string[] => allSent(g).filter((sent) => sent.method === "POST" && sent.url === COMMENTS).map((sent) => String((sent.body as { readonly body: Json }).body))

const posting = (g: Garden, times: number): void => {
  Array.from({ length: times }).forEach((_, n) => g.world.http.respond("POST", COMMENTS, ok({ id: 9 + n, html_url: `${LINK}#issuecomment-${9 + n}` })))
}

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === tendy).map((mail) => mail.body)

const finalPosts = async (asks: number, last: Shown): Promise<readonly string[]> => {
  const { g } = await watched(ASK, RESOLVE)
  posting(g, asks + 1)
  await looks(g, asks, RIPE)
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
    show(g, RIPE)
    const first = doneOf(await call("pr.askBot"))
    await g.advance(14 * MINUTE)
    show(g, RIPE)
    const early = doneOf(await call("pr.askBot"))
    await g.advance(MINUTE)
    show(g, RIPE)
    const due = doneOf(await call("pr.askBot"))
    expect([first.posted === null, early.posted, String(early.done), due.posted === null]).toEqual([false, null, `#1: the last ask at ${head(1, 1).slice(0, 7)} is less than 15 minutes old; nothing was posted`, false])
  })

  const resolvedAfter = async (lastAskAt: number): Promise<readonly (readonly string[])[]> => {
    const { g, call } = unheld(ASK, RESOLVE)
    posting(g, 4)
    show(g, RIPE)
    await call("pr.askBot")
    await g.advance(15 * MINUTE)
    show(g, RIPE)
    await call("pr.askBot")
    await g.advance((lastAskAt - 15) * MINUTE)
    show(g, RIPE)
    await call("pr.askBot")
    await call("pr.take")
    const asked = postsSeen(g).length
    await look(g, RIPE)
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
    await looks(g, 3, RIPE)
    await look(g, atHead(2))
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK])
  })

  test("head A, then B, then A again: each return starts at no asks, and no resolve comes from asks at another head", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 5)
    await looks(g, 3, RIPE)
    await look(g, atHead(2))
    await look(g, RIPE)
    expect(postsSeen(g)).toEqual([ASK, ASK, ASK, ASK, ASK])
  })

  test("two looks at once post one ask", async () => {
    const { g, call } = unheld(ASK, RESOLVE)
    posting(g, 2)
    show(g, RIPE)
    show(g, RIPE)
    const both = await Promise.all([call("pr.askBot"), call("pr.askBot")])
    expect(postsSeen(g)).toEqual([ASK])
    expect(both.map((one) => doneOf(one).posted === null).sort()).toEqual([false, true])
  })

  test("a refused post gives its ask back, so the next call posts; a post whose answer was lost keeps it, so the next call waits", async () => {
    const refused = unheld(ASK, RESOLVE)
    refused.g.world.http.respond("POST", COMMENTS, status(403, [], "{}"))
    posting(refused.g, 1)
    show(refused.g, RIPE)
    const first = await refused.call("pr.askBot")
    show(refused.g, RIPE)
    const again = doneOf(await refused.call("pr.askBot"))
    const lost = unheld(ASK, RESOLVE)
    lost.g.world.http.respond("POST", COMMENTS, status(502, [], ""))
    posting(lost.g, 1)
    show(lost.g, RIPE)
    const timedOut = await lost.call("pr.askBot")
    show(lost.g, RIPE)
    const waited = doneOf(await lost.call("pr.askBot"))
    expect([first.kind, again.posted === null, timedOut.kind, waited.posted, postsSeen(lost.g).length]).toEqual(["refused", false, "refused", null, 1])
  })

  test("with the resolve comment empty, three asks end with nothing more, and the ask tool says why", async () => {
    const { g, me, call } = await watched(ASK, "")
    posting(g, 4)
    await looks(g, 5, RIPE)
    show(g, RIPE)
    const ask = doneOf(await call("pr.askBot"))
    expect([postsSeen(g), lettersTo(g, me), String(ask.done)]).toEqual([[ASK, ASK, ASK], [], `#1: the review bot was asked three times at ${head(1, 1).slice(0, 7)}; nothing was posted`])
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

  test("no resolve while the bot's own check runs or when the list of reviews is cut", async () => {
    const botRunning: Shown = { ...RIPE, checks: [UNIT, posted("Review bot", "PENDING", "review-bot[bot]")] }
    const cut: Shown = { ...RIPE, more: { reviews: { pageInfo: { hasPreviousPage: true, startCursor: null }, nodes: [OLD_REVIEW] } } }
    expect([await finalPosts(3, botRunning), await finalPosts(3, cut)]).toEqual([[], []])
  })

  test("nothing is mailed to the Tendy when an ask goes out, and a refused ask tells the holder once for that head", async () => {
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
