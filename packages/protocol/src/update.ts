import {
  decodeWith,
  eitherShape,
  isRecord,
  shaped,
  struct,
  text,
  type Shaped,
} from "./decode";
import { BuildId } from "./health";

export const HOLD_PATHS = {
  whenIdle: "/v1/update/hold-when-idle",
  forced: "/v1/update/force-hold",
  now: "/v1/update/hold",
} as const;

export const HOLD_TYPE = "application/x-tend-update-hold";

export const HOLD_PRIVATE = "update-hold-private";

export const HOLD_POSTPONED = "update-postponed";

export type UpdateLine =
  | {
      readonly kind: "waiting";
      readonly tendies: number;
      readonly linked: number;
      readonly placing: string | null;
    }
  | { readonly kind: "placing"; readonly machine: string }
  | { readonly kind: "ready"; readonly lease: string };

const NONE = "none";

export const updateLineText = (line: UpdateLine): string => {
  if (line.kind === "waiting")
    return `waiting ${line.tendies} ${line.linked} ${line.placing ?? NONE}`;
  if (line.kind === "placing") return `waiting for ${line.machine}'s deploy`;
  return `ready ${line.lease}`;
};

const COUNT = /^(0|[1-9]\d*)$/;

const PLACING = /^waiting for (\S+)'s deploy$/;

export const updateLineOf = (line: string): UpdateLine | null => {
  const placing = PLACING.exec(line);
  if (placing !== null) return { kind: "placing", machine: placing[1]! };
  const words = line.split(" ");
  if (words[0] === "ready" && words.length === 2 && words[1] !== "")
    return { kind: "ready", lease: words[1]! };
  if (
    words[0] !== "waiting" ||
    words.length !== 4 ||
    !COUNT.test(words[1]!) ||
    !COUNT.test(words[2]!) ||
    words[3] === ""
  )
    return null;
  return {
    kind: "waiting",
    tendies: Number(words[1]),
    linked: Number(words[2]),
    placing: words[3] === NONE ? null : words[3]!,
  };
};

export type Committing = { readonly lease: string };

export const committing = struct<Committing>({ lease: text });

export type Porting = { readonly build: BuildId };

export const portingBuild = struct<Porting>({ build: BuildId });

export type Platform = { readonly url: string; readonly signature: string };

type LocalPlatforms = { readonly "darwin-aarch64": Platform };
type PublicPlatforms = LocalPlatforms & {
  readonly "linux-x86_64": Platform;
  readonly "linux-aarch64": Platform;
};

const platform = struct<Platform>({ url: text, signature: text });
const local = struct<LocalPlatforms>({ "darwin-aarch64": platform });
const published = struct<PublicPlatforms>({
  "darwin-aarch64": platform,
  "linux-x86_64": platform,
  "linux-aarch64": platform,
});

export type UpdateManifest = {
  readonly version: string;
  readonly notes: string;
  readonly pub_date: string;
  readonly commit: string;
  readonly platforms: LocalPlatforms | PublicPlatforms;
};

export const updateManifest: Shaped<UpdateManifest> = struct<UpdateManifest>({
  version: text,
  notes: text,
  pub_date: text,
  commit: text,
  platforms: shaped(eitherShape([published, local]), (value, where, refuse) =>
    (isRecord(value) && "linux-x86_64" in value ? published : local).decode(
      value,
      where,
      refuse,
    ),
  ),
});

export const manifestOf = (bytes: Uint8Array): UpdateManifest | null => {
  try {
    const read = decodeWith(
      updateManifest,
      JSON.parse(new TextDecoder().decode(bytes)),
    );
    return read.kind === "decoded" ? read.value : null;
  } catch {
    return null;
  }
};

export type Tests = "tested" | "untested";

const UNTESTED = " untested";

export const notesOf = (build: BuildId, tests: Tests): string =>
  tests === "untested" ? `${build}${UNTESTED}` : build;

export const notesBuild = (
  notes: string,
): { readonly build: BuildId; readonly tests: Tests } | null => {
  const tests: Tests = notes.endsWith(UNTESTED) ? "untested" : "tested";
  const parsed = BuildId.parse(
    tests === "untested" ? notes.slice(0, -UNTESTED.length) : notes,
  );
  return parsed.kind === "id" ? { build: parsed.id, tests } : null;
};

export const POKE_SOCKET = "update-check.sock";

export const POKE_PATH = "/native/update-check";

export type PokeHeard =
  "checking" | "already-checking" | "not-running" | "not-asked";

export const pokeHeard = (status: number | null): PokeHeard => {
  if (status === null) return "not-running";
  if (status === 202) return "checking";
  return status === 503 ? "already-checking" : "not-asked";
};
