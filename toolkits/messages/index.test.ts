import { describe, expect, test } from "bun:test"

import { defineRole, done, queued, type Answer, type AskId, type Json, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import messages from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all" })

const planted = () => garden({ toolkits: [messages], roles: [role("talker", ["messages.mail", "messages.ask", "messages.withdraw"]), role("quiet", [])] })

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const tendyOf = (tend: Tend): TendyId => {
  const who = tend.caller.who
  if (who.kind !== "tendy") throw new Error("the test wears a Tendy")
  return who.tendy
}

const QUESTION: Json & { readonly question: string } = {
  question: "Ship the refunds page nightly?",
  options: [
    { label: "Nightly", consequence: "it runs at midnight", lean: true },
    { label: "Hourly", consequence: "it runs every hour", lean: false, whole: { label: "Hourly, everywhere", consequence: "every page runs hourly" } },
  ],
}

const raise = async (tend: Tend): Promise<AskId> => {
  const answer = await tend.call("messages.ask", { context: "choosing when refunds go out", questions: [QUESTION], wait: { kind: "blocks" } })
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks") throw new Error(`the ask was not queued: ${JSON.stringify(answer)}`)
  return answer.condition.on.asks[0]!
}

describe("messages.mail", () => {
  test("mails a Tendy named by its id as the caller, and answers what the mail owner answered", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const other = tendyOf(g.wear("quiet"))
    expect(await talker.call("messages.mail", { to: other, body: "the branch is pushed" })).toEqual(done("mailed", other))
    expect(g.record().mails).toEqual([{ by: talker.caller.who, to: other, body: "the branch is pushed" }])
  })

  test("a Tendy named by its name is mailed by its id", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const other = tendyOf(g.wear("quiet"))
    const name = g.roster.roster().entries.find((entry) => entry.id === other)!.name
    await talker.call("messages.mail", { to: name.toUpperCase(), body: "hello" })
    expect(g.record().mails.map((one) => one.to)).toEqual([other])
  })

  test("a name two Tendies share is refused naming both, and nothing is mailed", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const home = g.roster.roster().entries[0]!
    g.roster.put({ ...home, id: "t-twin-a" as TendyId, name: "twin", role: "quiet" as never, parent: g.home })
    g.roster.put({ ...home, id: "t-twin-b" as TendyId, name: "twin", role: "quiet" as never, parent: g.home })
    const answer = await talker.call("messages.mail", { to: "twin", body: "which of you?" })
    expect(kindOf(answer)).toBe("invalid")
    expect(answer.kind === "refused" ? answer.refusal.why : "").toContain("t-twin-a")
    expect(answer.kind === "refused" ? answer.refusal.why : "").toContain("t-twin-b")
    expect(g.record().mails).toEqual([])
  })

  test("a name no Tendy holds is refused unknown with the closest names, and nothing is mailed", async () => {
    const g = planted()
    const talker = g.wear("talker")
    g.wear("quiet")
    const answer = await talker.call("messages.mail", { to: "sprout 9", body: "anyone?" })
    expect(answer.kind === "refused" ? answer.refusal.kind : null).toEqual({ kind: "unknown", closest: expect.arrayContaining(["sprout 1", "sprout 2"]) })
    expect(g.record().mails).toEqual([])
  })

  test("mail to a Tendy that ended is refused as the mail owner refuses it", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const other = tendyOf(g.wear("quiet"))
    await g.leave(other, { kind: "person" })
    expect(kindOf(await talker.call("messages.mail", { to: other, body: "still there?" }))).toBe("gone")
    expect(g.record().mails).toEqual([])
  })

  test("an empty body is refused and nothing is mailed", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const other = tendyOf(g.wear("quiet"))
    for (const body of ["", "  \n"]) expect(kindOf(await talker.call("messages.mail", { to: other, body }))).toBe("invalid")
    expect(g.record().mails).toEqual([])
  })
})

describe("messages.ask", () => {
  test("raises the caller's own ask, which waits on the person", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const id = await raise(talker)
    const raisedAt = new Date(g.clock.now()).toISOString()
    expect(g.record().asks).toEqual([
      {
        id,
        from: tendyOf(talker),
        askedBy: "tendy",
        context: "choosing when refunds go out",
        questions: [
          {
            question: QUESTION.question,
            options: [
              { label: "Nightly", consequence: "it runs at midnight", lean: true, whole: null },
              { label: "Hourly", consequence: "it runs every hour", lean: false, whole: { label: "Hourly, everywhere", consequence: "every page runs hourly" } },
            ],
            several: false,
            ownWords: "none",
          },
        ],
        wait: { kind: "blocks" },
        raisedAt,
        answerBy: new Date(g.clock.now() + 3_600_000).toISOString(),
        field: { kind: "choice" },
      },
    ])
  })

  test("an ask on an assumption carries the assumption the caller works on meanwhile", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const answer = await talker.call("messages.ask", { context: "c", questions: [QUESTION], wait: { kind: "assumption", assumption: "nightly" } })
    expect(answer).toEqual(queued("the person to answer", { kind: "asks", asks: [g.record().asks[0]!.id] }))
    expect(g.record().asks[0]!.wait).toEqual({ kind: "assumption", assumption: "nightly" })
  })

  test("a wait whose assumption does not match its kind is refused and nothing is asked", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const waits: readonly Json[] = [{ kind: "blocks", assumption: "nightly" }, { kind: "assumption" }, { kind: "assumption", assumption: " " }, { kind: "later" }]
    for (const wait of waits) expect(kindOf(await talker.call("messages.ask", { context: "c", questions: [QUESTION], wait }))).toBe("invalid")
    expect(g.record().asks).toEqual([])
  })

  test("an ask is the caller's own whatever the input names: an asker field is refused", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const other = tendyOf(g.wear("quiet"))
    const extras: readonly { readonly [field: string]: Json }[] = [{ from: other }, { id: "ask-mine" }, { field: { kind: "secret" } }]
    for (const extra of extras) {
      expect(kindOf(await talker.call("messages.ask", { context: "c", questions: [QUESTION], wait: { kind: "blocks" }, ...extra }))).toBe("invalid")
    }
    expect(g.record().asks).toEqual([])
  })
})

describe("messages.withdraw", () => {
  test("withdraws the caller's own ask, once", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const id = await raise(talker)
    expect(await talker.call("messages.withdraw", { ask: id, why: "found it in the docs" })).toEqual(done("withdrawn", id))
    expect(kindOf(await talker.call("messages.withdraw", { ask: id, why: "again" }))).toBe("gone")
    expect(g.record().closes).toEqual([])
  })

  test("closes another Tendy's ask, its answeredElsewhere passed on in the caller's words", async () => {
    const g = planted()
    const asker = g.wear("talker")
    const closer = g.wear("talker")
    const id = await raise(asker)
    expect(await closer.call("messages.withdraw", { ask: id, why: "answered in the thread", answeredElsewhere: "Brian said nightly" })).toEqual(done("closed", id))
    expect(g.record().closes).toEqual([{ ask: id, why: "answered in the thread", answeredElsewhere: "Brian said nightly" }])
  })

  test("closes another Tendy's stale ask with no answeredElsewhere", async () => {
    const g = planted()
    const asker = g.wear("talker")
    const id = await raise(asker)
    await g.wear("talker").call("messages.withdraw", { ask: id, why: "the PR merged" })
    expect(g.record().closes).toEqual([{ ask: id, why: "the PR merged", answeredElsewhere: null }])
  })

  test("an ask no one raised is refused unknown", async () => {
    const g = planted()
    expect(kindOf(await g.wear("talker").call("messages.withdraw", { ask: "ask-never", why: "x" }))).toBe("unknown")
  })
})

describe("admission", () => {
  test("a role that does not pick a messages call is denied by the garden, and nothing is mailed, asked or closed", async () => {
    const g = planted()
    const talker = g.wear("talker")
    const id = await raise(talker)
    const quiet = g.wear("quiet")
    const inputs: readonly [string, Json][] = [
      ["messages.mail", { to: tendyOf(talker), body: "hi" }],
      ["messages.ask", { context: "c", questions: [QUESTION], wait: { kind: "blocks" } }],
      ["messages.withdraw", { ask: id, why: "stale" }],
    ]
    for (const [call, input] of inputs) {
      const answer = await quiet.call(call, input)
      expect(answer).toEqual({ kind: "refused", refusal: { kind: { kind: "denied" }, why: `quiet does not pick ${call}` } })
    }
    expect(g.record().mails).toEqual([])
    expect(g.record().asks.length).toBe(1)
    expect(g.record().closes).toEqual([])
  })
})
