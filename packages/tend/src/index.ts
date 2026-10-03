/**
 * `tend` — the authoring surface, whole (§4–§6).
 *
 * A station file imports this module (the daemon's build resolves the bare
 * specifier here — no install step) and default-exports one value built by
 * one call: `defineStation({...})`. The parameter type below is the entire
 * contract — there are no magic export names and no implicit anything.
 * Authors write plain `async`/`await`; nothing from the daemon's insides
 * leaks through this module.
 *
 * Everything is explicit. `id`, `title`, `machine` are required; `loop`,
 * `actions`, `arrival` are the optional sections, and absence means the
 * station does not have one — never a silent default choice. `machine` is
 * always written whole: `local({ terminal })` or `ssh({ host, terminal })`,
 * both parts named every time, because a default machine is a decision Tend
 * refuses to make for you.
 *
 * Validation here is the reload gate's front line: a config this module
 * refuses fails the file's activation, and the error — always a plain
 * `Error` with a speakable message naming the field — lands on the frame.
 */

export type {
  ConversationContentAnswer,
  ConversationPage,
  ConversationRead,
  ConversationTranscriptInput,
} from "../../protocol/src/conversation-pages"
export { MAIL_DELIVERY_HEADER } from "../../protocol/src/conversation-pages"
export {
  CONVERSATION_DRAFT_MAX_BYTES,
  CONVERSATION_PROGRAM_STATES,
  ICON_NAMES,
  QUESTION_KINDS,
  secretAskOf,
  secretAskPlaceholder,
  type AskKind,
  type ConversationAnswer,
  type ConversationAsk,
  type ConversationAskOption,
  type ConversationProgramState,
  type ConversationQuestion,
  type ConversationQuestionAnswer,
  type IconName,
  type QuestionKind,
  type SecretAsk,
} from "../../protocol/src/wire-vocabulary"
export type {
  ActionInputSchema,
  InferActionInput,
  SchemaNode,
  ToolJsonSchema,
} from "./action-schema"
export * from "./handle"
export * from "./agent-model"
export * from "./handoff"
export * from "./canonical-json"
export * from "./catalogue"
export * from "./machines"
export * from "./skills"
export { joinMessageTags, MAIL_MAX_TAGS, MESSAGE_TAG } from "./mail-tags"
export * from "./station-config"
export { parseEvery, resolveStationMachine, stationActionFacts, stationAgentCallableActions } from "./station-admission"
export {
  credentialDeclarationsOf,
  type CredentialDeclaration,
  type DeclaredCredential,
} from "./credentials"
export { setting, settingsOf, type SettingField, type SettingsOf, type SettingsSchema } from "./settings"
