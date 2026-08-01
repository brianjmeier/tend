/*
 * Tend's public surface.
 *
 * Tend is a UI for the workflows its user writes: contexts hold the sessions
 * they control, sessions move between them, and the work stays visible,
 * takeable, and there after a restart. It is also the surface where the agents
 * in those sessions and the person watching them see each other — a status in
 * the agent's own hand, a board it draws on when a sentence is not enough.
 *
 * Everything exported below serves those two and nothing else: contexts,
 * sessions, the canvas model, artifacts, and the agent bridge. Tend renders the
 * user's workflow; it never defines one, so no name here is a workflow concept.
 */
export { defineContext, makeContextEnvironment } from "./context"
/**
 * Also on the package surface, not only the context one: a context's own tests
 * import it from here, by relative path, in the same repo-wide typecheck that
 * maps `tend` at `src/index.ts`. A name a context may use and its test may not
 * would be a name nobody can test.
 */
export { supervisedLoop } from "./supervised-loop"
export {
  AgentArtifactCommandSchema,
  ArtifactComponentIdSchema,
  ArtifactComponentTypeSchema,
  ArtifactDocumentSchema,
  ArtifactError,
  ArtifactIdSchema,
  ArtifactInteractionSchema,
  ArtifactTitleSchema,
  ArtifactSummarySchema,
  decodeArtifactInteraction,
  makeJsonArtifactStore,
  startArtifactService,
  summarizeArtifact,
} from "./artifact"
export type {
  AgentArtifactCommand,
  ArchiveArtifactInput,
  ArtifactComponent,
  ArtifactDocument,
  ArtifactErrorCode,
  ArtifactJsonValue,
  ArtifactInteraction,
  ArtifactLifecycle,
  ArtifactService,
  ArtifactStore,
  ArtifactSummary,
  ArtifactView,
  CreateArtifactInput,
  UpdateArtifactInput,
} from "./artifact"
export {
  applyAgentCapabilityEnvironment,
  makeAgentCapabilityManager,
  readAgentCapability,
  TEND_AGENT_CAPABILITY_FILE_ENV,
} from "./agent-bridge"
export type {
  AgentCapability,
  AgentCapabilityManager,
  PreparedAgentCapability,
} from "./agent-bridge"
export {
  ContextCommandError,
  defineContextCommand,
  prepareContextCommands,
} from "./context-command"
export type {
  AnyContextCommand,
  ContextCommand,
  ContextCommandCaller,
  ContextCommandDescriptor,
  ContextCommandErrorCode,
  ContextCommandInvocation,
  ContextCommandInvokeRequest,
  PreparedContextCommands,
} from "./context-command"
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
  ContextSessionCreateHandler,
  ContextSessionCleanupHandler,
  ContextSetup,
  ContextToolkit,
} from "./context"
export type {
  CanvasContext,
  CanvasContextExecution,
  CanvasContextPresentation,
  CanvasSnapshot,
} from "./model"
export { makeTendClient, startTendClient } from "./daemon-client"
export type {
  MakeTendClientOptions,
  ManagedTendClient,
  StartTendClientOptions,
  TendCanvasState,
  TendClient,
} from "./daemon-client"
export { serveTendApi } from "./daemon-host"
export type { ServeTendApiOptions, TendApiServer } from "./daemon-host"
export { startTendDaemon } from "./daemon"
export type { StartTendDaemonOptions } from "./daemon"
export { makeJsonSessionRegistryStore } from "./session-registry"
export { SessionRegistryError } from "./session-registry"
export type {
  SessionRecord,
  SessionRegistry,
  SessionRegistryStore,
} from "./session-registry"
export {
  decodeTendSettings,
  TendAbsolutePathSchema,
  TendSettingsSchema,
} from "./settings"
export type { TendSettings } from "./settings"
export type {
  CreateSessionInput,
  SessionApi,
  SessionAgentStatus,
  SessionCleanupHandler,
  SessionCleanupRequest,
  SessionActivity,
  SessionInventory,
  SessionIssue,
  SessionExecutionTarget,
  SessionLaunch,
  SessionLaunchRequest,
  SessionLaunchResolver,
  SessionLifecycle,
  SessionMutationInput,
  SessionOperationError,
  SessionProgramAdapter,
  SessionProgramCloseRequest,
  SessionTransport,
  SessionTransportLaunch,
  SessionView,
  ContextRuntimeToolkit,
  SshSessionExecutionTarget,
  TendToolkit,
  TransferSessionInput,
} from "./session"
export {
  ContextIdSchema,
  isSshHostAlias,
  SessionAgentStatusSchema,
  SessionExecutionTargetSchema,
  SessionIdSchema,
  SessionLaunchSchema,
  SshSessionExecutionTargetSchema,
  SessionProgramCloseError,
  SessionTransportCloseError,
  SessionTransportCreateError,
} from "./session"
export type {
  CompanionCapability,
  CompanionConsultInput,
  CompanionDefinition,
  CompanionErrorCode,
  CompanionHandle,
  CompanionInput,
  CompanionJsonValue,
  CompanionReply,
  CompanionRunner,
} from "./companion"
export { CompanionError } from "./companion"
export { startTendRuntime } from "./runtime"
export {
  AgentOrchestrationError,
  ContextPresentationActionError,
} from "./runtime"
export type {
  AgentContextCommandRequest,
  AgentOrchestrationErrorCode,
  AgentTeamContext,
  AgentTeamSession,
  AgentTeamSnapshot,
  ContextPresentationActionErrorCode,
  StartTendRuntimeOptions,
  TendRuntime,
} from "./runtime"
export {
  interceptSshSessionLaunch,
  makeZellijSessionTransport,
} from "./zellij"
export type { CommandResult, CommandRunner } from "./zellij"
export {
  discoverSshHosts,
  SshHostDiscoveryError,
} from "./ssh-config"
export type { DiscoverSshHostsOptions } from "./ssh-config"
