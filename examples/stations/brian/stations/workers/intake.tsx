import { useEffect, useRef, useState } from "react";
import {
	Composer,
	DefaultConversationActivity,
	IntakeChoice,
	Press,
	refusalOf,
	type IntakePrefill,
	type RegionProps,
	type TendBoardSession,
	useStationView,
	useRuntime,
	useScreen,
	UserTurn,
} from "tend/kit";

import type { WorkerRegion } from "./controller";
import type { WorkerLaunchWorkspace } from "./lib/roster-entry";
import { slotFromDisplayName } from "./lib/worker-identity";
import { NewWorkerModelPicker } from "./new-worker-model-picker";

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

/** The slot a `prestart` answered with. */
export const slotOf = (answer: unknown): string | null =>
	typeof answer === "object" && answer !== null && "slot" in answer && typeof answer.slot === "string" ? answer.slot : null;

/** Let a draft go, session and clone; a refusal leaves it to the reap. */
export const letDraftGo = (dispatch: RegionProps["dispatch"], slot: string): void => {
	void dispatch("discardDraft", { slot }).catch(() => {});
};

/** The session a draft's slot stands for, once its record exists. */
export const draftSessionOf = (sessions: readonly Pick<TendBoardSession, "id" | "displayName" | "unlisted" | "conversation">[], slot: string | null) =>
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

type Draft = {
	readonly requestId: string;
	readonly slot: string | null;
	readonly workspace: DraftWorkspace;
	readonly program: string | null;
	readonly model: string;
};

/** New worker: a Worker started the moment it is asked for. The draft is
 *  the started session's own desk; this stands in for it only until the
 *  session's record exists, holding what is typed — and a first message
 *  sent that early, under the same leaf a running turn wears — and hands
 *  both over. Closing it lets the draft go. */
export function NewWorker({
	dispatch,
	open,
	onClose,
	onHandedOff,
	prefill,
}: {
	readonly dispatch: RegionProps["dispatch"];
	readonly open: boolean;
	readonly onClose: () => void;
	readonly onHandedOff: (sessionId: string) => void;
	readonly prefill?: IntakePrefill;
}) {
	const station = useStationView();
	const { start } = useRuntime();
	const phone = useScreen().kind === "phone";
	const region = station.draw as WorkerRegion | null;
	const repositories = region?.repositories ?? [];
	const [draft, setDraft] = useState<Draft | null>(null);
	const [words, setWords] = useState("");
	const [sent, setSent] = useState<string | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const current = useRef<Draft | null>(null);
	const replied = useRef(false);
	const textarea = useRef<HTMLTextAreaElement>(null);
	current.current = draft;

	const letGo = (slot: string | null) => {
		if (slot !== null) letDraftGo(dispatch, slot);
	};
	const begin = async (workspace: DraftWorkspace, program: string | null, model: string) => {
		const requestId = crypto.randomUUID();
		const previous = current.current;
		const next: Draft = { requestId, slot: null, workspace, program, model };
		current.current = next;
		setDraft(next);
		setRefusal(null);
		letGo(previous?.slot ?? null);
		const link = prefill?.link;
		const submit = () => dispatch("prestart", {
			requestId,
			workspace: workspaceWire(workspace),
			...(model === "" ? {} : { model }),
			...(link === undefined ? {} : { link }),
		});
		try {
			const answer = await (start === undefined ? submit() : start.run(program, submit));
			const slot = slotOf(answer);
			if (current.current?.requestId !== requestId) return letGo(slot);
			const started = { ...next, slot };
			current.current = started;
			setDraft(started);
		} catch (error) {
			if (current.current?.requestId === requestId) setRefusal(refusalOf(error));
		}
	};
	const reset = () => {
		current.current = null;
		replied.current = false;
		setDraft(null);
		setWords("");
		setSent(null);
		setRefusal(null);
	};

	useEffect(() => {
		if (!open || current.current !== null) return;
		setWords(prefill?.prompt ?? "");
		void begin(defaultWorkspaceOf(region), null, "");
	}, [open]);
	useEffect(() => {
		if (open) textarea.current?.focus();
	}, [open]);

	const session = draftSessionOf(station.sessions, draft?.slot ?? null);
	useEffect(() => {
		if (session === undefined || !open) return;
		const handOff = () => {
			reset();
			onHandedOff(session.id);
		};
		if (sent === null) {
			if (words.trim() !== "") void dispatch("holdDraftWords", { workerId: session.id, words }).catch(() => {});
			handOff();
			return;
		}
		if (!replied.current) {
			replied.current = true;
			void dispatch("replyToWorker", { workerId: session.id, text: sent }).catch((error: unknown) => setRefusal(refusalOf(error)));
		}
		const glance = session.conversation;
		if (glance?.status === "running" || (glance?.revision ?? 0) > 0) handOff();
	}, [session, sent, open]);

	const close = () => {
		letGo(current.current?.slot ?? null);
		reset();
		onClose();
	};
	const send = () => {
		const goal = words.trim();
		if (goal === "" || sent !== null) return;
		setSent(goal);
		setWords("");
	};
	const restart = (workspace: DraftWorkspace) => {
		if (draft !== null) void begin(workspace, draft.program, draft.model);
	};
	return <section style={{ display: open ? "flex" : "none" }} aria-label="New worker draft" className="min-h-[420px] flex-1 flex-col bg-paper" data-new-worker-draft="">
		<div className="flex items-center gap-2 border-b border-line px-4 py-3">
			<Press kind="quiet" size="sm" icon="chevron_l" onClick={close}>Workers</Press>
			<h2 className="m-0 text-row-title font-semibold text-ink">New worker</h2>
		</div>
		<div className="flex min-h-0 flex-1 flex-col justify-end">
			<div className="mx-auto w-full max-w-[680px] px-4 pb-3">
				{sent === null ? <>
					<p className="m-0 pb-3 text-prose text-muted">What should this Worker do?</p>
					{draft === null ? null : <DraftChoices workspace={draft.workspace} repositories={repositories} onChoose={restart} />}
				</> : <>
					<UserTurn delivery="sending">{sent}</UserTurn>
					<DefaultConversationActivity sessionId={session?.id ?? ""} epoch={null} status="running" />
				</>}
			</div>
			{refusal === null ? null : <p role="alert" className="mx-auto w-full max-w-[680px] px-4 text-meta text-red">{refusal}</p>}
			<div className="mx-auto w-full max-w-[680px]">
				<Composer value={words} onChange={setWords} textareaRef={textarea} placeholder="Message your new Worker…" model="" level="" modelInProvider disabled={sent !== null} attachable={false} phone={phone} onSend={send}
					provider={start === undefined || draft === null ? undefined : <NewWorkerModelPicker stationId={station.id} start={start} program={draft.program} model={draft.model} blocked={sent !== null} dispatch={dispatch} onChoose={(picked, route) => void begin(draft.workspace, picked === start.agent.program ? null : picked, route)} />} />
			</div>
		</div>
	</section>;
}
