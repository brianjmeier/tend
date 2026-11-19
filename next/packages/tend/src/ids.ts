import { GRAMMAR, idKind, isOneWord, isRecord, ONE_WORD, passes, ToolId, type Id, type Json } from "../../protocol/src/index"

export { ToolId }

export type ActionName = Id<"ActionName">
export type CallName = Id<"CallName">
export type ListenerId = Id<"ListenerId">
export type PublishedName = Id<"PublishedName">
export type ToolPick = Id<"ToolPick">

export const ActionName = idKind<ActionName>("ActionName", ONE_WORD, isOneWord)
export const PublishedName = idKind<PublishedName>("PublishedName", ONE_WORD, isOneWord)
export const CallName = idKind<CallName>("CallName", "a tool's id, a dot and one of its actions: hours.now", (text) => {
  const dot = text.indexOf(".")
  return dot > 0 && isOneWord(text.slice(0, dot)) && isOneWord(text.slice(dot + 1))
})
const TARGETED = "@"

const pickParts = (text: string): { readonly call: string; readonly target: string | null } => {
  const at = text.indexOf(TARGETED)
  return at < 0 ? { call: text, target: null } : { call: text.slice(0, at), target: text.slice(at + 1) }
}

export const ToolPick = idKind<ToolPick>("ToolPick", "a tool's id, a dot and one of its actions, and for that action on one target alone '@' and the target: proxied.call@notes.search", (text) => {
  const { call, target } = pickParts(text)
  return CallName.parse(call).kind === "id" && (target === null || passes(target))
})

export const pickedCall = (pick: ToolPick): CallName => pickParts(pick).call as CallName

export const pickedTarget = (pick: ToolPick): string | null => pickParts(pick).target

export const targetOf = (input: Json): string | null => (isRecord(input) && typeof input.target === "string" ? input.target : null)

export const pickAdmits = (pick: ToolPick, call: CallName, input: Json): boolean => {
  const target = pickedTarget(pick)
  return pickedCall(pick) === call && (target === null || targetOf(input) === target)
}

export const ListenerId = idKind<ListenerId>("ListenerId", GRAMMAR, passes)

export const callName = (tool: ToolId, action: ActionName): CallName => `${tool}.${action}` as CallName

export const toolOf = (call: CallName | ToolPick): ToolId => call.slice(0, call.indexOf(".")) as ToolId

export const actionOf = (call: CallName): ActionName => call.slice(call.indexOf(".") + 1) as ActionName

export const sourceName = (tool: ToolId, published: PublishedName): string => `${tool}.${published}`
