import { createHash } from "node:crypto";

import {
  ProgramName,
  TOOL_KINDS,
  type At,
  type CommandKind,
  type Fact,
  type FileEdit,
  type Gauge,
  type Json,
  type WidgetPlacement,
} from "../../protocol/src/index";
import type { Files } from "../../world/src/index";
import { isFields, type Fields } from "./fields";
import {
  CALLS_FROM,
  WindowName,
  itemRef,
  resumeToken,
  type Helper,
  type ItemKind,
  type ItemOutcome,
  type Launched,
  type MadeCall,
  type ModelRefusal,
  type Program,
  type ProgramEvent,
} from "./index";

export const SCENARIOS = [
  "approval-allow",
  "approval-deny",
  "compaction",
  "fork",
  "resume",
  "steer",
  "stop-mid-turn",
  "subagent",
  "question",
  "auth-failure",
  "tools-changed",
  "steer-two",
  "stop-queued",
  "slash-command",
  "overtaken",
  "overtaken-late",
  "scheduled",
  "scheduled-refused",
] as const;

export type Scenario = (typeof SCENARIOS)[number];

export type Traffic =
  | { readonly kind: "sent"; readonly message: string }
  | { readonly kind: "received"; readonly message: string };

export type Recording = {
  readonly program: ProgramName;
  readonly version: string;
  readonly scenario: Scenario;
  readonly recorded: At;
  readonly traffic: readonly Traffic[];
  readonly events: readonly ProgramEvent[];
  readonly transcript: readonly Json[];
  readonly checksum: string;
};

export type ReadRecording =
  | { readonly kind: "read"; readonly recording: Recording }
  | { readonly kind: "malformed"; readonly why: string }
  | { readonly kind: "edited"; readonly says: string; readonly holds: string };

const exactly = (value: unknown, keys: readonly string[]): Fields | null => {
  if (!isFields(value)) return null;
  const held = Object.keys(value);
  return held.length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
    ? value
    : null;
};

const isText = (value: unknown): value is string => typeof value === "string";
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isTextOrNull = (value: unknown): value is string | null =>
  value === null || isText(value);

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isText);

const COMMAND_KINDS: readonly string[] = [
  "tendSkill",
  "ownSkill",
  "command",
  "unsaid",
] satisfies readonly CommandKind[];

const isCommandKind = (value: unknown): value is CommandKind =>
  isText(value) && COMMAND_KINDS.includes(value);

const decodeHelper = (value: unknown): Helper | null => {
  const fields = exactly(value, ["command", "args", "env"]);
  if (
    fields === null ||
    !isText(fields.command) ||
    !isStrings(fields.args) ||
    !isFields(fields.env)
  )
    return null;
  const env = fields.env;
  if (!Object.values(env).every(isText)) return null;
  return {
    command: fields.command,
    args: fields.args,
    env: env as Readonly<Record<string, string>>,
  };
};

const decodeLaunched = (value: unknown): Launched | null => {
  const fields = exactly(value, ["guidance", "toolsAt", "mcp", "hook"]);
  if (fields === null || !isText(fields.guidance) || !isText(fields.toolsAt))
    return null;
  const mcp = decodeHelper(fields.mcp);
  const hook = fields.hook === null ? null : decodeHelper(fields.hook);
  if (mcp === null || (fields.hook !== null && hook === null)) return null;
  return { guidance: fields.guidance, toolsAt: fields.toolsAt, mcp, hook };
};

const decodeItemKind = (value: unknown): ItemKind | null => {
  if (!isFields(value)) return null;
  if (exactly(value, ["kind"]) !== null && value.kind === "message")
    return { kind: "message" };
  if (exactly(value, ["kind"]) !== null && value.kind === "thinking")
    return { kind: "thinking" };
  const tool = exactly(value, ["kind", "tool"]);
  if (tool !== null && tool.kind === "tool" && isText(tool.tool))
    return { kind: "tool", tool: tool.tool };
  const call = exactly(value, ["kind", "does", "name", "title", "gist"]);
  const does =
    call === null ? undefined : TOOL_KINDS.find((kind) => kind === call.does);
  if (
    call !== null &&
    call.kind === "call" &&
    does !== undefined &&
    isText(call.name) &&
    isText(call.title) &&
    isText(call.gist)
  )
    return {
      kind: "call",
      does,
      name: call.name,
      title: call.title,
      gist: call.gist,
    };
  const agent = exactly(value, ["kind", "name"]);
  if (agent !== null && agent.kind === "agent" && isText(agent.name))
    return { kind: "agent", name: agent.name };
  return null;
};

const decodeOutcome = (value: unknown): ItemOutcome | null => {
  if (exactly(value, ["kind"]) !== null && (value as Fields).kind === "done")
    return { kind: "done" };
  if (exactly(value, ["kind"]) !== null && (value as Fields).kind === "stopped")
    return { kind: "stopped" };
  const said = exactly(value, ["kind", "why"]);
  if (said === null || !isText(said.why)) return null;
  if (said.kind === "failed") return { kind: "failed", why: said.why };
  if (said.kind === "blocked") return { kind: "blocked", why: said.why };
  return null;
};

const BARE_REFUSALS = [
  "spend-limit",
  "overloaded",
  "server-error",
  "signed-out",
  "content-refused",
] as const;

const decodeRefusal = (value: unknown): ModelRefusal | null => {
  if (!isFields(value)) return null;
  const bare = BARE_REFUSALS.find((kind) => kind === value.kind);
  if (bare !== undefined && exactly(value, ["kind"]) !== null)
    return { kind: bare };
  const limited = exactly(value, ["kind", "resets"]);
  if (
    limited !== null &&
    limited.kind === "rate-limited" &&
    isTextOrNull(limited.resets)
  )
    return { kind: "rate-limited", resets: limited.resets };
  const spent = exactly(value, ["kind", "window", "resets", "reason"]);
  if (
    spent === null ||
    spent.kind !== "spent" ||
    !isText(spent.window) ||
    !isTextOrNull(spent.resets) ||
    !isTextOrNull(spent.reason)
  )
    return null;
  const window = WindowName.parse(spent.window);
  if (window.kind === "refused") return null;
  return {
    kind: "spent",
    window: window.id,
    resets: spent.resets,
    reason: spent.reason,
  };
};

const BARE_EVENTS = [
  "turn-started",
  "own-turn-started",
  "goes-on",
  "compacting",
  "compaction-failed",
  "turn-ended",
] as const;

const isCountOrNull = (value: unknown): value is number | null =>
  value === null || isCount(value);

const decodeGauge = (value: unknown): Gauge | null | undefined => {
  if (value === null) return null;
  const fields = exactly(value, ["used", "size", "percent"]);
  return fields === null ||
    !isCountOrNull(fields.used) ||
    !isCountOrNull(fields.size) ||
    !isCount(fields.percent)
    ? undefined
    : { used: fields.used, size: fields.size, percent: fields.percent };
};

const decodeFact = (value: unknown): Fact | null => {
  const fields = exactly(value, ["id", "label", "value", "gauge"]);
  const gauge = fields === null ? undefined : decodeGauge(fields.gauge);
  return fields === null ||
    gauge === undefined ||
    !isText(fields.id) ||
    !isText(fields.label) ||
    !isText(fields.value)
    ? null
    : { id: fields.id, label: fields.label, value: fields.value, gauge };
};

const decodeFacts = (value: unknown): readonly Fact[] | null => {
  if (!Array.isArray(value)) return null;
  const facts = value.map(decodeFact);
  return facts.every((one) => one !== null) ? (facts as Fact[]) : null;
};

export const decodeProgramEvent = (value: unknown): ProgramEvent | null => {
  if (!isFields(value)) return null;
  const bare = BARE_EVENTS.find((kind) => kind === value.kind);
  if (bare !== undefined)
    return exactly(value, ["kind"]) === null ? null : { kind: bare };
  if (value.kind === "launched") {
    const launched =
      exactly(value, ["kind", "launched"]) === null
        ? null
        : decodeLaunched(value.launched);
    return launched === null ? null : { kind: "launched", launched };
  }
  if (value.kind === "resumable")
    return exactly(value, ["kind", "token"]) !== null && isText(value.token)
      ? { kind: "resumable", token: resumeToken(value.token) }
      : null;
  if (value.kind === "item-opened") {
    const what =
      exactly(value, ["kind", "item", "what"]) === null || !isText(value.item)
        ? null
        : decodeItemKind(value.what);
    return what === null
      ? null
      : { kind: "item-opened", item: itemRef(value.item as string), what };
  }
  if (value.kind === "text-delta") {
    const fits =
      exactly(value, ["kind", "item", "text"]) !== null &&
      isText(value.item) &&
      isText(value.text);
    return fits
      ? {
          kind: "text-delta",
          item: itemRef(value.item as string),
          text: value.text as string,
        }
      : null;
  }
  if (value.kind === "tool-input") {
    const fits =
      exactly(value, ["kind", "item", "input"]) !== null && isText(value.item);
    return fits
      ? {
          kind: "tool-input",
          item: itemRef(value.item as string),
          input: value.input as Json,
        }
      : null;
  }
  if (value.kind === "tool-output") {
    const output = exactly(value.output, ["kind", "text"]);
    const fits =
      exactly(value, ["kind", "item", "output"]) !== null &&
      isText(value.item) &&
      output !== null &&
      (output.kind === "grew" || output.kind === "whole") &&
      isText(output.text);
    return fits
      ? {
          kind: "tool-output",
          item: itemRef(value.item as string),
          output: {
            kind: output.kind as "grew" | "whole",
            text: output.text as string,
          },
        }
      : null;
  }
  if (value.kind === "tool-edits") {
    const listed =
      exactly(value, ["kind", "item", "edits"]) === null ||
      !isText(value.item) ||
      !Array.isArray(value.edits)
        ? null
        : value.edits.map((one) => exactly(one, ["kind", "path", "diff"]));
    const edits =
      listed === null
        ? null
        : listed.flatMap((one): readonly FileEdit[] =>
            one !== null &&
            (one.kind === "numbered" || one.kind === "unnumbered") &&
            isText(one.path) &&
            isText(one.diff)
              ? [{ kind: one.kind, path: one.path, diff: one.diff }]
              : [],
          );
    return edits === null || listed === null || edits.length !== listed.length
      ? null
      : { kind: "tool-edits", item: itemRef(value.item as string), edits };
  }
  if (value.kind === "inner-calls") {
    const calls =
      exactly(value, ["kind", "item", "calls", "from"]) === null ||
      !isText(value.item) ||
      !Array.isArray(value.calls)
        ? null
        : value.calls.map((one) => exactly(one, ["tool", "given"]));
    const from = CALLS_FROM.find((one) => one === value.from);
    const made =
      calls === null
        ? []
        : calls.flatMap((one): readonly MadeCall[] =>
            one !== null && isText(one.tool)
              ? [{ tool: one.tool, given: one.given as Json }]
              : [],
          );
    return calls === null || from === undefined || made.length !== calls.length
      ? null
      : {
          kind: "inner-calls",
          item: itemRef(value.item as string),
          calls: made,
          from,
        };
  }
  if (value.kind === "item-closed") {
    const outcome =
      exactly(value, ["kind", "item", "outcome"]) === null ||
      !isText(value.item)
        ? null
        : decodeOutcome(value.outcome);
    return outcome === null
      ? null
      : { kind: "item-closed", item: itemRef(value.item as string), outcome };
  }
  if (value.kind === "usage") {
    const fits =
      exactly(value, ["kind", "inputTokens", "outputTokens"]) !== null &&
      isCount(value.inputTokens) &&
      isCount(value.outputTokens);
    return fits
      ? {
          kind: "usage",
          inputTokens: value.inputTokens as number,
          outputTokens: value.outputTokens as number,
        }
      : null;
  }
  if (value.kind === "background") {
    const fields = exactly(value, ["kind", "work"]);
    return fields?.work === "running" || fields?.work === "none"
      ? { kind: "background", work: fields.work }
      : null;
  }
  if (value.kind === "cache-kept") {
    const fields = exactly(value, ["kind", "forMs"]);
    return fields === null || (fields.forMs !== null && !isCount(fields.forMs))
      ? null
      : { kind: "cache-kept", forMs: fields.forMs as number | null };
  }
  if (value.kind === "facts") {
    const facts =
      exactly(value, ["kind", "facts"]) === null
        ? null
        : decodeFacts(value.facts);
    return facts === null ? null : { kind: "facts", facts };
  }
  if (value.kind === "limit-warning" || value.kind === "limit-allowed") {
    const fields = exactly(
      value,
      value.kind === "limit-warning"
        ? ["kind", "window", "utilization", "resets"]
        : ["kind", "window", "resets"],
    );
    const window =
      fields === null || !isText(fields.window)
        ? null
        : WindowName.parse(fields.window);
    if (
      fields === null ||
      window === null ||
      window.kind === "refused" ||
      !isTextOrNull(fields.resets)
    )
      return null;
    if (value.kind === "limit-allowed")
      return { kind: value.kind, window: window.id, resets: fields.resets };
    if (
      typeof fields.utilization !== "number" ||
      !Number.isFinite(fields.utilization)
    )
      return null;
    return {
      kind: "limit-warning",
      window: window.id,
      utilization: fields.utilization,
      resets: fields.resets,
    };
  }
  if (value.kind === "context-reset") {
    const fields = exactly(value, ["kind", "summary"]);
    return fields === null || !isTextOrNull(fields.summary)
      ? null
      : { kind: "context-reset", summary: fields.summary };
  }
  if (value.kind === "model-refused") {
    const refusal =
      exactly(value, ["kind", "refusal", "said"]) === null ||
      !isTextOrNull(value.said)
        ? null
        : decodeRefusal(value.refusal);
    return refusal === null
      ? null
      : { kind: "model-refused", refusal, said: value.said as string | null };
  }
  if (value.kind === "commands") {
    const listed =
      exactly(value, ["kind", "commands"]) === null ||
      !Array.isArray(value.commands)
        ? null
        : value.commands.map((one) =>
            exactly(one, ["name", "description", "kind"]),
          );
    const commands =
      listed === null
        ? null
        : listed.flatMap((one) =>
            one !== null &&
            isText(one.name) &&
            isTextOrNull(one.description) &&
            isCommandKind(one.kind)
              ? [
                  {
                    name: one.name,
                    description: one.description,
                    kind: one.kind,
                  },
                ]
              : [],
          );
    return commands === null ||
      listed === null ||
      commands.length !== listed.length
      ? null
      : { kind: "commands", commands };
  }
  if (value.kind === "widget") {
    const fits =
      exactly(value, ["kind", "key", "placement", "lines"]) !== null &&
      isText(value.key) &&
      (value.placement === "above" || value.placement === "below") &&
      (value.lines === null || isStrings(value.lines));
    return fits
      ? {
          kind: "widget",
          key: value.key as string,
          placement: value.placement as WidgetPlacement,
          lines: value.lines as readonly string[] | null,
        }
      : null;
  }
  if (value.kind === "exited") {
    const fits =
      exactly(value, ["kind", "code"]) !== null &&
      (value.code === null || Number.isSafeInteger(value.code));
    return fits ? { kind: "exited", code: value.code as number | null } : null;
  }
  return null;
};

export const readEvent = (message: string): ProgramEvent | null => {
  try {
    return decodeProgramEvent(JSON.parse(message));
  } catch {
    return null;
  }
};

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isFields(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
};

export const sameJson = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

const SUMMED = [
  "program",
  "version",
  "scenario",
  "recorded",
  "traffic",
  "events",
  "transcript",
] as const;

const checksumOf = (recording: Omit<Recording, "checksum">): string => {
  const summed = Object.fromEntries(SUMMED.map((key) => [key, recording[key]]));
  return `sha256:${createHash("sha256")
    .update(JSON.stringify(canonical(summed)))
    .digest("hex")}`;
};

const decodeTraffic = (value: unknown): Traffic | null => {
  const fields = exactly(value, ["kind", "message"]);
  if (fields === null || !isText(fields.message)) return null;
  if (fields.kind === "sent") return { kind: "sent", message: fields.message };
  if (fields.kind === "received")
    return { kind: "received", message: fields.message };
  return null;
};

const all = <T>(
  values: unknown,
  decode: (value: unknown) => T | null,
): readonly T[] | null => {
  if (!Array.isArray(values)) return null;
  const decoded = values.map(decode);
  return decoded.every((entry) => entry !== null) ? (decoded as T[]) : null;
};

const decodeRecording = (value: unknown): Recording | string => {
  const fields = exactly(value, [...SUMMED, "checksum"]);
  if (fields === null)
    return `a recording holds exactly ${[...SUMMED, "checksum"].join(", ")}`;
  const program = isText(fields.program)
    ? ProgramName.parse(fields.program)
    : null;
  if (program === null || program.kind === "refused")
    return "its program is not a program name";
  if (
    !isText(fields.version) ||
    !isText(fields.recorded) ||
    !isText(fields.checksum)
  )
    return "its version, date and checksum are words";
  const scenario = SCENARIOS.find((known) => known === fields.scenario);
  if (scenario === undefined)
    return `${JSON.stringify(fields.scenario)} is not a scenario`;
  const traffic = all(fields.traffic, decodeTraffic);
  if (traffic === null)
    return "its traffic is not lanes of sent and received messages";
  const events = all(fields.events, decodeProgramEvent);
  if (events === null) return "its expected events are not program events";
  if (!Array.isArray(fields.transcript))
    return "its expected transcript is not a list";
  return {
    program: program.id,
    version: fields.version,
    scenario,
    recorded: fields.recorded,
    traffic,
    events,
    transcript: fields.transcript as Json[],
    checksum: fields.checksum,
  };
};

export const readRecording = (bytes: Uint8Array): ReadRecording => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch (error) {
    return { kind: "malformed", why: `not JSON: ${String(error)}` };
  }
  const recording = decodeRecording(parsed);
  if (typeof recording === "string")
    return { kind: "malformed", why: recording };
  const holds = checksumOf(recording);
  if (holds !== recording.checksum)
    return { kind: "edited", says: recording.checksum, holds };
  return { kind: "read", recording };
};

export const recordingBytes = (recording: Recording): Uint8Array =>
  new TextEncoder().encode(`${JSON.stringify(recording, null, 2)}\n`);

export const received = (recording: Recording): readonly string[] =>
  recording.traffic.flatMap((traffic) =>
    traffic.kind === "received" ? [traffic.message] : [],
  );

export const replay = (
  program: Program,
  recording: Recording,
): readonly ProgramEvent[] =>
  received(recording).flatMap((message) => program.translate(message));

export const REDACTED = "[redacted]";

export type Expected =
  | { readonly kind: "kept" }
  | { readonly kind: "refused"; readonly why: string };

export type Recorder = {
  keep(traffic: Traffic): void;
  expect(
    events: readonly ProgramEvent[],
    transcript: readonly Json[],
  ): Expected;
  recording(at: At): Recording;
  write(files: Files, to: string, at: At): Promise<void>;
};

export const recorder = (
  program: ProgramName,
  version: string,
  scenario: Scenario,
  secrets: readonly string[],
): Recorder => {
  const hidden = secrets
    .filter((secret) => secret !== "")
    .sort((a, b) => b.length - a.length);
  const traffic: Traffic[] = [];
  let events: readonly ProgramEvent[] = [];
  let transcript: readonly Json[] = [];
  const redact = (text: string): string =>
    hidden.reduce((kept, secret) => kept.split(secret).join(REDACTED), text);
  const redacted = (value: unknown): unknown => {
    if (typeof value === "string") return redact(value);
    if (Array.isArray(value)) return value.map(redacted);
    if (!isFields(value)) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [
        redact(key),
        redacted(field),
      ]),
    );
  };
  const made = (at: At): Recording => {
    const unsummed = {
      program,
      version,
      scenario,
      recorded: at,
      traffic: [...traffic],
      events,
      transcript,
    };
    return { ...unsummed, checksum: checksumOf(unsummed) };
  };
  return {
    keep: (kept) => {
      traffic.push({ kind: kept.kind, message: redact(kept.message) });
    },
    expect: (seen, rows) => {
      const read = all(redacted(seen), decodeProgramEvent);
      if (read === null)
        return {
          kind: "refused",
          why: "a secret is a name the expected events need, so they no longer read back",
        };
      events = read;
      transcript = redacted(rows) as Json[];
      return { kind: "kept" };
    },
    recording: made,
    write: (files, to, at) => files.writeAtomic(to, recordingBytes(made(at))),
  };
};

export type Difference = {
  readonly program: ProgramName;
  readonly scenario: Scenario;
  readonly what: string;
  readonly why: string;
};

export const difference = (
  program: ProgramName,
  scenario: Scenario,
  what: string,
  why: string,
): Difference => {
  if (what.trim() === "" || why.trim() === "")
    throw new Error("a difference says what differs and why it is accepted");
  return { program, scenario, what, why };
};
