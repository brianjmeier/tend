import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import type {
  ContextDefinition,
  ContextSessionCreateHandler,
  ContextToolkit,
} from "tend"
import { defineContextCommand } from "tend"
import {
  buildPiPersonalSubscriptionLaunch,
  type PiProfileExtensions,
} from "../../profiles/pi-personal-subscription/profile"
import type { ReviewerViewData } from "./reviewer-view-data"

export const REVIEWERS_CONTEXT_ID = "reviewers"

export type ReviewWorkspaceProvisioner = (request: {
  readonly repositoryPath: string
  readonly sessionId: string
}) => Promise<string>

export interface CreateReviewersContextDefinitionOptions {
  readonly extensions: PiProfileExtensions
  readonly provisionWorkspace: ReviewWorkspaceProvisioner
  readonly sessionRoot: string
}

const boundedText = (maximumLength: number, label: string) =>
  Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.length > 0 &&
        value.length <= maximumLength &&
        value.trim() === value &&
        !value.includes("\0"),
      { message: () => `must be a bounded ${label}` },
    ),
  )

const reviewPrompt = (pr: string, instructions?: string): string =>
  [
    `Review pull request ${pr}.`,
    instructions === undefined ? undefined : `Instructions: ${instructions}`,
  ]
    .filter((line): line is string => line !== undefined)
    .join("\n\n")

/** The same brief on one line, because session input is single-line text. */
const arrivalPrompt = (pr: string, instructions: string): string =>
  instructions.length === 0
    ? `Review pull request ${pr}.`
    : `Review pull request ${pr}. Instructions: ${instructions}`

const answer = (value: unknown): string =>
  typeof value === "string" ? value.trim() : ""

export const createReviewersContextDefinition = ({
  extensions,
  provisionWorkspace,
  sessionRoot,
}: CreateReviewersContextDefinitionOptions): ContextDefinition => {
  /* Which PR each session was asked to review, published for this context's
     own `tend.view.tsx`. The assignment is born in two places that are not
     handed `setPresentation` — the `create-review` command and the arrival at
     the door — so `setup` captures its publisher here and they call it. That
     stashing is the pattern the runtime toolkit already outgrew once, for
     `companion`; until it does the same for `setPresentation`, this is what a
     context that learns things outside its poll loop has. Memory-only: a
     restart forgets, and the view shows an unlabeled card rather than a
     guess. */
  const assignments = new Map<string, string>()
  let publishCaptured: (() => Effect.Effect<void, unknown>) | undefined
  let lastPublished: string | undefined
  const capturePublisher = (
    setPresentation: ContextToolkit["setPresentation"],
  ) => {
    publishCaptured = () =>
      Effect.suspend(() => {
        const data: ReviewerViewData = {
          reviews: [...assignments.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([sessionId, pr]) => ({ sessionId, pr })),
        }
        const rendered = JSON.stringify(data)
        if (rendered === lastPublished) return Effect.void
        return setPresentation({ data }).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              lastPublished = rendered
            }),
          ),
        )
      })
    return publishCaptured
  }
  const recordAssignment = (sessionId: string, pr: string) =>
    Effect.suspend(() => {
      assignments.set(sessionId, pr)
      return publishCaptured === undefined ? Effect.void : publishCaptured()
    })
  return {
  id: REVIEWERS_CONTEXT_ID,
  title: "Reviewers",
  commands: [
    defineContextCommand({
      id: "create-review",
      description:
        "Delegate a pull request review to a new isolated Reviewers session.",
      input: Schema.Struct({
        pr: boundedText(512, "pull request reference"),
        instructions: Schema.optional(boundedText(4_000, "review instruction")),
      }),
      output: Schema.Struct({
        sessionId: Schema.String,
      }),
      run: ({ caller, input, invocationId, toolkit }) => {
        const sessionId = `reviewer-${createHash("sha256")
          .update(caller.sessionId)
          .update("\0")
          .update(invocationId)
          .digest("hex")
          .slice(0, 24)}`
        return toolkit.sessions
          .create({
            id: sessionId,
            contextId: REVIEWERS_CONTEXT_ID,
            launch: buildPiPersonalSubscriptionLaunch({
              sessionId,
              sessionRoot,
              extensions,
              initialPrompt: reviewPrompt(input.pr, input.instructions),
            }),
          })
          .pipe(
            // The command is where the assignment is born; the view reads it
            // back joined to this session's card.
            Effect.tap((session) => recordAssignment(session.id, input.pr)),
            Effect.map((session) => ({
              sessionId: session.id,
            }) as const),
          )
      },
    }),
  ],
  // The questions at the door, asked as the fields that answer them — an answer
  // code reads back is a control, and controls are the half of the vocabulary
  // that stayed typed. Every word of them, and the bindings they answer into, is
  // this context's, not Tend's: Tend ships a component list, a lifecycle hook,
  // and a transfer that can carry data.
  setup: ({ setIntake, setPresentation }) =>
    setIntake([
      {
        type: "text-input",
        properties: { label: "which PR should this one review?", binding: "pr" },
      },
      {
        type: "text-input",
        properties: { label: "anything to focus on?", binding: "instructions" },
      },
    ]).pipe(Effect.zipRight(capturePublisher(setPresentation)())),
  // Runs before the move commits, so it can also run again: if the commit
  // fails after this succeeds, the user's retry calls it a second time with
  // the same answers. This one is not idempotent — a retried arrival sends the
  // brief twice — which is survivable for a prompt and would not be for
  // anything that costs money or creates a resource. Handlers own that
  // discipline, the same way `onSessionCreate`/`onSessionCleanup` do; key the
  // side effect on `sessionId` if repeating it would hurt.
  onSessionArrive: ({ data, sessionId, toolkit }) => {
    const pr = answer(data?.pr)
    // A programmatic arrival brings no answers — whoever moved the session
    // says what it should do — so it is accepted quietly.
    if (pr.length === 0) return Effect.void
    return recordAssignment(sessionId, pr).pipe(
      Effect.zipRight(
        toolkit.sessions.sendInput({
          sessionId,
          input: arrivalPrompt(pr, answer(data?.instructions)),
        }),
      ),
    )
  },
  onSessionCreate: (({
    repositoryPath,
    requestedLaunch,
    sessionId,
  }) =>
    Effect.tryPromise({
      try: () => provisionWorkspace({ repositoryPath, sessionId }),
      catch: (cause) => cause,
    }).pipe(
      Effect.map((cwd) => ({
        ...requestedLaunch,
        cwd,
      })),
    )) satisfies ContextSessionCreateHandler,
  }
}
