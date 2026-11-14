import { GRAMMAR, idKind, passes, type Id } from "../../protocol/src/index"

export type ToolId = Id<"ToolId">
export type ActionName = Id<"ActionName">
export type CallName = Id<"CallName">
export type ListenerId = Id<"ListenerId">
export type PublishedName = Id<"PublishedName">

const ONE_WORD = "1 to 128 letters, digits, '_', ':' or '-', starting with a letter or digit, and no '.'"

const isOneWord = (text: string): boolean => passes(text) && !text.includes(".")

export const ToolId = idKind<ToolId>("ToolId", ONE_WORD, isOneWord)
export const ActionName = idKind<ActionName>("ActionName", ONE_WORD, isOneWord)
export const PublishedName = idKind<PublishedName>("PublishedName", ONE_WORD, isOneWord)
export const CallName = idKind<CallName>("CallName", "a tool's id, a dot and one of its actions: hours.now", (text) => {
  const dot = text.indexOf(".")
  return dot > 0 && isOneWord(text.slice(0, dot)) && isOneWord(text.slice(dot + 1))
})
export const ListenerId = idKind<ListenerId>("ListenerId", GRAMMAR, passes)

export const callName = (tool: ToolId, action: ActionName): CallName => `${tool}.${action}` as CallName

export const toolOf = (call: CallName): ToolId => call.slice(0, call.indexOf(".")) as ToolId

export const actionOf = (call: CallName): ActionName => call.slice(call.indexOf(".") + 1) as ActionName

export const sourceName = (tool: ToolId, published: PublishedName): string => `${tool}.${published}`
