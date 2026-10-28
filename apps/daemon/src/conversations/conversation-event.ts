
import type { Refuse } from "../../../../packages/protocol/src/decode"
import {
  expectBoolean,
  expectKeys,
  expectNonNegativeInteger,
  expectOneOf,
  expectRecord,
  expectString,
} from "../../../../packages/protocol/src/decode"
import {
  decodeChips,
  decodeConversationItem,
  decodeConversationProgress,
  decodeUsageLimit,
  optionalString,
  spread,
} from "../../../../packages/protocol/src/conversation-wire"
import { PROMPT_DISPOSITIONS, type ConversationEvent, type ProgramDescription, type ProgramSetting } from "../../../../packages/tend/src/index"
import { GATED_CALL_KINDS } from "../../../../packages/tend/src/permissions"
import type { GatedAsk, ProgramCall } from "../../../../packages/tend/src/program-calls"

const decodeProgramCall = (value: unknown, where: string, refuse: Refuse): ProgramCall => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["kind", "tool", "subject"], [], where, refuse)
  return {
    kind: expectOneOf(record.kind, GATED_CALL_KINDS, `${where}.kind`, refuse),
    tool: expectString(record.tool, `${where}.tool`, refuse),
    subject: expectString(record.subject, `${where}.subject`, refuse),
  }
}

const decodeGatedAsk = (value: unknown, where: string, refuse: Refuse): GatedAsk => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["calls", "allow", "refuse"], [], where, refuse)
  if (!Array.isArray(record.calls) || record.calls.length === 0) return refuse(`${where}.calls must name at least one call`)
  return {
    calls: record.calls.map((call, index) => decodeProgramCall(call, `${where}.calls[${String(index)}]`, refuse)),
    allow: expectString(record.allow, `${where}.allow`, refuse),
    refuse: expectString(record.refuse, `${where}.refuse`, refuse),
  }
}

export const CONVERSATION_EVENT_KINDS = Object.freeze([
  "status", "settled", "background", "item", "delta", "request", "answered", "statusLine", "chips", "widget", "draft", "queue",
  "described", "history", "resume", "accepted", "refused", "withdrawn", "exited", "limit", "refusal",
] as const)

const decodeOption = (value: unknown, where: string, refuse: Refuse): { value: string; label: string; description?: string; resolves?: string } => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["value", "label"], ["description", "resolves"], where, refuse)
  return {
    value: expectString(record.value, `${where}.value`, refuse),
    label: expectString(record.label, `${where}.label`, refuse),
    ...spread("description", optionalString(record, "description", where, refuse)),
    ...spread("resolves", optionalString(record, "resolves", where, refuse)),
  }
}

const decodeSetting = (value: unknown, where: string, refuse: Refuse): ProgramSetting => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, ["choice", "text", "action"] as const, `${where}.kind`, refuse)
  const id = expectString(record.id, `${where}.id`, refuse)
  const label = expectString(record.label, `${where}.label`, refuse)
  if (kind === "action") {
    expectKeys(record, ["id", "label", "kind"], [], where, refuse)
    return { id, label, kind }
  }
  const worn = Object.hasOwn(record, "worn") ? expectBoolean(record.worn, `${where}.worn`, refuse) : undefined
  const chosen = optionalString(record, "value", where, refuse)
  if (kind === "text") {
    expectKeys(record, ["id", "label", "kind"], ["value", "worn"], where, refuse)
    return { id, label, kind, ...spread("value", chosen), ...spread("worn", worn) }
  }
  expectKeys(record, ["id", "label", "kind", "options"], ["value", "worn"], where, refuse)
  if (!Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  return {
    id,
    label,
    kind,
    ...spread("value", chosen),
    ...spread("worn", worn),
    options: record.options.map((option, index) => decodeOption(option, `${where}.options[${index}]`, refuse)),
  }
}

const decodeCommand = (value: unknown, where: string, refuse: Refuse): ProgramDescription["commands"][number] => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["id", "label"], ["description"], where, refuse)
  return {
    id: expectString(record.id, `${where}.id`, refuse),
    label: expectString(record.label, `${where}.label`, refuse),
    ...spread("description", optionalString(record, "description", where, refuse)),
  }
}

export const decodeProgramDescription = (value: unknown, where: string, refuse: Refuse): Partial<ProgramDescription> => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, [], ["label", "settings", "commands", "chips", "detail"], where, refuse)
  const settings = record.settings
  const commands = record.commands
  if (settings !== undefined && !Array.isArray(settings)) refuse(`${where}.settings must be an array`)
  if (commands !== undefined && !Array.isArray(commands)) refuse(`${where}.commands must be an array`)
  return {
    ...spread("label", optionalString(record, "label", where, refuse)),
    ...(settings === undefined ? {} : { settings: settings.map((setting, index) => decodeSetting(setting, `${where}.settings[${index}]`, refuse)) }),
    ...(commands === undefined ? {} : { commands: commands.map((command, index) => decodeCommand(command, `${where}.commands[${index}]`, refuse)) }),
    ...(record.chips === undefined ? {} : { chips: decodeChips(record.chips, `${where}.chips`, refuse) }),
    ...(Object.hasOwn(record, "detail") ? { detail: record.detail } : {}),
  }
}

export const decodeConversationEvent = (value: unknown, where: string, refuse: Refuse): ConversationEvent => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, CONVERSATION_EVENT_KINDS, `${where}.kind`, refuse)
  switch (kind) {
    case "item":
      expectKeys(record, ["kind", "item"], ["cursor"], where, refuse)
      return {
        kind,
        item: decodeConversationItem(record.item, `${where}.item`, refuse),
        ...spread("cursor", optionalString(record, "cursor", where, refuse)),
      }
    case "request": {
      if (!Object.hasOwn(record, "gated")) return decodeConversationProgress(record, where, refuse) as ConversationEvent
      const { gated, ...ask } = record
      return { ...(decodeConversationProgress(ask, where, refuse) as Extract<ConversationEvent, { kind: "request" }>), gated: decodeGatedAsk(gated, `${where}.gated`, refuse) }
    }
    case "background":
      expectKeys(record, ["kind", "tasks"], [], where, refuse)
      return { kind, tasks: expectNonNegativeInteger(record.tasks, `${where}.tasks`, refuse) }
    case "status":
    case "settled":
    case "delta":
    case "answered":
    case "statusLine":
    case "chips":
    case "draft":
    case "queue":
    case "exited":
      return decodeConversationProgress(record, where, refuse) as ConversationEvent
    case "widget": {
      expectKeys(record, ["kind", "key", "placement", "lines"], [], where, refuse)
      const placement = expectOneOf(record.placement, ["aboveEditor", "belowEditor"] as const, `${where}.placement`, refuse)
      const lines = record.lines
      if (lines !== null && (!Array.isArray(lines) || !lines.every(line => typeof line === "string"))) {
        refuse(`${where}.lines must be an array of strings or null`)
      }
      return { kind, key: expectString(record.key, `${where}.key`, refuse), placement, lines: lines as readonly string[] | null }
    }
    case "described":
      expectKeys(record, ["kind", "program"], ["commandId"], where, refuse)
      return {
        kind,
        program: decodeProgramDescription(record.program, `${where}.program`, refuse),
        ...spread("commandId", optionalString(record, "commandId", where, refuse)),
      }
    case "history": {
      expectKeys(record, ["kind", "items"], ["next", "commandId"], where, refuse)
      if (!Array.isArray(record.items)) refuse(`${where}.items must be an array`)
      const items = record.items.map((entry, index) => {
        const at = `${where}.items[${index}]`
        const row = expectRecord(entry, at, refuse)
        expectKeys(row, ["item", "cursor"], [], at, refuse)
        return { item: decodeConversationItem(row.item, `${at}.item`, refuse), cursor: expectString(row.cursor, `${at}.cursor`, refuse) }
      })
      return {
        kind,
        items,
        ...spread("next", optionalString(record, "next", where, refuse)),
        ...spread("commandId", optionalString(record, "commandId", where, refuse)),
      }
    }
    case "resume":
      expectKeys(record, ["kind", "resume"], [], where, refuse)
      return { kind, resume: record.resume }
    case "accepted": {
      expectKeys(record, ["kind", "commandId"], ["disposition"], where, refuse)
      const commandId = expectString(record.commandId, `${where}.commandId`, refuse)
      return Object.hasOwn(record, "disposition")
        ? { kind, commandId, disposition: expectOneOf(record.disposition, PROMPT_DISPOSITIONS, `${where}.disposition`, refuse) }
        : { kind, commandId }
    }
    case "refused":
      expectKeys(record, ["kind", "commandId", "message"], ["busy"], where, refuse)
      return {
        kind,
        commandId: expectString(record.commandId, `${where}.commandId`, refuse),
        message: expectString(record.message, `${where}.message`, refuse),
        ...(Object.hasOwn(record, "busy") ? { busy: expectOneOf(record.busy, ["compacting", "processing"] as const, `${where}.busy`, refuse) } : {}),
      }
    case "withdrawn":
      expectKeys(record, ["kind", "commandId", "messages"], [], where, refuse)
      if (!Array.isArray(record.messages)) refuse(`${where}.messages must be an array`)
      return {
        kind,
        commandId: expectString(record.commandId, `${where}.commandId`, refuse),
        messages: record.messages.map((message, index) => expectString(message, `${where}.messages[${index}]`, refuse)),
      }
    case "limit":
      expectKeys(record, ["kind", "limit"], ["isTurnRefused"], where, refuse)
      return {
        kind,
        limit: decodeUsageLimit(record.limit, `${where}.limit`, refuse),
        ...spread("isTurnRefused", record.isTurnRefused === undefined ? undefined : expectBoolean(record.isTurnRefused, `${where}.isTurnRefused`, refuse)),
      }
    case "refusal": {
      expectKeys(record, ["kind", "refusal"], [], where, refuse)
      const refusal = expectRecord(record.refusal, `${where}.refusal`, refuse)
      expectKeys(refusal, ["reason"], [], `${where}.refusal`, refuse)
      return { kind, refusal: { reason: expectOneOf(refusal.reason, ["content_filter"] as const, `${where}.refusal.reason`, refuse) } }
    }
  }
}
