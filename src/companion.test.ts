import { expect, test } from "bun:test"
import { Deferred, Effect, Exit } from "effect"
import { TEND_AGENT_CAPABILITY_FILE_ENV } from "./agent-bridge"
import {
  boundTranscript,
  makeCompanionService,
  MAXIMUM_CONSULTS_PER_CONVERSATION,
  MAXIMUM_TRANSCRIPT_CHARACTERS,
  MAXIMUM_TRANSCRIPT_ENTRIES,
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

test("a failed consult is reported once and a later good one clears it", async () => {
  const outcomes: (string | undefined)[] = []
  let failing = true
  const runner = recordingRunner(() =>
    Effect.succeed(
      failing
        ? { exitCode: 1, stdout: "", stderr: "pi is not installed" }
        : { exitCode: 0, stdout: answer({ ok: true }), stderr: "" },
    ),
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

  expect(outcomes).toEqual(["companion-reply-invalid", undefined])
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
  expect(
    boundTranscript([`${"x".repeat(40_000)}`])!.length,
  ).toBeLessThanOrEqual(MAXIMUM_TRANSCRIPT_CHARACTERS)
})

test("only a single JSON object counts as an answer", () => {
  expect(parseCompanionReply('prose {"decision":"draw"} more')).toEqual({
    decision: "draw",
  })
  expect(parseCompanionReply("[1, 2]")).toBeUndefined()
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
