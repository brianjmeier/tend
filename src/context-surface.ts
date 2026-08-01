/**
 * The module a context author imports as `tend`.
 *
 * A context is bundled by the daemon, not resolved against `node_modules`, and
 * the only names that survive that bundle are the ones `src/context-module.ts`
 * synthesizes: `defineContext` and `defineContextCommand`. Everything else the
 * package exports — clients, daemons, stores, error classes — exists in the
 * Tend process, not in a context's. Importing one used to typecheck against
 * `src/index.ts` and then die in the daemon as a bare "context build failed".
 *
 * So this file is the surface, and it is deliberately lopsided: **two value
 * exports, and the rest types only**. A type import is erased before the
 * bundler ever sees it, which is why an author may name any of the shapes below
 * freely; a value import of anything not exported here now fails at
 * `check-types`, by name, at the line that got it wrong.
 *
 * The two halves cannot drift, because the bundler does not keep its own list:
 * `contextRuntimeValueExports` is `Object.keys` of this module's namespace, and
 * a namespace has a key for a value export and none for a type export. Adding a
 * value here injects it into every context; adding a type costs nothing at
 * runtime. `context-module.test.ts` holds the tsconfig mapping to the same line.
 */

export { defineContext } from "./context"
export { defineContextCommand } from "./context-command"
/**
 * The third value, and the reason the paragraph above states a rule rather than
 * a count: a watcher that means to survive weather without going silent needs
 * the loop, and the loop is Tend's to write once rather than every author's to
 * reinvent as `catchAll(() => Effect.void)`.
 */
export { supervisedLoop } from "./supervised-loop"

export type {
  SupervisedLoopHealth,
  SupervisedLoopOptions,
} from "./supervised-loop"

export type {
  ContextCleanup,
  ContextDefinition,
  ContextDefinitionFactory,
  ContextEnvironment,
  ContextPresentation,
  ContextPresentationAction,
  ContextPresentationActionHandler,
  ContextPresentationActionMetadata,
  ContextPresentationStatus,
  ContextPresentationTone,
  ContextRunOptions,
  ContextSessionArriveHandler,
  ContextSessionCleanupHandler,
  ContextSessionCreateHandler,
  ContextSetup,
  ContextToolkit,
  SessionArrival,
} from "./context"

export type {
  AnyContextCommand,
  ContextCommand,
  ContextCommandCaller,
  ContextCommandDescriptor,
  ContextCommandInvocation,
} from "./context-command"

export type {
  CreateSessionInput,
  SessionActivity,
  SessionAgentStatus,
  SessionApi,
  SessionCleanupHandler,
  SessionCleanupRequest,
  SessionExecutionTarget,
  SessionInventory,
  SessionLaunch,
  SessionLaunchRequest,
  SessionLaunchResolver,
  SessionLifecycle,
  SessionMutationInput,
  SessionView,
  SshSessionExecutionTarget,
  ContextRuntimeToolkit,
  TendToolkit,
  TransferSessionInput,
} from "./session"

/**
 * A companion is declared through `toolkit.companion(...)`, so an author needs
 * these to name what they are passing and what comes back. Types only, like
 * everything else here — including `CompanionError`, which a handler recognises
 * by its `code` (`companion-unavailable`, …) rather than by `instanceof`. The
 * class is a value, and a value export would inject it into every context
 * bundle for the sake of an `instanceof` nobody needs.
 */
export type {
  CompanionCapability,
  CompanionConsultInput,
  CompanionDefinition,
  CompanionError,
  CompanionErrorCode,
  CompanionHandle,
  CompanionInput,
  CompanionJsonValue,
  CompanionReply,
  CompanionRunner,
} from "./companion"

export type {
  ArtifactComponent,
  ArtifactDocument,
  ArtifactInteraction,
  ArtifactJsonValue,
  ArtifactSummary,
  ArtifactView,
} from "./artifact"
