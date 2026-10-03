import { IntakeChoice, Press, type RegionProps, type TendBoardSession } from "tend/kit";

import type { WorkerRegion } from "./controller";
import type { WorkerLaunchWorkspace } from "./lib/roster-entry";
import { slotFromDisplayName } from "./lib/worker-identity";

export type DraftWorkspace = { readonly mode: "conversation" } | { readonly mode: "isolated"; readonly repository: string };

export const workspaceWire = (workspace: DraftWorkspace) =>
	workspace.mode === "conversation" ? { mode: "conversation" as const } : { mode: "isolated" as const, repository: workspace.repository, branch: "main" };

export const defaultWorkspaceOf = (region: WorkerRegion | null): DraftWorkspace => {
	const repository = region?.defaultRepository ?? region?.repositories?.[0] ?? "";
	return repository === "" ? { mode: "conversation" } : { mode: "isolated", repository };
};

export const draftWorkspaceOf = (workspace: WorkerLaunchWorkspace): DraftWorkspace =>
	workspace.mode === "isolated" && workspace.repository !== undefined ? { mode: "isolated", repository: workspace.repository } : { mode: "conversation" };

const textOf = (answer: unknown, key: string): string | null =>
	typeof answer === "object" && answer !== null && key in answer && typeof (answer as Record<string, unknown>)[key] === "string" ? (answer as Record<string, string>)[key]! : null;

export const slotOf = (answer: unknown): string | null => textOf(answer, "slot");

export const sessionIdOf = (answer: unknown): string | null => textOf(answer, "sessionId");

export const letDraftGo = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("discardDraft", { slot }).catch(() => {});
};

export const restDraft = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("restDraft", { slot }).catch(() => {});
};

export const reviveDraft = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("reviveDraft", { slot }).catch(() => {});
};

export const draftSessionOf = <Session extends Pick<TendBoardSession, "id" | "displayName">>(sessions: readonly Session[], slot: string | null): Session | undefined =>
	slot === null ? undefined : sessions.find((session) => slotFromDisplayName(session.displayName) === slot);

const FRESH_CLONE = "Fresh clone of main";
const NO_CHECKOUT = "No checkout";

export function DraftBar({ workspace, repositories, onChoose, onDiscard, refusal }: {
	readonly workspace: DraftWorkspace;
	readonly repositories: readonly string[];
	readonly onChoose: (workspace: DraftWorkspace) => void;
	readonly onDiscard: () => void;
	readonly refusal: string | null;
}) {
	const repository = workspace.mode === "isolated" ? workspace.repository : repositories[0] ?? "";
	const places = [...(repositories.length === 0 ? [] : [{ label: FRESH_CLONE, value: "isolated" }]), { label: NO_CHECKOUT, value: "conversation" }];
	return <div className="mx-auto flex w-full max-w-[680px] flex-col gap-1 px-4 pt-3" data-draft-head="">
		<div className="flex flex-wrap items-center gap-2" data-draft-choices="">
			<IntakeChoice value={workspace.mode === "conversation" ? NO_CHECKOUT : FRESH_CLONE} options={places} onChoose={(value) => onChoose(value === "isolated" ? { mode: "isolated", repository } : { mode: "conversation" })} />
			{workspace.mode === "isolated" ? <IntakeChoice value={workspace.repository} icon="git" options={repositories.map((name) => ({ label: name, value: name }))} onChoose={(name) => onChoose({ mode: "isolated", repository: name })} /> : null}
			<span className="flex-1" />
			<Press kind="ghost" size="sm" icon="trash" onClick={onDiscard}>Discard draft</Press>
		</div>
		{refusal === null ? null : <p role="alert" className="m-0 text-note text-red">{refusal}</p>}
	</div>;
}
