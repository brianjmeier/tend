import {
  decodeWith,
  flag,
  isRecord,
  ProgramName,
  shaped,
  struct,
  text,
  type Decoder,
  type Json,
  type ListControl,
} from "../../protocol/src/index";
import { parseMachineId, type MachineId } from "../../world/src/index";
import type { AdapterKind } from "./index";

type Listed = {
  readonly name: ProgramName;
  readonly machine: MachineId;
  readonly executable: string;
  readonly on: boolean;
};

export type ProgramEntry = { readonly kind: AdapterKind } & Listed;

const machine: Decoder<MachineId> = shaped(
  "machineId",
  (value, where, refuse) => {
    const parsed = typeof value === "string" ? parseMachineId(value) : null;
    return typeof parsed === "string"
      ? parsed
      : refuse(
          `${where} must be a machine's name: letters, digits, dots and dashes, at most 64`,
        );
  },
);

const LISTED: Decoder<Listed> = struct({
  name: ProgramName,
  machine,
  executable: text,
  on: flag,
});

export const KINDS = ["claude-code", "pi", "opencode", "antigravity"] as const;

export const PROGRAMS_LIST: ListControl = {
  kind: "list",
  titledBy: "name",
  shows: [],
  starts: { name: "", kind: "", machine: "", executable: "", on: true },
  fields: [
    {
      path: ["machine"],
      label: "Machine",
      control: { kind: "machine" },
      when: null,
    },
    {
      path: ["kind"],
      label: "Kind",
      control: { kind: "programKind", machine: ["machine"] },
      when: null,
    },
    {
      path: ["name"],
      label: "Name",
      control: { kind: "programName", program: ["kind"] },
      when: null,
    },
    {
      path: ["executable"],
      label: "Path",
      control: { kind: "executable", machine: ["machine"], program: ["kind"] },
      when: null,
    },
    {
      path: ["on"],
      label: "Turned on",
      control: { kind: "toggle" },
      when: null,
    },
  ],
};

const KINDS_SAID = `${KINDS.slice(0, -1).join(", ")} and ${KINDS.at(-1)}`;

const isKind = (value: unknown): value is AdapterKind =>
  (KINDS as readonly unknown[]).includes(value);

export type ReadPrograms =
  | { readonly kind: "read"; readonly entries: readonly ProgramEntry[] }
  | { readonly kind: "refused"; readonly why: string };

const SHAPE =
  "programs is a list of programs, each with its name, kind, machine, executable and on";

const entryOf = (value: Json, at: number): ProgramEntry | string => {
  if (!isRecord(value)) return `program ${at} is not a program: ${SHAPE}`;
  const { kind, ...rest } = value as { readonly [key: string]: Json };
  if (!isKind(kind))
    return `program ${at} is of the kind ${JSON.stringify(kind ?? null)}, and Tend has an adapter for ${KINDS_SAID} only`;
  const read = decodeWith(LISTED, rest);
  if (read.kind === "refused")
    return `program ${at} does not read: ${read.why}`;
  const entry: ProgramEntry = { kind, ...read.value };
  if (!entry.executable.startsWith("/"))
    return `the program ${entry.name}'s executable ${entry.executable} is not an absolute path`;
  return entry;
};

export const readPrograms = (value: Json): ReadPrograms => {
  if (!Array.isArray(value)) return { kind: "refused", why: SHAPE };
  const entries: ProgramEntry[] = [];
  for (const [index, item] of value.entries()) {
    const read = entryOf(item, index + 1);
    if (typeof read === "string") return { kind: "refused", why: read };
    if (entries.some((one) => one.name === read.name))
      return {
        kind: "refused",
        why: `two programs are named ${read.name}: give each its own name`,
      };
    entries.push(read);
  }
  return { kind: "read", entries };
};

export const programsRefusal = (value: Json): string | null => {
  const read = readPrograms(value);
  return read.kind === "refused" ? read.why : null;
};

const EMPTY_PROGRAM_ENTRIES: readonly ProgramEntry[] = [];
const entriesCache = new WeakMap<readonly unknown[], readonly ProgramEntry[]>();

export const entriesIn = (value: Json): readonly ProgramEntry[] => {
  if (!Array.isArray(value)) return EMPTY_PROGRAM_ENTRIES;
  const cached = entriesCache.get(value);
  if (cached !== undefined) return cached;
  const entries = value
    .map((item, index) => entryOf(item, index + 1))
    .filter((read): read is ProgramEntry => typeof read !== "string");
  const unique = entries.filter(
    (entry, index) =>
      entries.findIndex((one) => one.name === entry.name) === index,
  );
  entriesCache.set(value, unique);
  return unique;
};

export type Chosen =
  | { readonly kind: "chosen"; readonly entry: ProgramEntry }
  | { readonly kind: "elsewhere"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string };

export type Here = {
  readonly machine: MachineId;
  readonly words: (machine: MachineId) => string;
  readonly called: (kind: AdapterKind) => string;
};

export const chosenEntry = (
  entries: readonly ProgramEntry[],
  here: Here,
  name: ProgramName,
): Chosen => {
  const entry = entries.find((one) => one.name === name) ?? null;
  if (entry === null)
    return {
      kind: "refused",
      why: `the program ${name} is not listed: list it under Programs in the garden's settings`,
    };
  const shown = shownNameOf(entries, here.called)(name);
  if (entry.machine !== here.machine)
    return {
      kind: "elsewhere",
      why: `${shown} is listed for ${here.words(entry.machine)}, not for ${here.words(here.machine)}, where this Tendy runs`,
    };
  if (!entry.on)
    return {
      kind: "refused",
      why: `${shown} is turned off: turn it on under Programs in the garden's settings`,
    };
  return { kind: "chosen", entry };
};

export const shownNameOf =
  (entries: readonly ProgramEntry[], called: (kind: AdapterKind) => string) =>
  (name: ProgramName): string => {
    const entry = entries.find((one) => one.name === name) ?? null;
    if (entry === null) return String(name);
    const twins = entries.filter(
      (one) => one.machine === entry.machine && one.kind === entry.kind,
    );
    return twins.length > 1 ? String(name) : called(entry.kind);
  };
