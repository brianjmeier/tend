import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { speakably } from "../../../../packages/protocol/src/errors"
import { askCountsOf } from "../../../../packages/protocol/src/session-ask"
import type { TendBoardSession } from "../../../../packages/protocol/src/client"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { SignInStillChecking, type SignInStatus } from "../conversations/agent-accounts"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot, type SessionRecord } from "../state/state-document"
import { tendyIn } from "../state/tendies"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { openStateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { createSessionHost } from "./session-host"
import type { SignInAccounts } from "./sign-in-asks"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
const directories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  await runtime.dispose()
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const GOOD_CODE = "good-code-1234"
const SLOW_CODE = "slow-code-1234"
const SIGNED_OUT_WORDS = "Claude Code (your own account) is signed out on this machine."
const SIGN_IN_QUESTION = "Sign in to Claude Code (your own account): open the sign-in page, sign in there, and paste the code it shows."
const MOVED = { waits: false, assumption: "Work goes on with Pi (your own account)." } as const
const NOTICE = { program: "claude-code", account: "own", accountWords: "your own account" } as const

const tokenOf = (id: string): string => id.padEnd(32, id)

const sessionOf = (id: string, root: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: `Worker ${id}`,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: tokenOf(id),
  launch: { executable: "sh", cwd: root },
  card: { station: null, agent: null },
  asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: {
    kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
    program: id === "s3" ? "pi" : "claude-code",
    configured: { account: "own" },
    sessionFile: `/state/${id}.jsonl`,
    summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 },
  },
})

const fakeAccounts = () => {
  const runs = new Map<string, { url: string; status: SignInStatus; settled: ReturnType<typeof Promise.withResolvers<SignInStatus>>; answered: boolean }>()
  const listeners: ((program: string, account: string) => void)[] = []
  const begun: string[] = []
  const signedIn: string[] = []
  const marks: { program: string; account: string; window: string; until: string | null }[] = []
  let refusal: string | undefined
  let pendingKey: string | undefined
  const finish = (key: string, status: SignInStatus): void => {
    const run = runs.get(key)!
    run.status = status
    run.settled.resolve(status)
    if (pendingKey === key) pendingKey = undefined
  }
  const accounts: SignInAccounts = {
    beginSignIn: async (program, name) => {
      if (refusal !== undefined) return speakably(refusal)
      const key = `run-${begun.length + 1}`
      const url = `https://claude.ai/oauth/authorize?state=${key}`
      runs.set(key, { url, status: { state: "pending" }, settled: Promise.withResolvers<SignInStatus>(), answered: false })
      begun.push(`${program}/${name}`)
      pendingKey = key
      return { key, url }
    },
    pendingSignIn: async () => (pendingKey === undefined ? null : { key: pendingKey, url: runs.get(pendingKey)!.url }),
    completeSignIn: async (key, code) => {
      const run = runs.get(key) ?? speakably("No sign-in is known under that key.")
      if (run.status.state === "signed-in" || run.status.state === "failed") return speakably("That sign-in has already ended.")
      if (run.answered) throw new SignInStillChecking()
      run.answered = true
      await Promise.resolve()
      if (code === SLOW_CODE) {
        run.status = { state: "checking", startOver: true }
        return run.status
      }
      if (code !== GOOD_CODE) {
        finish(key, { state: "failed", detail: "invalid code" })
        return run.status
      }
      finish(key, { state: "signed-in" })
      signedIn.push("claude-code/own")
      for (const listener of listeners) listener("claude-code", "own")
      return run.status
    },
    signInSettled: (key) => runs.get(key)!.settled.promise,
    exhaustedAt: () => marks,
  }
  return {
    accounts,
    begun,
    signedIn,
    marks,
    end: (key: string) => { finish(key, { state: "failed", detail: "ended" }) },
    signIn: (key: string) => { finish(key, { state: "signed-in" }) },
    refuse: (words: string | undefined) => { refusal = words },
    signInFromSettings: () => { for (const listener of listeners) listener("claude-code", "own") },
    onSignedIn: (listener: (program: string, account: string) => void) => { listeners.push(listener) },
  }
}

const world = async (ids: readonly string[] = ["s1"], machineId = "local") => {
  const root = await temporary.create("tend-sign-in-asks-")
  directories.push(root)
  const clock = testClock({ startsAt: Date.parse("2026-10-21T14:02:00.000Z") })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory: join(root, "state") })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [{ ...stationRecordOf("workers", { title: "Workers" }), sessions: ids.map((id) => sessionOf(id, root)) }],
  }))
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock, scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock", machineId })
  const accounts = fakeAccounts()
  host.wireAccounts(accounts.accounts)
  const closing: Promise<void>[] = []
  accounts.onSignedIn((program, account) => { closing.push(host.accountSignedIn(program, account)) })
  const closed = async (): Promise<void> => { await Promise.all(closing) }
  const stored = (id: string) => tendyIn(writer.current(), id)!.session
  const wired = (id: string) => projectSnapshot(writer.current()).stations[0]!.sessions.find((session) => session.id === id) as unknown as TendBoardSession
  const widget = (id: string): string => {
    const run = stored(id).run
    const shapes = run?.kind === "conversation" ? Object.values(run.boards ?? {}).flatMap((board) => board.shapes) : []
    const shape = shapes.find((candidate) => candidate.id === "tend-asks")
    return shape?.kind === "html" ? shape.html : ""
  }
  const mailed = (id: string) => (stored(id).mail?.messages ?? []).map((message) => message.body)
  return { host, accounts, stored, wired, widget, mailed, closed }
}

test("signed out with a free rung: the worker's session holds one open sign-in question that does not wait, in the exact words, and its page has the code field and the button but no address", async () => {
  const { host, stored, wired, widget, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: MOVED })
  const asks = stored("s1").asks
  expect(asks).toHaveLength(1)
  const ask = asks[0]!
  expect(ask.raisedBy).toEqual({ kind: "tend", purpose: { kind: "sign-in", machine: "local", program: "claude-code", account: "own" } })
  expect(ask.context).toBe(SIGNED_OUT_WORDS)
  expect(ask.questions).toEqual([{ question: SIGN_IN_QUESTION, options: [], answer: { kind: "secret" } }])
  expect(ask.wait).toEqual(MOVED)
  expect(wired("s1").conversation!.asks).toEqual({ waiting: 0, open: 1 })
  const html = widget("s1")
  expect(html).toContain('type="password" name="q0-own"')
  expect(html).toContain(`id="open-${ask.id}"`)
  expect(html).toContain("Open the sign-in page")
  expect(html).not.toContain("claude.ai")
  expect(html).not.toContain("https://")
  expect(accounts.begun).toEqual(["claude-code/own"])
})

test("signed out with no free rung: the question waits and the session needs the person", async () => {
  const { host, stored, wired } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  expect(stored("s1").asks[0]!.wait).toEqual({ waits: true })
  expect(wired("s1").conversation!.asks).toEqual({ waiting: 1, open: 1 })
})

test("a second signed-out event for the same account on the same session raises no second question and starts no second sign-in", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  expect(stored("s1").asks).toHaveLength(1)
  expect(accounts.begun).toHaveLength(1)
})

test("a sign-in the account cannot start still raises the question, with the refusal in its context, and answering retries the sign-in", async () => {
  const { host, stored, accounts } = await world()
  accounts.refuse("Claude Code is not installed on this machine.")
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  expect(ask.context).toBe(`${SIGNED_OUT_WORDS} Claude Code is not installed on this machine.`)
  await expect(host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })).rejects.toThrow("That sign-in ended; open the sign-in page again. Claude Code is not installed on this machine.")
  accounts.refuse(undefined)
  await expect(host.userVerbs().askOpen("s1", ask.id, null)).resolves.toEqual({ url: "https://claude.ai/oauth/authorize?state=run-1" })
})

test("askOpen gives the pending run's address, and a fresh one once that run ended", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  expect(await host.userVerbs().askOpen("s1", ask.id, null)).toEqual({ url: "https://claude.ai/oauth/authorize?state=run-1" })
  expect(await host.userVerbs().askOpen("s1", ask.id, null)).toEqual({ url: "https://claude.ai/oauth/authorize?state=run-1" })
  accounts.end("run-1")
  expect(await host.userVerbs().askOpen("s1", ask.id, null)).toEqual({ url: "https://claude.ai/oauth/authorize?state=run-2" })
  expect(accounts.begun).toHaveLength(2)
})

test("askOpen refuses a question that is not a sign-in, one that is answered, and one that is not there", async () => {
  const { host, stored } = await world()
  const agent = await host.agentVerbs("s1", tokenOf("s1")).ask({ context: "c", questions: [{ question: "Which?", options: [] }], waits: true })
  await expect(host.userVerbs().askOpen("s1", agent.ask, null)).rejects.toThrow("That question has no page to open.")
  await expect(host.userVerbs().askOpen("s1", "ask:none", null)).rejects.toThrow("That question has no page to open.")
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const signIn = stored("s1").asks.find((ask) => ask.raisedBy.kind === "tend")!
  await host.userVerbs().answerAsk("s1", { ask: signIn.id, values: [GOOD_CODE], source: { kind: "verb" } })
  await expect(host.userVerbs().askOpen("s1", signIn.id, null)).rejects.toThrow("That question has no page to open.")
})

test("a good code signs in: the question settles as Signed in, the stored answer is not the code, the sign-in completes, and the agent hears nothing", async () => {
  const { host, stored, wired, mailed, accounts, widget } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  await host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })
  const answered = stored("s1").asks[0]!.answer!
  expect(answered.values).toEqual(["Signed in"])
  expect(answered.delivery.kind).toBe("delivered")
  expect(JSON.stringify(stored("s1"))).not.toContain(GOOD_CODE)
  expect(accounts.signedIn).toEqual(["claude-code/own"])
  expect(mailed("s1")).toEqual([])
  expect(askCountsOf(stored("s1").asks)).toEqual({ waiting: 0, open: 0 })
  expect(wired("s1").conversation!.asks).toEqual({ waiting: 0, open: 0 })
  expect(widget("s1")).toContain("Signed in")
  expect(widget("s1")).not.toContain(GOOD_CODE)
})

test("a bad code is refused in words, the question stays open, and a new sign-in is started for the next try", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  await expect(host.userVerbs().answerAsk("s1", { ask: ask.id, values: ["wrong-code"], source: { kind: "verb" } })).rejects.toThrow(
    "Claude Code did not accept that code: invalid code. Open the sign-in page again and paste the new code.",
  )
  expect(stored("s1").asks[0]!.answer).toBeNull()
  expect(accounts.begun).toHaveLength(2)
  expect(await host.userVerbs().askOpen("s1", ask.id, null)).toEqual({ url: "https://claude.ai/oauth/authorize?state=run-2" })
  expect(accounts.begun).toHaveLength(2)
  await host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })
  expect(stored("s1").asks[0]!.answer!.values).toEqual(["Signed in"])
})

test("a sign-in that ended is replaced and the answer refused, leaving the question open", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  accounts.end("run-1")
  await expect(host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })).rejects.toThrow("That sign-in ended; open the sign-in page again.")
  expect(stored("s1").asks[0]!.answer).toBeNull()
  expect(accounts.begun).toHaveLength(2)
})

test("one expiry is one question: a second session signed out on the same account raises none, and a sign-in from Settings settles it, leaving other questions alone", async () => {
  const { host, stored, wired, accounts, closed } = await world(["s1", "s2"])
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  await host.signedOut({ sessionId: "s2", ...NOTICE, wait: MOVED })
  expect(stored("s2").asks).toEqual([])
  const other = await host.agentVerbs("s2", tokenOf("s2")).ask({ context: "c", questions: [{ question: "Which?", options: [] }], waits: false, assumption: "A" })
  accounts.signInFromSettings()
  await closed()
  const signIn = stored("s1").asks.find((ask) => ask.raisedBy.kind === "tend")!
  expect(signIn.answer!.values).toEqual(["Signed in"])
  expect(signIn.answer!.delivery.kind).toBe("delivered")
  expect(stored("s2").asks.find((ask) => ask.id === other.ask)!.answer).toBeNull()
  expect(wired("s1").conversation!.asks).toEqual({ waiting: 0, open: 0 })
  expect(wired("s2").conversation!.asks).toEqual({ waiting: 0, open: 1 })
})

test("once its question is settled, the account's next expiry raises a new one", async () => {
  const { host, stored, closed } = await world(["s1", "s2"])
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  await host.userVerbs().answerAsk("s1", { ask: stored("s1").asks[0]!.id, values: [GOOD_CODE], source: { kind: "verb" } })
  await closed()
  await host.signedOut({ sessionId: "s2", ...NOTICE, wait: { waits: true } })
  expect(stored("s2").asks.map((ask) => ask.answer)).toEqual([null])
})

test("an account the sign-in check finds signed out raises one question across the two sessions wearing it, and none for an account no session wears", async () => {
  const { host, stored, accounts } = await world(["s1", "s2", "s3"])
  await host.accountSignedOut("claude-code", "own")
  await host.accountSignedOut("claude-code", "own")
  await host.accountSignedOut("claude-code", "spare")
  expect(["s1", "s2", "s3"].map((id) => stored(id).asks.length)).toEqual([1, 0, 0])
  const ask = stored("s1").asks[0]!
  expect(ask.raisedBy).toEqual({ kind: "tend", purpose: { kind: "sign-in", machine: "local", program: "claude-code", account: "own" } })
  expect(ask.context).toBe("Claude Code (own) is signed out on this machine.")
  expect(ask.wait).toEqual({ waits: true })
  expect(accounts.begun).toEqual(["claude-code/own"])
})

test("two signed-out events at once for one session and account raise exactly one question", async () => {
  const { host, stored, accounts } = await world()
  await Promise.all([
    host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } }),
    host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } }),
  ])
  expect(stored("s1").asks).toHaveLength(1)
  expect(accounts.begun).toHaveLength(1)
})

test("the question names the machine by its host, never by user@host", async () => {
  const { host, stored } = await world(["s1"], "brian@devbox")
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  expect(stored("s1").asks[0]!.context).toBe("Claude Code (your own account) is signed out on devbox.")
})

test("two codes at once: the one that finds the run already answered waits for it, and settles as Signed in when it signed in", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  const answer = () => host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })
  await Promise.all([answer(), answer()])
  expect(stored("s1").asks[0]!.answer!.values).toEqual(["Signed in"])
  expect(accounts.signedIn).toEqual(["claude-code/own"])
})

test("a code still being checked when the account offers a start over keeps the answer waiting for the sign-in's outcome", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  const answered = host.userVerbs().answerAsk("s1", { ask: ask.id, values: [SLOW_CODE], source: { kind: "verb" } })
  await Bun.sleep(0)
  expect(stored("s1").asks[0]!.answer).toBeNull()
  accounts.signIn("run-1")
  await answered
  expect(stored("s1").asks[0]!.answer!.values).toEqual(["Signed in"])
})

test("at boot a sign-in question whose account is no longer marked signed out is closed, and one still marked stays open", async () => {
  const { host, stored, accounts } = await world(["s1"])
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  accounts.marks.push({ program: "claude-code", account: "own", window: "signed_out", until: null })
  await host.reconcileSignIns()
  expect(stored("s1").asks[0]!.answer).toBeNull()
  accounts.marks.length = 0
  await host.reconcileSignIns()
  expect(stored("s1").asks[0]!.answer!.values).toEqual(["Closed: nothing was signed out any more."])
})

test("removing the account closes its open sign-in questions with the honest words", async () => {
  const { host, stored } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  await host.accountRemoved("claude-code", "own")
  expect(stored("s1").asks[0]!.answer!.values).toEqual(["Closed: the account was removed."])
  expect(stored("s1").asks[0]!.answer!.delivery.kind).toBe("delivered")
})

test("a sign-in that replaced the one the question showed refuses a code typed against the old page, and the next open shows the new address", async () => {
  const { host, stored, accounts } = await world()
  await host.signedOut({ sessionId: "s1", ...NOTICE, wait: { waits: true } })
  const ask = stored("s1").asks[0]!
  expect(await host.userVerbs().askOpen("s1", ask.id, null)).toEqual({ url: "https://claude.ai/oauth/authorize?state=run-1" })
  await accounts.accounts.beginSignIn("claude-code", "own")
  await expect(host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })).rejects.toThrow("That sign-in ended; open the sign-in page again.")
  expect(stored("s1").asks[0]!.answer).toBeNull()
  expect(await host.userVerbs().askOpen("s1", ask.id, null)).toEqual({ url: "https://claude.ai/oauth/authorize?state=run-2" })
  await host.userVerbs().answerAsk("s1", { ask: ask.id, values: [GOOD_CODE], source: { kind: "verb" } })
  expect(stored("s1").asks[0]!.answer!.values).toEqual(["Signed in"])
})

describe("a conversation that stopped starting on its own", () => {
  const REASON = "The agent program exited (1) before it could be probed. It said: claude: the install is broken"

  test("tells the person once on its session, in Tend's words with the reason, and nothing reaches the agent", async () => {
    const { host, stored, wired, mailed } = await world()
    await host.startFailed({ sessionId: "s1", reason: REASON })
    await host.startFailed({ sessionId: "s1", reason: REASON })

    const asks = stored("s1").asks
    expect(asks).toHaveLength(1)
    expect(asks[0]!.raisedBy).toEqual({ kind: "tend", purpose: { kind: "start-failed" } })
    expect(asks[0]!.context).toContain(REASON)
    expect(wired("s1").conversation!.asks).toEqual({ waiting: 1, open: 1 })

    await host.userVerbs().answerAsk("s1", { ask: asks[0]!.id, values: ["Understood"], source: { kind: "verb" } })
    expect(stored("s1").asks[0]!.answer!.delivery.kind).toBe("delivered")
    expect(mailed("s1")).toEqual([])
    await expect(host.userVerbs().askOpen("s1", asks[0]!.id, null)).rejects.toThrow("That question has no page to open.")
  })
})
