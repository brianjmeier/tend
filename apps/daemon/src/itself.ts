import { BuildId, BUILD_GRAMMAR } from "../../../packages/protocol/src/index";
import {
  FROM_UNKNOWN,
  parseCommitId,
  type BuiltFrom,
  type CommitId,
} from "../../../packages/world/src/index";
import { ISOLATE_FLAG } from "./isolate/index";
import { PACK_PEER } from "./machines/local-archive";
import { PREPARE_FLAG } from "./prepare/index";

const COMPILED_ROOT = "/$bunfs/";

export const FETCH_PEER = "--fetch-peer";

export const HELPER_MODE = "helper";

export const VERSION_FLAG = "--version";

export const DATA_BUILD_FLAG = "--data-build";

export const BUILD_FLAG = "--build";

export type Itself =
  | {
      readonly kind: "compiled";
      readonly file: string;
      readonly build: BuildId;
      readonly sdk: string;
      readonly from: CommitId;
    }
  | {
      readonly kind: "source";
      readonly runtime: string;
      readonly entry: string;
    };

export type Seen = {
  readonly execPath: string;
  readonly main: string;
  readonly built: string | null;
  readonly sdk: string | null;
  readonly from: string | null;
};

export type Again = {
  readonly program: string;
  readonly args: readonly string[];
};

export type Mode =
  | { readonly kind: "isolate" }
  | { readonly kind: "helper"; readonly args: readonly string[] }
  | { readonly kind: "version"; readonly args: readonly string[] }
  | { readonly kind: "data-build"; readonly args: readonly string[] }
  | { readonly kind: "fetch-peer"; readonly args: readonly string[] }
  | { readonly kind: "pack-peer"; readonly args: readonly string[] }
  | { readonly kind: "prepare"; readonly args: readonly string[] }
  | { readonly kind: "daemon"; readonly args: readonly string[] };

export type Named =
  | { readonly kind: "named"; readonly build: BuildId }
  | { readonly kind: "refused"; readonly why: string };

export const itselfOf = (seen: Seen): Itself | string => {
  if (!seen.main.startsWith(COMPILED_ROOT))
    return { kind: "source", runtime: seen.execPath, entry: seen.main };
  if (seen.built === null)
    return `${seen.execPath} was compiled without a build name: build it with bun run build`;
  const build = BuildId.parse(seen.built);
  if (build.kind === "refused")
    return `${seen.execPath} was compiled as ${seen.built}, which is not a build's name: ${BUILD_GRAMMAR}`;
  if (seen.sdk === null)
    return `${seen.execPath} was compiled without the digest of the SDK it carries: build it with bun run build`;
  const from = parseCommitId(seen.from === null ? "" : seen.from);
  if (typeof from !== "string")
    return `${seen.execPath} was compiled without the commit it was made from: build it with bun run build`;
  return {
    kind: "compiled",
    file: seen.execPath,
    build: build.id,
    sdk: seen.sdk,
    from,
  };
};

export const builtFromOf = (itself: Itself): BuiltFrom =>
  itself.kind === "compiled"
    ? { kind: "commit", commit: itself.from }
    : FROM_UNKNOWN;

// Nix points a program at its own store's loader, which other machines lack.
export const peerProgramOf = (itself: Itself): string | null =>
  itself.kind === "compiled" && !itself.file.startsWith("/nix/store/")
    ? itself.file
    : null;

export const runsAgain = (itself: Itself, mode: readonly string[]): Again =>
  itself.kind === "compiled"
    ? { program: itself.file, args: [...mode] }
    : { program: itself.runtime, args: [itself.entry, ...mode] };

export const modeOf = (args: readonly string[]): Mode => {
  if (args.includes(ISOLATE_FLAG)) return { kind: "isolate" };
  if (args[0] === HELPER_MODE) return { kind: "helper", args: args.slice(1) };
  if (args[0] === VERSION_FLAG) return { kind: "version", args: args.slice(1) };
  if (args[0] === DATA_BUILD_FLAG)
    return { kind: "data-build", args: args.slice(1) };
  if (args[0] === FETCH_PEER)
    return { kind: "fetch-peer", args: args.slice(1) };
  if (args[0] === PACK_PEER) return { kind: "pack-peer", args: args.slice(1) };
  if (args[0] === PREPARE_FLAG) return { kind: "prepare", args: args.slice(1) };
  return { kind: "daemon", args };
};

export const buildOf = (itself: Itself, given: string | null): Named => {
  if (itself.kind === "compiled") {
    if (given === null) return { kind: "named", build: itself.build };
    return {
      kind: "refused",
      why: `${itself.file} is the build ${itself.build}, compiled in: it takes no ${BUILD_FLAG}`,
    };
  }
  if (given === null || given === "")
    return {
      kind: "refused",
      why: `a run from source is told its build: ${BUILD_FLAG} <name>`,
    };
  const build = BuildId.parse(given);
  if (build.kind === "refused")
    return {
      kind: "refused",
      why: `${BUILD_FLAG} ${build.refusal.text} is not a build's name: ${BUILD_GRAMMAR}`,
    };
  return { kind: "named", build: build.id };
};

export const versionOf = (itself: Itself, args: readonly string[]): Named => {
  if (args.length === 0) return buildOf(itself, null);
  if (args.length === 2 && args[0] === BUILD_FLAG)
    return buildOf(itself, args[1]!);
  return {
    kind: "refused",
    why: `${VERSION_FLAG} takes nothing compiled, and ${BUILD_FLAG} <name> from source, not ${args.join(" ")}`,
  };
};
