import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import type {
  ContextDefinition,
  ContextSessionCreateHandler,
} from "tend"
import { defineContextCommand } from "tend"
import {
  buildPiPersonalSubscriptionLaunch,
  type PiProfileExtensions,
} from "../../profiles/pi-personal-subscription/profile"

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

export const createReviewersContextDefinition = ({
  extensions,
  provisionWorkspace,
  sessionRoot,
}: CreateReviewersContextDefinitionOptions): ContextDefinition => ({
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
            Effect.map((session) => ({
              sessionId: session.id,
            }) as const),
          )
      },
    }),
  ],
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
})
