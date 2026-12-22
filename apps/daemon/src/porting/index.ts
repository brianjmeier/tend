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

// What a call was raised over. No errors means the check could not tell; worked means an agent had tried.
export type Problem = {
  readonly state: FolderState;
  readonly errors: readonly Broken[] | null;
  readonly worked: boolean;
};

// The last call over a folder nobody changed since: its errors are the same, known for the first time, or others.
export type Stood = {
  readonly said: string;
  readonly worked: boolean;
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
  // A digest of what these files hold now.
  contents(files: readonly string[]): Promise<string>;
  // The same digest from when the agent had ended, or null once nobody can tell its edits from the person's.
  left(): string | null;
  // The files whose type errors the agent was given.
  given(): readonly string[];
  port(brief: string, given: readonly string[]): Promise<AgentRun>;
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
): Promise<Ported> => {
  const state = await parts.state();
  const changed = changedIn(state);
  const before = await parts.contents(changed);
  const once = await parts.check();
  // Later nobody can tell the agent's edits from the person's, so a check that cannot tell runs again now.
  const checked = errorsOf(once) === null ? await parts.check() : once;
  const still = stillOf(checked);
  const problem = { state, errors: errorsOf(checked), worked: true };
  if (still !== null)
    return asked(
      parts,
      ended.kind === "failed"
        ? { kind: "agent", why: ended.why, still }
        : still,
      changed,
      problem,
    );
  if (state.kind === "not-a-repository")
    return asked(
      parts,
      { kind: "folder", why: state.why, still: null },
      [],
      problem,
    );
  if (changed.length === 0) return { kind: "fits" };
  const now = await parts.contents(changed);
  if (now !== parts.left()) {
    const meanwhile = now !== before;
    return asked(
      parts,
      {
        kind: "folder",
        why: "files there have changed since Tend last looked, so it cannot tell your edits from the agent's",
        still: meanwhile
          ? { kind: "unknown", why: "its files changed during the check" }
          : null,
      },
      changed,
      meanwhile ? { ...problem, errors: null } : problem,
    );
  }
  const others = changed.filter((file) => !parts.given().includes(file));
  if (others.length > 0)
    return asked(
      parts,
      {
        kind: "folder",
        why: `${others.join(", ")} changed too while the agent worked, with no type error for it to fix there, so Tend cannot tell whether you or the agent did it`,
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

export const portFolder = async (
  parts: PortParts,
  // How the agent of an earlier port ended, whose files were not looked at yet.
  unfinished: AgentEnded | null,
): Promise<Ported> => {
  if (unfinished !== null) return afterAgent(parts, unfinished);
  const state = await parts.state();
  const changed = changedIn(state);
  const checked = await parts.check();
  const errors = errorsOf(checked);
  const still = stillOf(checked);
  if (still === null) return { kind: "fits" };
  const stood = await parts.stood(state, errors);
  if (stood?.errors === "same") return { kind: "standing", said: stood.said };
  if (stood?.worked && (stood.errors === "first" || changed.length > 0))
    return asked(parts, still, changed, { state, errors, worked: true });
  const problem = { state, errors, worked: false };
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
    still.broken.map((one) => one.file),
  );
  if (ran.kind === "held") return ran;
  return ran.kind === "unstarted"
    ? asked(parts, { ...ran, still }, [], null)
    : afterAgent(parts, ran);
};
