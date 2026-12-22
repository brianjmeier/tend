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

// The agent may still write and cannot be ended, so its files are left alone.
export type Held = { readonly kind: "held"; readonly why: string };

export type AgentRun =
  AgentEnded | Held | { readonly kind: "unstarted"; readonly why: string };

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

// In place of what an agent left: the person may have changed the files too, and nobody can tell whose edit is whose.
export const MIXED = "mixed";

// What a call was raised over. No errors means the check could not tell; left is what the changed files held when an agent left them, null when none worked there.
export type Problem = {
  readonly state: FolderState;
  readonly errors: readonly Broken[] | null;
  readonly left: string | null;
};

// The last call over a folder nobody changed since: its errors are the same, known for the first time, or others.
export type Stood = {
  readonly said: string;
  readonly left: string | null;
  readonly errors: "same" | "first" | "other";
};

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
  contents(files: readonly string[]): Promise<string>;
  port(brief: string): Promise<AgentRun>;
  commit(subject: string, files: readonly string[]): Promise<Committed>;
  ask(call: PortCall, problem: Problem | null): Promise<void>;
  stood(
    state: FolderState,
    errors: readonly Broken[] | null,
  ): Promise<Stood | null>;
};

export type Ported =
  | { readonly kind: "fits" }
  | {
      readonly kind: "ported";
      readonly commit: string;
      readonly changed: readonly string[];
    }
  | Held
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

const errorsOf = (checked: CodeChecked): readonly Broken[] | null => {
  if (checked.kind === "unknown") return null;
  if (checked.kind !== "breaks") return [];
  return checked.under.kind === "compared" ? checked.broken : null;
};

export const changedIn = (state: FolderState): readonly string[] =>
  state.kind === "repository" ? state.changed : [];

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

const afterAgent = async (
  parts: PortParts,
  ended: AgentEnded,
  state: FolderState,
  left: string,
  checked: CodeChecked,
): Promise<Ported> => {
  const changed = changedIn(state);
  const still = stillOf(checked);
  const problem = { state, errors: errorsOf(checked), left };
  if (still !== null)
    return asked(
      parts,
      ended.kind === "failed"
        ? { kind: "agent", why: ended.why, still }
        : still,
      changed,
      problem,
    );
  if (changed.length === 0) return { kind: "fits" };
  if (left === MIXED)
    return asked(
      parts,
      {
        kind: "folder",
        why: "Tend stopped while its agent worked, and files there have changed since it last looked, so it cannot tell your edits from the agent's",
        still: null,
      },
      changed,
      problem,
    );
  const committed = await parts.commit(portSubject(parts.build), changed);
  if (committed.kind === "failed")
    return asked(
      parts,
      { kind: "folder", why: committed.why, still: null },
      changed,
      problem,
    );
  return { kind: "ported", commit: committed.commit, changed };
};

const compared = async (
  parts: PortParts,
  ended: AgentEnded,
): Promise<Ported> => {
  const state = await parts.state();
  const left = await parts.contents(changedIn(state));
  return afterAgent(parts, ended, state, left, await parts.check());
};

export const portFolder = async (
  parts: PortParts,
  unfinished: AgentEnded | null,
): Promise<Ported> => {
  if (unfinished !== null) return compared(parts, unfinished);
  const state = await parts.state();
  const changed = changedIn(state);
  const checked = await parts.check();
  const errors = errorsOf(checked);
  const still = stillOf(checked);
  const stood = await parts.stood(state, errors);
  if (stood !== null && stood.errors === "same" && still !== null)
    return { kind: "standing", said: stood.said };
  const left = stood?.left ?? null;
  const first = stood?.errors === "first";
  if (
    left !== null &&
    (still === null
      ? first && left === (await parts.contents(changed))
      : first || changed.length > 0)
  )
    return afterAgent(parts, { kind: "ended" }, state, left, checked);
  if (still === null) return { kind: "fits" };
  const problem = { state, errors, left: null };
  if (still.kind === "unknown") return asked(parts, still, [], problem);
  if (state.kind === "not-a-repository")
    return asked(parts, { kind: "folder", why: state.why, still }, [], problem);
  if (changed.length > 0)
    return asked(
      parts,
      {
        kind: "folder",
        why: `${parts.folder} has changes that are not committed (${changed.join(", ")}), and a port would mix with them: commit or set them aside first`,
        still,
      },
      [],
      problem,
    );
  const ran = await parts.port(
    briefOf(parts, still.broken, await parts.sdkChange()),
  );
  if (ran.kind === "held") return ran;
  return ran.kind === "unstarted"
    ? asked(parts, { ...ran, still }, [], null)
    : compared(parts, ran);
};
