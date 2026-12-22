import type { BuildId } from "../../../../packages/protocol/src/index";
import type { Broken, CodeChecked } from "../prepare/code";
import { LEAVE_RESULT } from "../tendies/finishing";

export type FolderState =
  | {
      readonly kind: "repository";
      readonly tree: string | null;
      readonly changed: readonly string[];
    }
  | { readonly kind: "not-a-repository"; readonly why: string };

export type AgentEnded =
  | { readonly kind: "ended" }
  | { readonly kind: "failed"; readonly why: string };

export type AgentRun =
  AgentEnded | { readonly kind: "unstarted"; readonly why: string };

export type Committed =
  | { readonly kind: "committed"; readonly commit: string }
  | { readonly kind: "failed"; readonly why: string };

export type Still =
  | { readonly kind: "broken"; readonly broken: readonly Broken[] }
  | { readonly kind: "unknown"; readonly why: string };

export type Left =
  | Still
  | {
      readonly kind: "agent" | "unstarted";
      readonly why: string;
      readonly still: Still;
    }
  | {
      readonly kind: "folder";
      readonly why: string;
      readonly still: Still | null;
    };

export type Problem = { readonly state: FolderState; readonly still: Still };

export type PortCall = {
  readonly folder: string;
  readonly build: BuildId;
  readonly left: Left;
  readonly changed: readonly string[];
};

export type PortParts = {
  readonly folder: string;
  readonly build: BuildId;
  readonly candidateSdk: string;
  check(): Promise<CodeChecked>;
  sdkChange(): Promise<string>;
  state(): Promise<FolderState>;
  port(brief: string): Promise<AgentRun>;
  commit(subject: string, files: readonly string[]): Promise<Committed>;
  ask(call: PortCall, problem: Problem | null): Promise<void>;
  standing(problem: Problem): Promise<string | null>;
  unfinished(): Promise<AgentEnded | null>;
};

export type Ported =
  | { readonly kind: "fits" }
  | {
      readonly kind: "ported";
      readonly commit: string;
      readonly changed: readonly string[];
    }
  | { readonly kind: "asked"; readonly call: PortCall }
  | { readonly kind: "standing"; readonly said: string };

const MOST_DIAGNOSTICS = 40;

const stillOf = (checked: CodeChecked): Still | null => {
  if (checked.kind === "breaks")
    return { kind: "broken", broken: checked.broken };
  return checked.kind === "unknown"
    ? { kind: "unknown", why: checked.why }
    : null;
};

const diagnosticLine = (broken: Broken): string =>
  `- ${broken.file}: ${broken.count} ${broken.count === 1 ? "error" : "errors"}, first ${broken.first.code} at ${broken.first.at}: ${broken.first.message}`;

export const portSubject = (build: BuildId): string =>
  `Port this folder to the SDK of Tend build ${build}`;

export const briefOf = (
  parts: Pick<PortParts, "folder" | "build" | "candidateSdk">,
  broken: readonly Broken[],
  change: string,
): string =>
  [
    `Tend build ${parts.build} carries a newer SDK, and the code in ${parts.folder} has type errors under it that it does not have under the running build, so the update waits.`,
    `Edit the files in ${parts.folder} so they type-check against the SDK at ${parts.candidateSdk}. Change only what the SDK moved; keep what each file does. Do not commit, and do not touch anything outside ${parts.folder}.`,
    "",
    "The errors, by file:",
    ...broken.slice(0, MOST_DIAGNOSTICS).map(diagnosticLine),
    ...(broken.length > MOST_DIAGNOSTICS
      ? [`- and ${broken.length - MOST_DIAGNOSTICS} more files`]
      : []),
    "",
    "What changed in the SDK between the running build and this one:",
    change,
    "",
    `When the edits are done, leave your result with ${LEAVE_RESULT}. Tend then checks the folder against the new SDK itself.`,
  ].join("\n");

const asked = async (
  parts: PortParts,
  left: Left,
  changed: readonly string[],
  problem: Problem | null,
): Promise<Ported> => {
  const call = { folder: parts.folder, build: parts.build, left, changed };
  await parts.ask(call, problem);
  return { kind: "asked", call };
};

const compared = async (
  parts: PortParts,
  ended: AgentEnded,
): Promise<Ported> => {
  const state = await parts.state();
  const changed = state.kind === "repository" ? state.changed : [];
  const still = stillOf(await parts.check());
  if (still !== null)
    return asked(
      parts,
      ended.kind === "failed"
        ? { kind: "agent", why: ended.why, still }
        : still,
      changed,
      { state, still },
    );
  if (changed.length === 0) return { kind: "fits" };
  const committed = await parts.commit(portSubject(parts.build), changed);
  if (committed.kind === "failed")
    return asked(
      parts,
      { kind: "folder", why: committed.why, still: null },
      changed,
      null,
    );
  return { kind: "ported", commit: committed.commit, changed };
};

export const portFolder = async (parts: PortParts): Promise<Ported> => {
  const unfinished = await parts.unfinished();
  if (unfinished !== null) return compared(parts, unfinished);
  const still = stillOf(await parts.check());
  if (still === null) return { kind: "fits" };
  const state = await parts.state();
  const problem = { state, still };
  const said = await parts.standing(problem);
  if (said !== null) return { kind: "standing", said };
  if (still.kind === "unknown") return asked(parts, still, [], problem);
  if (state.kind === "not-a-repository")
    return asked(parts, { kind: "folder", why: state.why, still }, [], problem);
  if (state.changed.length > 0)
    return asked(
      parts,
      {
        kind: "folder",
        why: `${parts.folder} has changes that are not committed (${state.changed.join(", ")}), and a port would mix with them: commit or set them aside first`,
        still,
      },
      [],
      problem,
    );
  const ran = await parts.port(
    briefOf(parts, still.broken, await parts.sdkChange()),
  );
  return ran.kind === "unstarted"
    ? asked(parts, { ...ran, still }, [], null)
    : compared(parts, ran);
};
