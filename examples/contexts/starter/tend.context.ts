import { Effect, Schema } from "effect"
import { defineContext, defineContextCommand } from "tend"
import type { CreateSessionInput } from "tend"

/**
 * The smallest context worth copying: one button a person presses, one tool
 * this context's own sessions can call, and both open the same plain login
 * shell. `bash -l` is the honest placeholder for whatever you actually run.
 *
 * Copy this directory into `~/.config/tend/contexts/`, rename the id and the
 * title, and start deleting. The daemon reloads a changed context on its own,
 * so there is nothing to restart and no scaffold to run.
 *
 * Launch plumbing that more than one context needs lives one level up, in
 * `~/.config/tend/profiles/`, and a context reaches it by relative import —
 * `../../profiles/mine/launch`. Copying the file in here instead is equally
 * fine. There is no mechanism either way, and nothing to register.
 *
 * Anything periodic wants `supervisedLoop` from `tend` rather than a poll
 * wrapped in `catchAll(() => Effect.void)` — that one survives forever and
 * says nothing, which is how a region claims "Watching" a week after the
 * token expired:
 *
 *   toolkit.run(
 *     supervisedLoop(pollSomething, {
 *       interval: "30 seconds",
 *       report: ({ consecutiveFailures }) =>
 *         toolkit.setPresentation({ status: statusFor(consecutiveFailures) }),
 *     }),
 *     { label: "poll something" },
 *   )
 *
 * The label is what the region prints in front of the failure's own first line
 * if the loop ever gives up. `examples/contexts/pr-babysitters` is the shortest
 * working one to read.
 */
const STARTER_CONTEXT_ID = "starter"

/* One launch, shared by both ways in. A login shell reads your profile, so the
   PATH the session gets is the PATH you expect. */
const shellSession = {
  contextId: STARTER_CONTEXT_ID,
  launch: { executable: "/usr/bin/env", args: ["bash", "-l"] },
} satisfies CreateSessionInput

export default defineContext({
  id: STARTER_CONTEXT_ID,
  title: "Starter",
  /* A command is a tool in the hands of this context's sessions: the id becomes
     the tool name, the description is what an agent reads to decide whether to
     call it, and the input schema is the only thing between that agent and your
     code. Bound it. */
  commands: [
    defineContextCommand({
      id: "open-shell",
      description: "Open a new shell session in this context, under a name.",
      input: Schema.Struct({
        name: Schema.String.pipe(
          Schema.filter(
            (value) =>
              value.length > 0 && value.length <= 80 && value.trim() === value,
            { message: () => "must be a short session name" },
          ),
        ),
      }),
      output: Schema.Struct({ sessionId: Schema.String }),
      run: ({ input, toolkit }) =>
        toolkit.sessions.create(shellSession).pipe(
          Effect.tap(({ id }) =>
            toolkit.sessions.setDisplayName({
              sessionId: id,
              displayName: input.name,
            }),
          ),
          Effect.map(({ id }) => ({ sessionId: id })),
        ),
    }),
  ],
  /* The region's surface. The button's `actionId` is matched against `actions`
     below — a different rail from the command above, which is why the two may
     share a name. Add a `canvas` beside it when you have something for a person
     to read; `examples/contexts/workers` pairs the two. */
  setup: ({ sessions, setPresentation }) =>
    setPresentation({
      status: { text: "Ready", tone: "positive" },
      components: [
        { type: "button", properties: { label: "Open shell", actionId: "open-shell" } },
      ],
      actions: [
        {
          id: "open-shell",
          run: () => sessions.create(shellSession).pipe(Effect.asVoid),
        },
      ],
    }),
})
