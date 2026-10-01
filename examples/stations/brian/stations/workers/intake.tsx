import { IntakeChoice, type RegionProps, type TendBoardSession } from "tend/kit";

import type { WorkerRegion } from "./controller";
import type { WorkerLaunchWorkspace } from "./lib/roster-entry";
import { slotFromDisplayName } from "./lib/worker-identity";

/** Where a draft works: a conversation with no checkout, or a fresh clone. */
export type DraftWorkspace = { readonly mode: "conversation" } | { readonly mode: "isolated"; readonly repository: string };

export const workspaceWire = (workspace: DraftWorkspace) =>
	workspace.mode === "conversation" ? { mode: "conversation" as const } : { mode: "isolated" as const, repository: workspace.repository, branch: "main" };

export const defaultWorkspaceOf = (region: WorkerRegion | null): DraftWorkspace => {
	const repository = region?.defaultRepository ?? region?.repositories?.[0] ?? "";
	return repository === "" ? { mode: "conversation" } : { mode: "isolated", repository };
};

/** The workspace a draft was started on, as the choice names it. */
export const draftWorkspaceOf = (workspace: WorkerLaunchWorkspace): DraftWorkspace =>
	workspace.mode === "isolated" && workspace.repository !== undefined ? { mode: "isolated", repository: workspace.repository } : { mode: "conversation" };

const textOf = (answer: unknown, key: string): string | null =>
	typeof answer === "object" && answer !== null && key in answer && typeof (answer as Record<string, unknown>)[key] === "string" ? (answer as Record<string, string>)[key]! : null;

/** The draft's slot a `prestart` or `newWorker` answered with. */
export const slotOf = (answer: unknown): string | null => textOf(answer, "slot");

/** The draft's session a `newWorker` answered with, once one stands. */
export const sessionIdOf = (answer: unknown): string | null => textOf(answer, "sessionId");

/** Let a draft go, session and clone. */
export const letDraftGo = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("discardDraft", { slot }).catch(() => {});
};

/** Rest a draft stepped away from: its program stops, its words wait. */
export const restDraft = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("restDraft", { slot }).catch(() => {});
};

/** Stand a rested draft again: its screen is back. */
export const reviveDraft = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("reviveDraft", { slot }).catch(() => {});
};

/** The session a draft's slot stands for, once its record exists. */
export const draftSessionOf = <Session extends Pick<TendBoardSession, "id" | "displayName">>(sessions: readonly Session[], slot: string | null): Session | undefined =>
	slot === null ? undefined : sessions.find((session) => slotFromDisplayName(session.displayName) === slot);

/** The draft's one decision a conversation cannot make for itself: where it works. */
export function DraftChoices({ workspace, repositories, onChoose }: {
	readonly workspace: DraftWorkspace;
	readonly repositories: readonly string[];
	readonly onChoose: (workspace: DraftWorkspace) => void;
}) {
	const repository = workspace.mode === "isolated" ? workspace.repository : repositories[0] ?? "";
	return <div className="flex flex-col gap-2" data-draft-choices="">
		<div className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-card px-3 py-3">
			<div className="flex min-w-[180px] flex-1 flex-col gap-1 text-meta text-muted"><span>Workspace</span>
				<IntakeChoice value={workspace.mode === "conversation" ? "Conversation · no checkout" : "Main · fresh clone"} options={[{ label: "Conversation · no checkout", value: "conversation" }, ...(repositories.length === 0 ? [] : [{ label: "Main · fresh clone", value: "isolated" }])]} onChoose={(value) => onChoose(value === "isolated" ? { mode: "isolated", repository } : { mode: "conversation" })} />
			</div>
			{workspace.mode === "isolated" ? <div className="flex min-w-[180px] flex-1 flex-col gap-1 text-meta text-muted"><span>Repository</span>
				<IntakeChoice value={workspace.repository} icon="git" options={repositories.map((name) => ({ label: name, value: name }))} onChoose={(name) => onChoose({ mode: "isolated", repository: name })} />
			</div> : null}
		</div>
		<p className="m-0 text-note text-muted">{workspace.mode === "conversation" ? "This Worker starts with no checkout." : "A fresh clone of main gives this Worker its own checkout, separate from your existing working trees."}</p>
	</div>;
}
