import { describe, expect, test } from "bun:test"

import { branchRef, endMarkerOf, gauge, outputBeforeMarker, parseBranch, parseCommitId, parseGroupId, parseMachineId, parseRefName, sleep, within, type Timers } from "./index"

const refusedAs = (parsed: unknown): string | null =>
  typeof parsed === "object" && parsed !== null && "kind" in parsed && parsed.kind === "refused" && "name" in parsed ? String(parsed.name) : null

describe("the names ports share", () => {
  test("a machine is letters, digits, `-` and `.`, starting and ending with a letter or digit, at most 64 long", () => {
    expect<unknown[]>([parseMachineId("devbox"), parseMachineId("mac-mini.local"), parseMachineId("a")]).toEqual(["devbox", "mac-mini.local", "a"])
    expect(["-devbox", "devbox.", "", "has space", "x".repeat(65)].map((text) => refusedAs(parseMachineId(text)))).toEqual(Array(5).fill("machine name"))
  })

  test("a branch is what git takes as one", () => {
    expect<unknown[]>([parseBranch("main"), parseBranch("brian/the-4325")]).toEqual(["main", "brian/the-4325"])
    const refused = ["-x", "HEAD", "a..b", "a@{1}", "@", "a.", "a b", "a~1", "a:b", "a/.hidden", "a.lock", "a//b", "a\\b"]
    expect(refused.map((text) => refusedAs(parseBranch(text)))).toEqual(Array(refused.length).fill("branch name"))
  })

  test("a full ref sits under refs/, and a branch's is refs/heads/<branch>", () => {
    expect(parseRefName("refs/tend/archive/one")).toBe("refs/tend/archive/one" as never)
    expect([refusedAs(parseRefName("heads/main")), refusedAs(parseRefName("refs/"))]).toEqual(["full ref name", "full ref name"])
    const branch = parseBranch("main")
    if (typeof branch !== "string") throw new Error("main is a branch")
    expect(branchRef(branch)).toBe("refs/heads/main" as never)
  })

  test("a commit is 40 lowercase hex digits, or 64", () => {
    expect<unknown[]>([parseCommitId("a".repeat(40)), parseCommitId("0".repeat(64))]).toEqual(["a".repeat(40), "0".repeat(64)])
    expect(["A".repeat(40), "a".repeat(39), "g".repeat(40)].map((text) => refusedAs(parseCommitId(text)))).toEqual(Array(3).fill("commit id"))
  })

  test("a process group id reads from its stored text `pgid@boot`, and nothing else does", () => {
    expect(parseGroupId("4242@1700000000")).toEqual({ pgid: 4242, boot: 1_700_000_000 } as never)
    expect(["4242", "x@1", "1@x", "@1"].map((text) => refusedAs(parseGroupId(text)))).toEqual(Array(4).fill("process group id"))
  })
})

describe("a sleep on the timers", () => {
  test("arms one timer for its delay and clears it when its signal ends it", async () => {
    const armed: number[] = []
    const cleared: unknown[] = []
    const timers: Timers = { setTimeout: (_callback, delayMs) => armed.push(delayMs), clearTimeout: (handle) => { cleared.push(handle) } }
    const stop = new AbortController()
    const sleeping = sleep(timers, 250, stop.signal)
    stop.abort("done")
    await expect(sleeping).rejects.toBe("done")
    expect([armed, cleared]).toEqual([[250], [1]])
  })
})

describe("work held to a limit", () => {
  const manual = (): { readonly timers: Timers; readonly fire: () => void; readonly cleared: unknown[] } => {
    const callbacks: (() => void)[] = []
    const cleared: unknown[] = []
    return { timers: { setTimeout: (callback) => callbacks.push(callback), clearTimeout: (handle) => { cleared.push(handle) } }, fire: () => callbacks.forEach((callback) => callback()), cleared }
  }

  test("work that answers in time is the answer, and its timer is cleared", async () => {
    const { timers, cleared } = manual()
    expect(await within(timers, 250, Promise.resolve("done"), () => "late")).toBe("done")
    expect(cleared).toEqual([1])
  })

  test("work still running at the limit is answered by what late says", async () => {
    const { timers, fire } = manual()
    const answer = within(timers, 250, new Promise<string>(() => {}), () => "late")
    fire()
    expect(await answer).toBe("late")
  })
})

describe("a gauge", () => {
  test("answers what its reading answers", () => {
    expect(gauge(() => 42)()).toBe(42)
  })

  test("answers unknown when its reading throws or is no number, and never throws", () => {
    const throwing = gauge(() => { throw new Error("Failed to get memory usage") })
    expect([throwing(), gauge(() => Number.NaN)(), gauge(() => Number.POSITIVE_INFINITY)(), gauge(() => -1)()]).toEqual([null, null, null, null])
  })
})

describe("a terminal's end marker", () => {
  test("a terminal leader's end marker is cut from the output wherever chunks split it, and nothing after it is passed on", () => {
    const marker = endMarkerOf("nonce-1")
    const bytes = (text: string) => new TextEncoder().encode(text)
    const text = (data: Uint8Array) => new TextDecoder().decode(data)
    const whole = `last words\r\n${marker}typed after`
    for (let split = 0; split <= whole.length; split += 1) {
      const scan = outputBeforeMarker(marker)
      const first = scan(bytes(whole.slice(0, split)))
      const second = first.ended ? { data: new Uint8Array(0), ended: true } : scan(bytes(whole.slice(split)))
      expect([text(first.data) + text(second.data), second.ended]).toEqual(["last words\r\n", true])
    }
    const scan = outputBeforeMarker(marker)
    expect(text(scan(bytes(endMarkerOf("nonce-2"))).data)).toBe(endMarkerOf("nonce-2"))
    expect([text(scan(bytes("\x1b]tend")).data), text(scan(bytes(" not a marker")).data)]).toEqual(["", "\x1b]tend not a marker"])
  })
})
