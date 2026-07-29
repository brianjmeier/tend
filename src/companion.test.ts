import { expect, test } from "bun:test"
import { Cause, Deferred, Effect, Exit, Fiber } from "effect"
import { TEND_AGENT_CAPABILITY_FILE_ENV } from "./agent-bridge"
import {
  boundTranscript,
  extractPiRun,
  makeCompanionService,
  MAXIMUM_CONSULTS_PER_CONVERSATION,
  MAXIMUM_TRANSCRIPT_CHARACTERS,
  MAXIMUM_TRANSCRIPT_ENTRIES,
  MAXIMUM_TRANSCRIPT_ENTRY_CHARACTERS,
  parseCompanionReply,
  TEND_COMPANION_ENV,
  type CompanionProcessRequest,
  type CompanionProcessResult,
  type CompanionProcessRunner,
  type CompanionService,
} from "./companion"

const answer = (value: unknown): string =>
  `${JSON.stringify({
    type: "message_end",
    message: { role: "assistant", content: [{ type: "text", text: JSON.stringify(value) }] },
  })}\n`

const scribe = {
  id: "scribe",
  sessionId: "worker-1",
  basePrompt: "You keep the board for the session you accompany.",
} as const

interface RecordingRunner extends CompanionProcessRunner {
  readonly requests: CompanionProcessRequest[]
}

const recordingRunner = (
  respond: (
    request: CompanionProcessRequest,
    index: number,
  ) => Effect.Effect<CompanionProcessResult, unknown> = () =>
    Effect.succeed({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
): RecordingRunner => {
  const requests: CompanionProcessRequest[] = []
  return {
    requests,
    run: (request) =>
      Effect.suspend(() => {
        requests.push(request)
        return respond(request, requests.length - 1)
      }),
  }
}

const withService = <A>(
  options: Parameters<typeof makeCompanionService>[0],
  use: (service: CompanionService) => Effect.Effect<A, unknown>,
): Promise<A> =>
  Effect.runPromise(
    Effect.scoped(makeCompanionService(options).pipe(Effect.flatMap(use))),
  )

const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
  Exit.isFailure(exit)
    ? (Cause.failureOption(exit.cause) as { value?: unknown }).value
    : undefined

const sessionIdOf = (request: CompanionProcessRequest): string | undefined => {
  const index = request.argv.indexOf("--session-id")
  return index < 0 ? undefined : request.argv[index + 1]
}

const localHome = () =>
  Effect.succeed({ workingDirectory: "/Users/brian/dev/project" })

test("a consult answers with the single JSON object the companion returned", async () => {
  const runner = recordingRunner()
  const reply = await withService(
    { locate: localHome, runner },
    (service) => service.companion(scribe).consult("Draw the board."),
  )

  expect(reply.value).toEqual({ ok: true })
  expect(runner.requests).toHaveLength(1)
  const [request] = runner.requests
  expect(request!.argv[0]).toBe("pi")
  expect(request!.argv).toContain(scribe.basePrompt)
  expect(request!.argv.at(-1)).toContain("Draw the board.")
  expect(request!.cwd).toBe("/Users/brian/dev/project")
})

test("the consult subprocess carries the recursion guard", async () => {
  const runner = recordingRunner()
  await withService({ locate: localHome, runner }, (service) =>
    service.companion(scribe).consult("Draw the board."),
  )

  expect(runner.requests[0]!.env[TEND_COMPANION_ENV]).toBe("1")
})

test("consults and dispatches drain in the order they were enqueued", async () => {
  const started: string[] = []
  const gate = await Effect.runPromise(Deferred.make<void>())
  const runner = recordingRunner((request, index) =>
    Effect.sync(() => {
      started.push(String(request.argv.at(-1)).split("\n").at(4) ?? "")
    }).pipe(
      Effect.zipRight(index === 0 ? Deferred.await(gate) : Effect.void),
      Effect.as({ exitCode: 0, stdout: answer({ index }), stderr: "" }),
    ),
  )

  const order = await withService(
    { locate: localHome, runner },
    (service) =>
      Effect.gen(function* () {
        const companion = service.companion(scribe)
        const first = yield* Effect.fork(companion.consult("first"))
        // The dispatch returns as soon as it is enqueued, behind the consult
        // that is still running.
        yield* Effect.sleep("10 millis")
        yield* companion.dispatch("second")
        const third = yield* Effect.fork(companion.consult("third"))
        expect(started).toEqual(["first"])
        yield* Deferred.succeed(gate, undefined)
        yield* Effect.fiberIdWith(() => Effect.void)
        const firstReply = yield* Effect.fromFiber(first)
        const thirdReply = yield* Effect.fromFiber(third)
        return {
          started: [...started],
          firstReply: firstReply.value,
          thirdReply: thirdReply.value,
        }
      }),
  )

  expect(order.started).toEqual(["first", "second", "third"])
  expect(order.firstReply).toEqual({ index: 0 })
  expect(order.thirdReply).toEqual({ index: 2 })
})

test("the conversation is reused until it is rotated", async () => {
  const runner = recordingRunner()
  let minted = 0
  await withService(
    {
      locate: localHome,
      runner,
      generateConversationId: () => `conversation-${(minted += 1)}`,
    },
    (service) =>
      Effect.gen(function* () {
        const companion = service.companion(scribe)
        for (
          let consult = 0;
          consult <= MAXIMUM_CONSULTS_PER_CONVERSATION;
          consult += 1
        ) {
          yield* companion.consult(`consult ${consult}`)
        }
      }),
  )

  const conversations = runner.requests.map(
    (request) => request.argv[request.argv.indexOf("--session-id") + 1],
  )
  expect(conversations).toHaveLength(MAXIMUM_CONSULTS_PER_CONVERSATION + 1)
  expect(new Set(conversations.slice(0, MAXIMUM_CONSULTS_PER_CONVERSATION))).toEqual(
    new Set(["conversation-1"]),
  )
  expect(conversations.at(-1)).toBe("conversation-2")
})

test("a companion on a remote home runs its consult over that home", async () => {
  const runner = recordingRunner()
  await withService(
    {
      locate: () =>
        Effect.succeed({
          workingDirectory: "/home/brian/monorepo",
          execution: {
            kind: "ssh" as const,
            host: "devbox",
            workingDirectory: "/home/brian/monorepo",
          },
        }),
      runner,
      capabilities: {
        prepareCompanion: () => Effect.die("a remote consult mints nothing"),
      },
    },
    (service) => service.companion(scribe).consult("Draw the board."),
  )

  const [request] = runner.requests
  expect(request!.execution?.host).toBe("devbox")
  expect(request!.cwd).toBe("/home/brian/monorepo")
  // The conversation lives where the session lives.
  expect(request!.prepareDirectory?.startsWith("/home/brian/monorepo")).toBe(
    true,
  )
  expect(request!.env[TEND_AGENT_CAPABILITY_FILE_ENV]).toBeUndefined()
})

test("a local consult carries a capability scoped to what the context granted", async () => {
  const grants: unknown[] = []
  const runner = recordingRunner()
  await withService(
    {
      locate: localHome,
      runner,
      capabilities: {
        prepareCompanion: (grant) =>
          Effect.sync(() => {
            grants.push(grant)
            return { capabilityFilePath: "/private/tend/companion.json" }
          }),
      },
    },
    (service) =>
      service
        .companion({ ...scribe, capabilities: ["board"] })
        .consult("Draw the board."),
  )

  expect(grants).toEqual([
    { sessionId: "worker-1", companionId: "scribe", capabilities: ["board"] },
  ])
  expect(runner.requests[0]!.env[TEND_AGENT_CAPABILITY_FILE_ENV]).toBe(
    "/private/tend/companion.json",
  )
})

test("a consult for a session that is gone fails without spawning anything", async () => {
  const runner = recordingRunner()
  const outcomes: unknown[] = []
  const exit = await Effect.runPromise(
    Effect.scoped(
      makeCompanionService({
        locate: () => Effect.succeed(undefined),
        runner,
        onOutcome: (outcome) =>
          Effect.sync(() => {
            outcomes.push(outcome.failure?.code)
          }),
      }).pipe(
        Effect.flatMap((service) =>
          Effect.exit(service.companion(scribe).consult("Draw the board.")),
        ),
      ),
    ),
  )

  expect(Exit.isFailure(exit)).toBe(true)
  expect(runner.requests).toHaveLength(0)
  expect(outcomes).toEqual(["companion-unavailable"])
})

test("an unparseable answer is retried, then reported as a failed consult", async () => {
  const runner = recordingRunner(() =>
    Effect.succeed({
      exitCode: 0,
      stdout: `${JSON.stringify({
        type: "message_end",
        message: { role: "assistant", content: [{ type: "text", text: "sure thing!" }] },
      })}\n`,
      stderr: "",
    }),
  )
  const exit = await withService({ locate: localHome, runner }, (service) =>
    Effect.exit(service.companion(scribe).consult("Draw the board.")),
  )

  expect(Exit.isFailure(exit)).toBe(true)
  expect(runner.requests).toHaveLength(3)
  expect(String(runner.requests[1]!.argv.at(-1))).toContain(
    "could not be parsed as JSON",
  )
})

test("a terminal model failure moves to the fallback model instead of retrying", async () => {
  const runner = recordingRunner((request) =>
    Effect.succeed(
      request.argv.includes("steady")
        ? { exitCode: 0, stdout: answer({ from: "steady" }), stderr: "" }
        : {
            exitCode: 1,
            stdout: `${JSON.stringify({ type: "error", error: "quota exhausted" })}\n`,
            stderr: "",
          },
    ),
  )
  const reply = await withService({ locate: localHome, runner }, (service) =>
    service
      .companion({
        ...scribe,
        runner: { kind: "pi", model: "fancy", fallbackModel: "steady" },
      })
      .consult("Draw the board."),
  )

  expect(reply.value).toEqual({ from: "steady" })
  expect(runner.requests).toHaveLength(2)
})

/* This test is named for the missing-binary case and used to model it as a
   *successful* run with exitCode 1, which made it assert `companion-reply-invalid`
   — a code production cannot raise for a missing binary. Production spawns
   through `Effect.try(Bun.spawn)`, so an absent `pi` is an ENOENT on the effect
   itself and the consult reports `companion-unavailable`. The fake could not
   produce that, so the one test that named the failure asserted the wrong
   answer. */
test("a failed consult is reported once and a later good one clears it", async () => {
  const outcomes: (string | undefined)[] = []
  let failing = true
  const runner = recordingRunner(() =>
    failing
      ? Effect.fail(
          Object.assign(new Error("spawn pi ENOENT"), { code: "ENOENT" }),
        )
      : Effect.succeed({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
  )
  await withService(
    {
      locate: localHome,
      runner,
      onOutcome: (outcome) =>
        Effect.sync(() => {
          outcomes.push(outcome.failure?.code)
        }),
    },
    (service) =>
      Effect.gen(function* () {
        const companion = service.companion(scribe)
        yield* Effect.exit(companion.consult("Draw the board."))
        failing = false
        yield* companion.consult("Draw the board.")
      }),
  )

  expect(outcomes).toEqual(["companion-unavailable", undefined])
})

/* Production has three out-of-band failure paths — the `mkdir`, the spawn, and
   the output read — and every one of them lands on `companion-unavailable`. No
   test ever made the runner fail, so none of the three was reachable and the
   whole error channel was unexercised. */
test("a runner that fails at all reports companion-unavailable", async () => {
  const runner = recordingRunner(() => Effect.fail(new Error("spawn pi ENOENT")))
  const exit = await withService({ locate: localHome, runner }, (service) =>
    Effect.exit(service.companion(scribe).consult("Draw the board.")),
  )

  expect(Exit.isFailure(exit)).toBe(true)
  expect(failureOf(exit)).toMatchObject({ code: "companion-unavailable" })
  // Out-of-band means out-of-band: one attempt, not three against a binary that
  // is not there.
  expect(runner.requests).toHaveLength(1)
})

/* The service `timeout` was never set by any test, so `Effect.timeout` could be
   deleted outright and the suite stayed green — a 90-second hang would simply
   have become an unbounded one. */
test("a consult that never answers is cut off and reported", async () => {
  const runner = recordingRunner(() => Effect.never)
  const exit = await withService(
    { locate: localHome, runner, timeout: "10 millis" },
    (service) => Effect.exit(service.companion(scribe).consult("Draw the board.")),
  )

  expect(failureOf(exit)).toMatchObject({ code: "companion-unavailable" })
})

/* DECIDED: a timeout falls back, an out-of-band failure does not.
   A model that hangs has failed to answer, which is what an in-band model error
   already means — and the fallback exists for exactly that. A spawn or mkdir
   failure is environmental: the binary is missing or the disk is unwritable,
   and running the same binary again with a different `--model` is latency
   spent on a guaranteed second failure. */
test("a model that hangs falls back to the next one", async () => {
  const runner = recordingRunner((request) =>
    request.argv.includes("fancy")
      ? Effect.never
      : Effect.succeed({
          exitCode: 0,
          stdout: answer({ from: "steady" }),
          stderr: "",
        }),
  )
  const reply = await withService(
    { locate: localHome, runner, timeout: "10 millis" },
    (service) =>
      service
        .companion({
          ...scribe,
          runner: { kind: "pi", model: "fancy", fallbackModel: "steady" },
        })
        .consult("Draw the board."),
  )

  expect(reply.value).toEqual({ from: "steady" })
  expect(runner.requests).toHaveLength(2)
})

test("a spawn failure does not burn the fallback model", async () => {
  const runner = recordingRunner(() => Effect.fail(new Error("spawn pi ENOENT")))
  const exit = await withService(
    { locate: localHome, runner },
    (service) =>
      Effect.exit(
        service
          .companion({
            ...scribe,
            runner: { kind: "pi", model: "fancy", fallbackModel: "steady" },
          })
          .consult("Draw the board."),
      ),
  )

  expect(failureOf(exit)).toMatchObject({ code: "companion-unavailable" })
  expect(runner.requests).toHaveLength(1)
})

/* Decision 5: redeclaring a companion with a changed definition rotates its
   conversation. The worker is keyed by session and companion id and closes over
   the definition it was started with, so without this a changed `basePrompt` is
   simply ignored — every later consult keeps running the prompt the companion
   was first declared with, on the same conversation, and nothing says so. */
test("redeclaring a companion with a changed definition runs the new one", async () => {
  const runner = recordingRunner()
  await withService({ locate: localHome, runner }, (service) =>
    Effect.gen(function* () {
      yield* service.companion(scribe).consult("Draw the board.")
      yield* service
        .companion({ ...scribe, basePrompt: "You keep the fleet board." })
        .consult("Draw the board.")
    }),
  )

  const [first, second] = runner.requests
  expect(first!.argv).toContain("You keep the board for the session you accompany.")
  expect(second!.argv).toContain("You keep the fleet board.")
  // A different agent answered the earlier turns, so they do not carry over.
  expect(sessionIdOf(second!)).not.toBe(sessionIdOf(first!))
})

test("redeclaring a companion with the same definition keeps its conversation", async () => {
  const runner = recordingRunner()
  await withService({ locate: localHome, runner }, (service) =>
    Effect.gen(function* () {
      yield* service.companion(scribe).consult("Draw the board.")
      yield* service.companion({ ...scribe }).consult("Draw the board.")
    }),
  )

  const [first, second] = runner.requests
  expect(sessionIdOf(second!)).toBe(sessionIdOf(first!))
})

test("releasing a session stops its companions and frees whoever was waiting", async () => {
  const gate = await Effect.runPromise(Deferred.make<void>())
  const runner = recordingRunner(() =>
    Deferred.await(gate).pipe(
      Effect.as({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
    ),
  )
  const exit = await withService({ locate: localHome, runner }, (service) =>
    Effect.gen(function* () {
      const companion = service.companion(scribe)
      const waiting = yield* Effect.fork(companion.consult("Draw the board."))
      yield* Effect.sleep("10 millis")
      yield* companion.dispatch("and again")
      yield* service.release("worker-1")
      return yield* Effect.fromFiber(waiting).pipe(Effect.exit)
    }),
  )

  expect(Exit.isFailure(exit)).toBe(true)
  // The queued dispatch never ran.
  expect(runner.requests).toHaveLength(1)
})

test("an invalid companion fails on the effect rather than throwing out of setup", async () => {
  const runner = recordingRunner()
  const exit = await withService({ locate: localHome, runner }, (service) =>
    Effect.exit(
      service
        .companion({ id: "scribe", sessionId: "worker-1", basePrompt: "  " })
        .consult("Draw the board."),
    ),
  )

  expect(Exit.isFailure(exit)).toBe(true)
  expect(runner.requests).toHaveLength(0)
})

test("the attached transcript is bounded the way the permission checker bounds one", () => {
  const bounded = boundTranscript(
    Array.from({ length: 200 }, (_, index) => `entry ${index}`),
  )

  expect(bounded).toContain("entry 199")
  expect(bounded).not.toContain("entry 139")
  expect(bounded!.split("\n\n")).toHaveLength(MAXIMUM_TRANSCRIPT_ENTRIES)
  /* One huge entry is cut by the ENTRY cap long before the total cap could
     apply, so asserting it against the total was ~10x of slack — the assertion
     held with MAXIMUM_TRANSCRIPT_CHARACTERS raised tenfold. Each cap is now
     checked against itself. */
  expect(
    boundTranscript([`${"x".repeat(40_000)}`])!.length,
  ).toBeLessThanOrEqual(MAXIMUM_TRANSCRIPT_ENTRY_CHARACTERS)
  // 60 entries of 1500 characters clears every entry cap and only the total
  // one can cut it: 60 x 1500 = 90000 against a 20000 ceiling.
  expect(
    boundTranscript(
      Array.from({ length: MAXIMUM_TRANSCRIPT_ENTRIES }, () => "y".repeat(1_500)),
    )!.length,
  ).toBeLessThanOrEqual(MAXIMUM_TRANSCRIPT_CHARACTERS)
})

/* `workerKey` joins session and companion id with a NUL, and `release` matches
   on that prefix. Both are correct and neither was guarded: every test used one
   session with one companion, so `\u0000` could become `-` and nothing noticed
   — while `release("worker-1")` would then take `worker-1-extra`'s companions
   with it, because `worker-1-extra-scribe` starts with `worker-1-`.

   The neighbour has to be chosen against the separator being attacked: with a
   dash, `worker-10` is *not* a collision (its key continues `0`, not `-`), so a
   test built on that pair proves nothing. A NUL cannot appear in a session id
   at all, which is exactly why it is the separator. */
test("releasing a session leaves a companion whose session id it prefixes alone", async () => {
  const gate = await Effect.runPromise(Deferred.make<void>())
  const runner = recordingRunner(() =>
    Deferred.await(gate).pipe(
      Effect.as({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
    ),
  )
  const exit = await withService(
    {
      locate: () => Effect.succeed({ workingDirectory: "/repo" }),
      runner,
    },
    (service) =>
      Effect.gen(function* () {
        const neighbour = service.companion({
          ...scribe,
          sessionId: "worker-1-extra",
        })
        const waiting = yield* Effect.fork(neighbour.consult("Draw the board."))
        // Let the consult reach the runner before the neighbouring release.
        yield* Effect.yieldNow()
        yield* service.release("worker-1")
        yield* Deferred.succeed(gate, undefined)
        return yield* Fiber.join(waiting).pipe(Effect.timeout("2 seconds"))
      }),
  )

  expect(exit.value).toEqual({ ok: true })
})

test("releasing a session stops every companion on it", async () => {
  const gate = await Effect.runPromise(Deferred.make<void>())
  const runner = recordingRunner(() =>
    Deferred.await(gate).pipe(
      Effect.as({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
    ),
  )
  const codes = await withService({ locate: localHome, runner }, (service) =>
    Effect.gen(function* () {
      const scribeWaiting = yield* Effect.fork(
        service.companion(scribe).consult("Draw the board."),
      )
      const heraldWaiting = yield* Effect.fork(
        service.companion({ ...scribe, id: "herald" }).consult("Announce it."),
      )
      yield* Effect.yieldNow()
      yield* service.release("worker-1")
      const exits = yield* Effect.all(
        [Fiber.join(scribeWaiting), Fiber.join(heraldWaiting)].map((joined) =>
          Effect.exit(joined.pipe(Effect.timeout("2 seconds"))),
        ),
      )
      return exits.map((exit) => (failureOf(exit) as { code?: string })?.code)
    }),
  )

  expect(codes).toEqual(["companion-unavailable", "companion-unavailable"])
})

/* End to end, the shape a real model produces when it explains itself before
   answering twice: two objects, no parse, all three attempts burned against the
   same model, and a refusal that names the diagnostics rather than a hang. */
test("a model that answers with two objects is refused after every attempt", async () => {
  const runner = recordingRunner(() =>
    Effect.succeed({
      exitCode: 0,
      stdout: answer({ decision: "draw" }).trimEnd() + "\n" + answer({ also: "this" }),
      stderr: "",
    }),
  )
  const exit = await withService({ locate: localHome, runner }, (service) =>
    Effect.exit(service.companion(scribe).consult("Draw the board.")),
  )

  expect(failureOf(exit)).toMatchObject({ code: "companion-reply-invalid" })
  expect(runner.requests).toHaveLength(3)
})

/* `extractPiRun` is the file's actual parsing boundary — every consult's stdout
   goes through it — and it had no direct test at all. It was reached only via
   the one stdout shape the fixtures happen to emit, so five of its branches
   were unreachable from the suite: `willRetry === false` with no error type,
   the object-form error, the fallback when an error carries no detail,
   accumulation across several `message_end` events, plain-string content, and
   non-JSON lines. */
test.each([
  [
    "accumulates every assistant message_end in order",
    `${JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "one" }] } })}
${JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "two" }] } })}`,
    { text: "one\ntwo\n" },
  ],
  [
    "takes content given as a plain string",
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: "plain" } }),
    { text: "plain\n" },
  ],
  [
    "ignores a message_end that is not the assistant's",
    JSON.stringify({ type: "message_end", message: { role: "user", content: "mine" } }),
    { text: "" },
  ],
  [
    "skips lines that are not JSON at all",
    `not json\n${JSON.stringify({ type: "message_end", message: { role: "assistant", content: "kept" } })}`,
    { text: "kept\n" },
  ],
  [
    "reads a model error given as a string",
    JSON.stringify({ type: "error", error: "overloaded" }),
    { text: "", modelError: "overloaded" },
  ],
  [
    "reads a model error given as an object",
    JSON.stringify({ type: "error", error: { message: "rate limited" } }),
    { text: "", modelError: "rate limited" },
  ],
  [
    "names an error that carries no detail",
    JSON.stringify({ type: "error", error: 7 }),
    { text: "", modelError: "the model failed" },
  ],
  [
    "treats a run that will not retry as a model error",
    JSON.stringify({ willRetry: false }),
    { text: "", modelError: "the model failed" },
  ],
])("extractPiRun %s", (_name, stdout, expected) => {
  expect(extractPiRun(stdout as string)).toEqual(expected as never)
})

test("only a single JSON object counts as an answer", () => {
  expect(parseCompanionReply('prose {"decision":"draw"} more')).toEqual({
    decision: "draw",
  })
  /* This reads as array rejection and is not: the slice runs from the first
     `{` to the last `}`, so a bare array has no object to find at all. The
     array guard inside cannot fire through that slice. What it actually pins
     is that a reply with no object in it is not an answer. */
  expect(parseCompanionReply("[1, 2]")).toBeUndefined()
  /* The realistic failure the caps and retries are for: a model that emits two
     objects. The slice spans both, `JSON.parse` throws on the gap between
     them, and the reply is refused. */
  expect(parseCompanionReply('{"decision":"draw"} {"also":"this"}')).toBeUndefined()
  expect(parseCompanionReply('{"nested":{"ok":true}}')).toEqual({
    nested: { ok: true },
  })
  expect(parseCompanionReply("no object here")).toBeUndefined()
})

test("a defect while reporting an outcome does not strand the queue", async () => {
  // The real path: onOutcome publishes, a publish reaches an unavailable
  // artifact store, and orDie turns that into a defect raised outside the
  // consult. The worker must survive it — a dead worker still accepts jobs,
  // so every later consult would block on a reply nobody will ever write,
  // and no issue line would appear because onOutcome is what died.
  let outcomes = 0
  const runner = recordingRunner()
  const reply = await withService(
    {
      locate: localHome,
      runner,
      onOutcome: () =>
        Effect.suspend(() => {
          outcomes += 1
          return outcomes === 1
            ? Effect.dieMessage("the publish failed")
            : Effect.void
        }),
    },
    (service) =>
      Effect.gen(function* () {
        const companion = service.companion(scribe)
        yield* Effect.exit(companion.consult("first"))
        return yield* companion
          .consult("second")
          .pipe(Effect.timeout("2 seconds"))
      }),
  )

  expect(reply.value).toEqual({ ok: true })
  expect(runner.requests).toHaveLength(2)
})

/* The test above cannot tell a worker that survived from one that died and was
   silently replaced: the `ensuring` deletes the dead worker from the map, so
   the next consult opens a fresh one and succeeds either way. Moving
   `catchAllCause` back outside the `forever` — the exact regression bug 2 was —
   leaves it green.

   What only survival gives you is the queue. A job already sitting behind the
   one that raised the defect gets served when the iteration absorbs its own
   failure, and gets failed by `failPending` when the loop ends instead. So this
   asserts the second job *ran*, which is the property with teeth. */
test("a defect mid-consult does not discard what was already queued behind it", async () => {
  const gate = await Effect.runPromise(Deferred.make<void>())
  const servedSecond = await Effect.runPromise(Deferred.make<void>())
  const runner = recordingRunner((_request, index) =>
    index === 0
      ? Deferred.await(gate).pipe(
          Effect.as({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
        )
      : Deferred.succeed(servedSecond, undefined).pipe(
          Effect.as({ exitCode: 0, stdout: answer({ ok: true }), stderr: "" }),
        ),
  )
  let outcomes = 0
  await withService(
    {
      locate: localHome,
      runner,
      onOutcome: () =>
        Effect.suspend(() => {
          outcomes += 1
          return outcomes === 1
            ? Effect.dieMessage("the publish failed")
            : Effect.void
        }),
    },
    (service) =>
      Effect.gen(function* () {
        const companion = service.companion(scribe)
        // Both are in the queue before the first one is allowed to finish.
        yield* companion.dispatch("first")
        yield* companion.dispatch("second")
        yield* Deferred.succeed(gate, undefined)
        yield* Deferred.await(servedSecond).pipe(Effect.timeout("2 seconds"))
      }),
  )

  expect(runner.requests).toHaveLength(2)
})

test("two first-touch consults share one conversation", async () => {
  const runner = recordingRunner()
  await withService({ locate: localHome, runner }, (service) =>
    Effect.gen(function* () {
      const companion = service.companion(scribe)
      yield* Effect.all(
        [companion.consult("first"), companion.consult("second")],
        { concurrency: "unbounded" },
      )
    }),
  )

  const conversations = new Set(
    runner.requests.map(
      (request) => request.argv[request.argv.indexOf("--session-id") + 1],
    ),
  )
  expect(runner.requests).toHaveLength(2)
  // Two workers would mean two conversations and no ordering guarantee.
  expect(conversations.size).toBe(1)
})

test("a local companion keeps its conversation under the conversationRoot it is told", async () => {
  const runner = recordingRunner()
  await withService(
    {
      conversationRoot: "/durable/companions",
      locate: localHome,
      runner,
    },
    (service) => service.companion(scribe).consult("Draw the board."),
  )

  const [request] = runner.requests
  expect(
    request!.prepareDirectory?.startsWith("/durable/companions/session-"),
  ).toBe(true)
})
