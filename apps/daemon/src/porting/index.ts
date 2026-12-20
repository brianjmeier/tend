import type { BuildId } from "../../../../packages/protocol/src/index";
import type { Broken, CodeChecked } from "../prepare/code";

export type FolderState =
  | { readonly kind: "repository"; readonly changed: readonly string[] }
  | { readonly kind: "not-a-repository"; readonly why: string };

export type AgentEnded =
  | { readonly kind: "ended" }
  | { readonly kind: "failed"; readonly why: string };

export type Committed =
  | { readonly kind: "committed"; readonly commit: string }
  | { readonly kind: "failed"; readonly why: string };

export type Left =
  | { readonly kind: "broken"; readonly broken: readonly Broken[] }
  | { readonly kind: "unknown"; readonly why: string }
  | { readonly kind: "agent"; readonly why: string }
  | { readonly kind: "folder"; readonly why: string };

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
  port(brief: string): Promise<AgentEnded>;
  commit(subject: string, files: readonly string[]): Promise<Committed>;
  ask(call: PortCall): Promise<void>;
};

export type Ported =
  | { readonly kind: "fits" }
  | {
      readonly kind: "ported";
      readonly commit: string;
      readonly changed: readonly string[];
    }
  | { readonly kind: "asked"; readonly call: PortCall };

const MOST_DIAGNOSTICS = 40;

const isClean = (checked: CodeChecked): boolean =>
  checked.kind === "fits" ||
  checked.kind === "kept" ||
  checked.kind === "empty";

const leftOf = (checked: CodeChecked): Left => {
  if (checked.kind === "breaks")
    return { kind: "broken", broken: checked.broken };
  if (checked.kind === "unknown") return { kind: "unknown", why: checked.why };
  return { kind: "broken", broken: [] };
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
    "When you are done, end your turn. Tend checks the folder again against the new SDK itself.",
  ].join("\n");

const asked = async (
  parts: PortParts,
  left: Left,
  changed: readonly string[],
): Promise<Ported> => {
  const call = { folder: parts.folder, build: parts.build, left, changed };
  await parts.ask(call);
  return { kind: "asked", call };
};

export const portFolder = async (parts: PortParts): Promise<Ported> => {
  const before = await parts.check();
  if (isClean(before)) return { kind: "fits" };
  if (before.kind !== "breaks") return asked(parts, leftOf(before), []);
  const state = await parts.state();
  if (state.kind === "not-a-repository")
    return asked(parts, { kind: "folder", why: state.why }, []);
  if (state.changed.length > 0)
    return asked(
      parts,
      {
        kind: "folder",
        why: `${parts.folder} has changes that are not committed (${state.changed.join(", ")}), and a port would mix with them: commit or set them aside first`,
      },
      [],
    );
  const ended = await parts.port(
    briefOf(parts, before.broken, await parts.sdkChange()),
  );
  const after = await parts.state();
  const changed = after.kind === "repository" ? after.changed : [];
  if (ended.kind === "failed")
    return asked(parts, { kind: "agent", why: ended.why }, changed);
  const checked = await parts.check();
  if (!isClean(checked)) return asked(parts, leftOf(checked), changed);
  if (changed.length === 0) return { kind: "fits" };
  const committed = await parts.commit(portSubject(parts.build), changed);
  if (committed.kind === "failed")
    return asked(parts, { kind: "folder", why: committed.why }, changed);
  return { kind: "ported", commit: committed.commit, changed };
};
