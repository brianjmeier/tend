import { createHash } from "node:crypto";

import { ProgramName, type Json } from "../../protocol/src/index";
import { isFields, type Fields } from "../src/fields";
import {
  decodeProgramEvent,
  SCENARIOS,
  type ReadRecording,
  type Traffic,
} from "../src/record";
import type { ProgramEvent } from "../src/index";

const SUMMED = [
  "program",
  "version",
  "scenario",
  "recorded",
  "traffic",
  "events",
  "transcript",
] as const;

const kebab = (name: string): string =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const RENAMED: Readonly<Record<string, string>> = {
  "session-reset": "context-reset",
};

const tagOf = (value: unknown): readonly [string, unknown] | null => {
  if (typeof value === "string") return [kebab(value), null];
  if (!isFields(value) || Object.keys(value).length !== 1) return null;
  const [tag, inner] = Object.entries(value)[0]!;
  return [kebab(tag), inner];
};

const tagged = (value: unknown): unknown => {
  const tag = tagOf(value);
  if (tag === null) return null;
  const [kind, inner] = tag;
  return isFields(inner) ? { kind, ...inner } : { kind };
};

const RUST_SHELL = "bash";

const whatOf = (value: unknown): unknown => {
  const what = tagged(value);
  return isFields(what) && what.kind === "command"
    ? {
        kind: "call",
        does: "shell",
        name: RUST_SHELL,
        title: RUST_SHELL,
        gist: what.line,
      }
    : what;
};

const refusal = (value: unknown): unknown => {
  const read = tagged(value);
  return isFields(read) &&
    read.kind === "spent" &&
    !Object.hasOwn(read, "reason")
    ? { ...read, reason: null }
    : read;
};

const event = (value: unknown): ProgramEvent | null => {
  const tag = tagOf(value);
  if (tag === null) return null;
  const [kind, inner] = tag;
  const fields = isFields(inner) ? inner : {};
  const named = RENAMED[kind] ?? kind;
  if (named === "resumable")
    return decodeProgramEvent({ kind: named, token: inner });
  if (named === "item-opened")
    return decodeProgramEvent({
      kind: named,
      item: fields.item,
      what: whatOf(fields.kind),
    });
  if (named === "item-closed")
    return decodeProgramEvent({
      kind: named,
      item: fields.item,
      outcome: tagged(fields.outcome),
    });
  if (named === "model-refused")
    return decodeProgramEvent({ kind: named, refusal: refusal(inner) });
  if (named === "context-reset")
    return decodeProgramEvent({ kind: named, summary: null });
  return decodeProgramEvent(
    isFields(inner) ? { kind: named, ...inner } : { kind: named },
  );
};

const traffic = (value: unknown): Traffic | null => {
  const tag = tagOf(value);
  if (tag === null || typeof tag[1] !== "string") return null;
  if (tag[0] === "sent") return { kind: "sent", message: tag[1] };
  if (tag[0] === "received") return { kind: "received", message: tag[1] };
  return null;
};

const every = <T>(
  values: unknown,
  read: (value: unknown) => T | null,
): readonly T[] | null => {
  if (!Array.isArray(values)) return null;
  const all = values.map(read);
  return all.every((entry) => entry !== null) ? (all as T[]) : null;
};

const checksumOf = (fields: Fields): string =>
  `sha256:${createHash("sha256")
    .update(
      JSON.stringify(
        Object.fromEntries(SUMMED.map((key) => [key, fields[key]])),
      ),
    )
    .digest("hex")}`;

export const readRustRecording = (bytes: Uint8Array): ReadRecording => {
  let fields: unknown;
  try {
    fields = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch (error) {
    return { kind: "malformed", why: `not JSON: ${String(error)}` };
  }
  if (!isFields(fields) || typeof fields.checksum !== "string")
    return {
      kind: "malformed",
      why: "a recording is an object with a checksum",
    };
  const holds = checksumOf(fields);
  if (holds !== fields.checksum)
    return { kind: "edited", says: fields.checksum, holds };
  const program =
    typeof fields.program === "string"
      ? ProgramName.parse(fields.program)
      : null;
  const scenario = SCENARIOS.find(
    (known) =>
      typeof fields.scenario === "string" && known === kebab(fields.scenario),
  );
  const lanes = every(fields.traffic, traffic);
  const events = every(fields.events, event);
  if (program === null || program.kind === "refused")
    return { kind: "malformed", why: "its program is not a program name" };
  if (scenario === undefined)
    return {
      kind: "malformed",
      why: `${JSON.stringify(fields.scenario)} is not a scenario`,
    };
  if (lanes === null)
    return {
      kind: "malformed",
      why: "its traffic is not lanes of sent and received messages",
    };
  if (events === null)
    return {
      kind: "malformed",
      why: "its expected events are not program events",
    };
  if (
    typeof fields.version !== "string" ||
    typeof fields.recorded !== "string" ||
    !Array.isArray(fields.transcript)
  ) {
    return {
      kind: "malformed",
      why: "its version and date are words and its transcript a list",
    };
  }
  return {
    kind: "read",
    recording: {
      program: program.id,
      version: fields.version,
      scenario,
      recorded: fields.recorded,
      traffic: lanes,
      events,
      transcript: fields.transcript as Json[],
      checksum: fields.checksum,
    },
  };
};
