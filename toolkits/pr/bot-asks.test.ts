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
const FAILED = "I couldn't produce a complete response to this request. Please try again."
const LIMITED = "## Review rate limited\nThe next review is possible in 40 minutes."
const ANSWERED = "Actionable comments posted: 2"

const at = (minutes: number): string => new Date(START + minutes * 60_000).toISOString()

type Shown = { readonly comments: readonly Json[]; readonly checks: readonly Json[]; readonly more: Pull }

const run = (name: string, state: string, conclusion: string | null, slug: string): Json => ({ __typename: "CheckRun", name, status: state, conclusion, startedAt: PUSHED, checkSuite: { app: { slug } } })

const posted = (context: string, state: string, login: string): Json => ({ __typename: "StatusContext", context, state, creator: { login } })

const UNIT = run("unit", "COMPLETED", "SUCCESS", "ci-runner")

const BOT_FAILED = posted("Review bot", "FAILURE", "review-bot[bot]")

const asked = (id: string, when: string): Json => ({ id, author: { __typename: "User", login: TEND }, body: ASK, createdAt: when })

const said = (id: string, when: string, body: string): Json => ({ id, author: BOT, body, createdAt: when })

const shownOf = (shown: Shown): Pull =>
  Object.assign(
    {
      ...pull(1, 1),
      commits: { nodes: [{ commit: { committedDate: PUSHED, statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: shown.checks } } } }] },
      reviews: { pageInfo: { hasPreviousPage: false, startCursor: null }, nodes: [{ id: "RB", author: BOT, authorAssociation: "NONE", state: "COMMENTED", body: "3 nitpicks", commit: { oid: head(1, 0) } }] },
      comments: { nodes: shown.comments },
    },
    shown.more,
  )

const ripe = (comments: readonly Json[]): Shown => ({ comments, checks: [UNIT, BOT_FAILED], more: {} })

const planting = (ask: string, resolve: string): Garden => {
  const g = planted("t0ken")
  if (ask !== "") g.choose("pr.botAsk", ask)
  if (resolve !== "") g.choose("pr.botNudge", resolve)
  return g
}

const watched = async (ask: string, resolve: string): Promise<{ readonly g: Garden; readonly me: TendyId; readonly call: (name: string) => Promise<Answer> }> => {
  const g = planting(ask, resolve)
  const tend = g.wear("fixer")
  const me = (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home) as TendyId
  await tend.call("pr.take", ONE)
  return { g, me, call: (name) => tend.call(name, ONE) }
}

const show = (g: Garden, shown: Shown): void => answer(g.world.http, detailOf(shownOf(shown), { login: TEND }))

const look = async (g: Garden, shown: Shown): Promise<void> => {
  show(g, shown)
  show(g, shown)
  await g.advance(WATCH_LOOK_MS)
  await g.acted()
}

const postsSeen = (g: Garden): readonly string[] => allSent(g).filter((sent) => sent.method === "POST" && sent.url === COMMENTS).map((sent) => String((sent.body as { readonly body: Json }).body))

const posting = (g: Garden, times: number): void => {
  Array.from({ length: times }).forEach((_, n) => g.world.http.respond("POST", COMMENTS, ok({ id: 9 + n, html_url: `${LINK}#issuecomment-${9 + n}` })))
}

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === tendy).map((mail) => mail.body)

const lookedOnce = async (shown: Shown): Promise<readonly string[]> => {
  const { g } = await watched(ASK, RESOLVE)
  posting(g, 1)
  await look(g, shown)
  return postsSeen(g)
}

const THREE_FAILED = [asked("A1", at(-29)), said("F1", at(-28), FAILED), asked("A2", at(-20)), said("F2", at(-19), FAILED), asked("A3", at(-12)), said("F3", at(-11), FAILED)]

describe("the review bot is asked for a review, its first answer to each ask is read, and it is told to resolve when it cannot review", () => {
  test("two comments are settings with their own words: the review ask, new, and the resolve ask, which keeps its id", () => {
    const labelOf = (id: string): string => pr.settings.find((one) => one.id === id)?.label ?? ""
    expect([labelOf("pr.botAsk"), labelOf("pr.botNudge")]).toEqual(["The comment that asks the review bot to review the pull request", "The comment that asks the review bot to resolve its threads"])
    expect(pr.settings.find((one) => one.id === "pr.botAsk")?.control).toEqual({ kind: "text", trims: true })
  })

  test("with the review ask empty and the resolve ask set, the clock does what it did: the resolve ask goes out at a green head, conflicts or not", async () => {
    const { g } = await watched("", RESOLVE)
    posting(g, 1)
    const today: Shown = { comments: [said("S", "2026-01-04T08:00:00Z", "Summary of the change")], checks: [UNIT], more: { mergeable: "CONFLICTING" } }
    await look(g, today)
    expect(postsSeen(g)).toEqual([RESOLVE])
  })

  test("the review is asked when the other checks are green, whether the bot's own check failed or is missing", async () => {
    expect(await lookedOnce(ripe([]))).toEqual([ASK])
    expect(await lookedOnce({ comments: [], checks: [UNIT], more: {} })).toEqual([ASK])
  })

  test("no ask while another check runs or failed, with conflicts, or while the bot's own check runs", async () => {
    const running: Shown = { comments: [], checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED], more: {} }
    const red: Shown = { comments: [], checks: [run("unit", "COMPLETED", "FAILURE", "ci-runner"), BOT_FAILED], more: {} }
    const conflicts: Shown = { ...ripe([]), more: { mergeable: "CONFLICTING" } }
    const botRunning: Shown = { comments: [], checks: [UNIT, posted("Review bot", "PENDING", "review-bot[bot]")], more: {} }
    expect(await Promise.all([running, red, conflicts, botRunning].map(lookedOnce))).toEqual([[], [], [], []])
  })

  test("nothing is mailed to the Tendy when an ask goes out", async () => {
    const { g, me } = await watched(ASK, RESOLVE)
    posting(g, 1)
    await look(g, ripe([]))
    expect([postsSeen(g), lettersTo(g, me)]).toEqual([[ASK], []])
  })

  test("a failed answer is asked again 15 minutes after the failure and not at 14", async () => {
    expect(await lookedOnce(ripe([asked("A1", at(-1)), said("F1", at(0), FAILED)]))).toEqual([ASK])
    expect(await lookedOnce(ripe([asked("A1", at(0)), said("F1", at(1), FAILED)]))).toEqual([])
  })

  test("three failures end in one resolve and no fourth ask, and the resolve goes out once", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 2)
    await look(g, ripe(THREE_FAILED))
    await look(g, ripe([...THREE_FAILED, { id: "R", author: { __typename: "User", login: TEND }, body: RESOLVE, createdAt: at(15) }]))
    await look(g, ripe(THREE_FAILED))
    expect(postsSeen(g)).toEqual([RESOLVE])
  })

  test("a rate limit is resolved at once, without waiting on checks, conflicts or the bot's own check", async () => {
    const limited: Shown = { comments: [asked("A1", at(-5)), said("L1", at(-4), LIMITED)], checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), posted("Review bot", "PENDING", "review-bot[bot]")], more: { mergeable: "CONFLICTING" } }
    expect(await lookedOnce(limited)).toEqual([RESOLVE])
  })

  test("a real answer stops the asks and resolves nothing", async () => {
    expect(await lookedOnce(ripe([asked("A1", at(-20)), said("W", at(-19), ANSWERED)]))).toEqual([])
  })

  test("words about a rate limit that are not the bot's first answer to an ask resolve nothing", async () => {
    const later = ripe([asked("A1", at(-20)), said("W", at(-19), ANSWERED), said("N", at(-10), "This change adds a rate limit to the kettle's API.")])
    const unasked = ripe([said("N", at(-10), "This change adds a rate limit to the kettle's API.")])
    expect([await lookedOnce(later), await lookedOnce(unasked)]).toEqual([[], [ASK]])
  })

  test("another bot saying it is rate limited after an ask is not the review bot's answer: nothing is resolved", async () => {
    const other = ripe([asked("A1", at(-20)), { id: "O", author: { __typename: "Bot", login: "coverage-bot" }, body: LIMITED, createdAt: at(-19) }])
    expect(await lookedOnce(other)).toEqual([])
  })

  test("the old report's sequence, a failure, an ask again, then a rate limit, ends in the resolve", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 2)
    await look(g, ripe([asked("A1", at(-20)), said("F1", at(-19), FAILED)]))
    await look(g, ripe([asked("A1", at(-20)), said("F1", at(-19), FAILED), asked("A2", at(15)), said("L2", at(16), LIMITED)]))
    expect(postsSeen(g)).toEqual([ASK, RESOLVE])
  })

  test("a new head starts the count again", async () => {
    const newHead: Shown = { ...ripe(THREE_FAILED), more: { headRefOid: head(1, 2), commits: { nodes: [{ commit: { committedDate: at(-6), statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: [UNIT] } } } }] } } }
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 1)
    await look(g, newHead)
    expect(postsSeen(g)).toEqual([ASK])
  })

  test("a Tend started between a failure and its retry, with nothing kept, still retries 15 minutes after the failure, read from the pull request", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 1)
    const failed = ripe([asked("A1", at(0)), said("F1", at(1), FAILED)])
    await look(g, failed)
    await look(g, failed)
    expect(postsSeen(g)).toEqual([ASK])
  })

  test("two looks at once post one ask", async () => {
    const { g, call } = await watched(ASK, RESOLVE)
    posting(g, 2)
    await g.advance(WATCH_LOOK_MS - 60_000)
    show(g, ripe([]))
    show(g, ripe([]))
    const both = await Promise.all([call("pr.askBot"), call("pr.askBot")])
    expect(postsSeen(g)).toEqual([ASK])
    expect(both.map((one) => doneOf(one).posted === null).sort()).toEqual([false, true])
  })

  test("pr.askBot asked by hand where no ask is due posts nothing and says why in one line", async () => {
    const { g, call } = await watched(ASK, RESOLVE)
    posting(g, 1)
    await g.advance(WATCH_LOOK_MS - 60_000)
    show(g, ripe([asked("A1", at(-20)), said("W", at(-19), ANSWERED)]))
    const ask = doneOf(await call("pr.askBot"))
    expect([ask.posted, String(ask.done), postsSeen(g)]).toEqual([null, `#1: the review bot answered the ask at ${head(1, 1).slice(0, 7)}; nothing was posted`, []])
  })

  test("pr.resolveBot called by hand with the review ask set and no resolve due still posts the resolve comment once per head, as the narrow resolve it always was", async () => {
    const { g, call } = await watched(ASK, RESOLVE)
    posting(g, 1)
    await g.advance(WATCH_LOOK_MS - 60_000)
    const answeredHere = ripe([asked("A1", at(-20)), said("W", at(-19), ANSWERED)])
    show(g, answeredHere)
    const first = doneOf(await call("pr.resolveBot"))
    show(g, answeredHere)
    const again = doneOf(await call("pr.resolveBot"))
    expect([first.posted === null, again.posted, String(again.done), postsSeen(g)]).toEqual([false, null, `#1: the review bot was already asked at ${head(1, 1).slice(0, 7)}; nothing was posted`, [RESOLVE]])
  })

  test("pr.askBot says it applies the whole rule, and pr.resolveBot keeps its words from before the review ask", () => {
    expect(pr.tools.askBot?.says).toContain("one of the three")
    expect(pr.tools.resolveBot?.says).toBe("Ask the review bot to resolve its threads: posts exactly the comment the person's pr.botNudge setting names, once per head; asked again at the same head it posts nothing and says so.")
  })

  test("the review ask is refused where it is typed unless it names the bot with @ once, in one line that says what to write; empty stays allowed", () => {
    const refuses = pr.settings.find((one) => one.id === "pr.botAsk")?.refuses ?? (() => "no such setting")
    const line = "Name the review bot once with @, as in \"@lint-owl review\"."
    expect(["", "@lint-owl review", "please review", "@lint-owl @spell-cat review"].map(refuses)).toEqual([null, null, line, line])
  })

  test("with the resolve ask empty, three failures end with nothing posted and the tool saying why", async () => {
    const { g, me, call } = await watched(ASK, "")
    posting(g, 1)
    await look(g, ripe(THREE_FAILED))
    show(g, ripe(THREE_FAILED))
    const resolve = await call("pr.resolveBot")
    expect([postsSeen(g), lettersTo(g, me)]).toEqual([[], []])
    expect(resolve.kind === "refused" ? resolve.refusal.why : "").toContain("pr.botNudge is empty")
  })

  test("a refused ask tells the holder once for that head", async () => {
    const { g, me } = await watched(ASK, RESOLVE)
    g.world.http.respond("POST", COMMENTS, status(403, [], "{}"))
    await look(g, ripe([]))
    await look(g, ripe([]))
    const letters = lettersTo(g, me)
    expect([postsSeen(g).length, letters.length]).toEqual([1, 1])
    expect(letters[0]).toStartWith(`The review bot was not asked for a review on ${LINK} at ${head(1, 1).slice(0, 7)}: `)
  })
})

const person = (id: string, when: string, body: string): Json => ({ id, author: { __typename: "User", login: "kim" }, body, createdAt: when })

const tendSaidResolve = (when: string): Json => ({ id: "R0", author: { __typename: "User", login: TEND }, body: RESOLVE, createdAt: when })

const LONG = " The change moves the upload into its own module and keeps the old path for one release.".repeat(8)

describe("where the code cannot be sure what the review bot answered, it posts nothing", () => {
  test("a real review whose first line speaks of rate limiting is an answer, not a rate limit: nothing is resolved", async () => {
    const review = `Walkthrough: this pull request adds rate limiting to the upload endpoint.${LONG}`
    expect(await lookedOnce(ripe([asked("A1", at(-20)), said("W", at(-19), review)]))).toEqual([])
  })

  test("a long reply that only says further down that it is rate limited is read as an answer", async () => {
    expect(await lookedOnce(ripe([asked("A1", at(-20)), said("W", at(-19), `Actionable comments posted: 3.${LONG}\nReview rate limited`)]))).toEqual([])
  })

  test("a short status line that says the review is rate limited is still resolved at once", async () => {
    expect(await lookedOnce(ripe([asked("A1", at(-20)), said("L", at(-19), "> Review rate limited\nThe next review is possible in 40 minutes.")]))).toEqual([RESOLVE])
  })

  test("when a person names the bot between Tend's ask and the bot's next comment, that comment is not read as the reply: no retry and no resolve", async () => {
    const crossed = ripe([asked("A1", at(-20)), person("P", at(-18), "@review-bot should the client back off here?"), said("B", at(-17), "On a 429 the client is rate limited and should back off.")])
    expect(await lookedOnce(crossed)).toEqual([])
  })

  test("an answer that suggests the words please try again in a message is not a failure: it is not asked again", async () => {
    expect(await lookedOnce(ripe([asked("A1", at(-29)), said("W", at(-28), "Suggestion: show `Upload failed, please try again` to the person.")]))).toEqual([])
  })

  test("asks with the words the setting held before still count: three failed asks end in the resolve, not a fresh ask", async () => {
    const { g } = await watched("@review-bot full review", RESOLVE)
    posting(g, 1)
    await look(g, ripe(THREE_FAILED))
    expect(postsSeen(g)).toEqual([RESOLVE])
  })

  test("a person's own ask with the setting's words counts as asked: Tend does not ask on top of it", async () => {
    expect(await lookedOnce(ripe([person("P", at(-20), ASK)]))).toEqual([])
  })

  test("a head pushed long after it was committed does not inherit the old head's rate limit: the old ask still counts, its answer is not read, and nothing is posted", async () => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 1)
    show(g, { comments: [], checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED], more: {} })
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    const later: Shown = { comments: [asked("A1", at(19)), said("L", at(20), LIMITED)], checks: [UNIT, BOT_FAILED], more: { headRefOid: head(1, 2), commits: { nodes: [{ commit: { committedDate: at(-29), statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: [UNIT, BOT_FAILED] } } } }] } } }
    await look(g, later)
    expect(postsSeen(g)).toEqual([])
  })

  test("with a full page of comments nothing is asked, and the tool says why", async () => {
    const full = ripe(Array.from({ length: 100 }, (_, n) => person(`P${n}`, at(-29), `note ${n}`)))
    expect(await lookedOnce(full)).toEqual([])
    const { g, call } = await watched(ASK, RESOLVE)
    await g.advance(WATCH_LOOK_MS - 60_000)
    show(g, full)
    expect(String(doneOf(await call("pr.askBot")).done)).toContain("100 comments")
  })

  test("with more checks than GitHub lists nothing is asked, and the tool says why", async () => {
    const cut: Shown = { ...ripe([]), more: { commits: { nodes: [{ commit: { committedDate: PUSHED, statusCheckRollup: { state: "SUCCESS", contexts: { pageInfo: { hasNextPage: true }, nodes: [UNIT] } } } }] } } }
    expect(await lookedOnce(cut)).toEqual([])
    const { g, call } = await watched(ASK, RESOLVE)
    await g.advance(WATCH_LOOK_MS - 60_000)
    show(g, cut)
    expect(String(doneOf(await call("pr.askBot")).done)).toContain("more checks than GitHub lists")
  })

  test("an address in the ask does not name a bot: the @ starts the words or follows a space", () => {
    const refuses = pr.settings.find((one) => one.id === "pr.botAsk")?.refuses ?? (() => "no such setting")
    expect([refuses("review please, mail me@lint-owl.com"), refuses("please @lint-owl review")]).toEqual(["Name the review bot once with @, as in \"@lint-owl review\".", null])
  })

  test("a short reply that uses the phrase inside a sentence is an answer: nothing is resolved", async () => {
    expect(await lookedOnce(ripe([asked("A1", at(-20)), said("W", at(-19), "Rate limit exceeded errors are handled in this file, looks good")]))).toEqual([])
  })

  test("a person naming the bot in brackets between the ask and its answer is asking it: the answer about a rate limit resolves nothing", async () => {
    const crossed = ripe([asked("A1", at(-20)), person("P", at(-18), "Should the client back off here (@review-bot)?"), said("B", at(-17), "Yes: when rate limited by a 429 the client should wait.")])
    expect(await lookedOnce(crossed)).toEqual([])
  })

  test("the bot is named after a bracket, and not inside an address", () => {
    const refuses = pr.settings.find((one) => one.id === "pr.botAsk")?.refuses ?? (() => "no such setting")
    expect([refuses("(@lint-owl) review"), refuses("review, mail me@lint-owl.com"), refuses("review, see notes_@lint-owl")]).toEqual([null, "Name the review bot once with @, as in \"@lint-owl review\".", "Name the review bot once with @, as in \"@lint-owl review\"."])
  })

  const pushedLate = async (more: readonly Json[]): Promise<readonly string[]> => {
    const { g } = await watched(ASK, RESOLVE)
    posting(g, 1)
    show(g, { comments: [], checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED], more: {} })
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    const failedThrice = [asked("A1", at(16)), said("F1", at(17), FAILED), asked("A2", at(19)), said("F2", at(20), FAILED), asked("A3", at(22)), said("F3", at(23), FAILED), ...more]
    const late: Shown = { comments: failedThrice, checks: [UNIT, BOT_FAILED], more: { headRefOid: head(1, 2), commits: { nodes: [{ commit: { committedDate: at(-29), statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: [UNIT, BOT_FAILED] } } } }] } } }
    await look(g, late)
    return postsSeen(g)
  }

  test("three failed asks made before Tend first saw a head still count: no fourth ask, and a resolve already posted is not posted again", async () => {
    expect(await pushedLate([])).toEqual([])
    expect(await pushedLate([tendSaidResolve(at(24))])).toEqual([])
  })

  const skewed = async (offsetMinutes: number): Promise<readonly (readonly string[])[]> => {
    const gh = (minutes: number): string => at(minutes + offsetMinutes)
    const { g, me } = await watched(ASK, RESOLVE)
    posting(g, 1)
    show(g, { comments: [], checks: [run("unit", "IN_PROGRESS", null, "ci-runner"), BOT_FAILED], more: {} })
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    const newHead = (comments: readonly Json[]): Shown => ({ comments, checks: [UNIT, BOT_FAILED], more: { headRefOid: head(1, 2), commits: { nodes: [{ commit: { committedDate: gh(-29), statusCheckRollup: { state: "PENDING", contexts: { pageInfo: { hasNextPage: false }, nodes: [UNIT, BOT_FAILED] } } } }] } } })
    const oldHeads = [asked("A1", gh(16)), said("L1", gh(17), LIMITED)]
    show(g, newHead(oldHeads))
    await g.advance(WATCH_LOOK_MS)
    await g.acted()
    const atFirstLook = [...postsSeen(g), ...lettersTo(g, me)]
    await look(g, newHead([...oldHeads, asked("A2", gh(31)), said("L2", gh(32), LIMITED)]))
    return [atFirstLook, postsSeen(g)]
  }

  test("with this machine's clock an hour behind or an hour ahead of GitHub's, the old head's rate limit is not read at the new head (nothing is posted or tried at the first look), and a reply made after the first look is", async () => {
    expect([await skewed(60), await skewed(-60)]).toEqual([
      [[], [RESOLVE]],
      [[], [RESOLVE]],
    ])
  })
})

