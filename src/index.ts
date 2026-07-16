export { defineContext } from "./context"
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
  TendToolkit,
  TransferSessionInput,
} from "./session"
export {
  ContextIdSchema,
  SessionAgentStatusSchema,
  SessionIdSchema,
  SessionProgramCloseError,
  SessionTransportCloseError,
  SessionTransportCreateError,
} from "./session"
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
export { makeZellijSessionTransport } from "./zellij"
export type { CommandResult, CommandRunner } from "./zellij"
