import { useEffect, useRef, useState } from "react";
import {
	Composer,
	IntakeChoice,
	Loader,
	Press,
	refusalOf,
	StateDot,
	type IntakePrefill,
	type RegionProps,
	useContextView,
	useRuntime,
	useScreen,
} from "tend/kit";

import type { WorkerRegion } from "./controller";
import { NewWorkerModelPicker } from "./new-worker-model-picker";

type Draft = {
	readonly message: string;
	readonly model: string;
	readonly repository: string;
	readonly mode: "conversation" | "isolated";
	readonly program: string | null;
	readonly link?: IntakePrefill["link"];
};

const draftKey = (contextId: string) => `tend.workers.new-draft.v1:${contextId}`;
const readDraft = (contextId: string): Draft | null => {
	try {
		const raw = window.sessionStorage.getItem(draftKey(contextId));
		if (raw === null) return null;
		const value: unknown = JSON.parse(raw);
		if (typeof value !== "object" || value === null) return null;
		const draft = value as Partial<Draft>;
		if (typeof draft.message !== "string" || typeof draft.model !== "string" || typeof draft.repository !== "string" || !(draft.program === null || typeof draft.program === "string")) return null;
		const link = draft.link;
		return { message: draft.message, model: draft.model, repository: draft.repository, mode: draft.mode === "conversation" ? "conversation" : "isolated", program: draft.program, ...(link !== undefined && typeof link.session === "string" && typeof link.board === "string" && typeof link.shape === "string" ? { link } : {}) };
	} catch { return null; }
};
const saveDraft = (contextId: string, draft: Draft, defaultRepository: string) => {
	try {
		if (draft.message === "" && draft.model === "" && draft.program === null && draft.link === undefined && draft.repository === defaultRepository && draft.mode === (defaultRepository === "" ? "conversation" : "isolated")) {
			window.sessionStorage.removeItem(draftKey(contextId));
		} else window.sessionStorage.setItem(draftKey(contextId), JSON.stringify(draft));
	} catch { /* The mounted draft remains usable if browser storage refuses. */ }
};

/** A draft is a conversation before there is a session. Its first send is
 * the authored delegate goal, which becomes the launched conversation's
 * first prompt. There is no second sessions.send to duplicate those words. */
export function NewWorker({
	dispatch,
	open,
	onClose,
	onAccepted,
	prefill,
	starting = false,
}: {
	readonly dispatch: RegionProps["dispatch"];
	readonly open: boolean;
	readonly starting?: boolean;
	readonly onClose: () => void;
	readonly onAccepted: (goal: string, slot: string | null) => void;
	readonly prefill?: IntakePrefill;
}) {
	const context = useContextView();
	const { start } = useRuntime();
	const phone = useScreen().kind === "phone";
	const region = context.draw as WorkerRegion | null;
	const repositories = region?.repositories ?? [];
	const defaultRepository = region?.defaultRepository ?? repositories[0] ?? "";
	const [saved] = useState(() => readDraft(context.id));
	const [message, setMessage] = useState(saved?.message ?? "");
	const [model, setModel] = useState(saved?.model ?? "");
	const [repository, setRepository] = useState(saved?.repository ?? defaultRepository);
	const [mode, setMode] = useState<"conversation" | "isolated">(saved?.mode ?? (defaultRepository === "" ? "conversation" : "isolated"));
	const [program, setProgram] = useState<string | null>(saved?.program ?? null);
	const [link, setLink] = useState<IntakePrefill["link"]>(saved?.link);
	const [pending, setPending] = useState(false);
	const [refusal, setRefusal] = useState<string | null>(null);
	const sending = useRef(false);
	const textarea = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		if (prefill?.prompt !== undefined) setMessage(prefill.prompt);
		if (prefill !== undefined) setLink(prefill.link);
	}, [prefill]);
	useEffect(() => {
		if (open) textarea.current?.focus();
	}, [open]);
	useEffect(() => {
		if (repository === "" && defaultRepository !== "") setRepository(defaultRepository);
	}, [repository, defaultRepository]);
	useEffect(() => {
		saveDraft(context.id, { message, model, repository, mode, program, ...(link === undefined ? {} : { link }) }, defaultRepository);
	}, [context.id, message, model, repository, mode, program, link, defaultRepository]);
	const send = async () => {
		const goal = message.trim();
		if (sending.current || starting || goal.length === 0) return;
		if (mode === "isolated" && repository.length === 0) {
			setRefusal("Add a repository in Workers settings before sending.");
			return;
		}
		sending.current = true;
		setPending(true);
		setRefusal(null);
		try {
			const submit = () => dispatch("delegate", {
				role: "frontline",
				goal,
				workspace: mode === "conversation" ? { mode: "conversation" } : { mode: "isolated", repository, branch: "main" },
				...(model.trim() === "" ? {} : { model: model.trim() }),
				...(link === undefined ? {} : { link }),
			});
			const answer = await (start === undefined ? submit() : start.run(program, submit));
			const slot = typeof answer === "object" && answer !== null && "slot" in answer && typeof answer.slot === "string" ? answer.slot : null;
			setMessage("");
			setModel("");
			setRepository(defaultRepository);
			setMode(defaultRepository === "" ? "conversation" : "isolated");
			setLink(undefined);
			setProgram(null);
			onAccepted(goal, slot);
		} catch (error) {
			setRefusal(refusalOf(error));
		} finally {
			sending.current = false;
			setPending(false);
		}
	};
	return <section style={{ display: open ? "flex" : "none" }} aria-label="New worker draft" className="min-h-[420px] flex-1 flex-col bg-paper" data-new-worker-draft="">
		<div className="flex items-center gap-2 border-b border-line px-4 py-3">
			<Press kind="quiet" size="sm" icon="chevron_l" disabled={pending} onClick={onClose}>Workers</Press>
			<h2 className="m-0 text-row-title font-semibold text-ink">New worker</h2>
		</div>
		<div className="flex min-h-0 flex-1 flex-col justify-end">
			<div className="mx-auto w-full max-w-[680px] px-4 pb-3">
				<p className="m-0 pb-3 text-prose text-muted">{starting ? "Starting worker…" : "What should this Worker do?"}</p>
				{starting ? null : <div className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-card px-3 py-3">
					<div className="flex min-w-[180px] flex-1 flex-col gap-1 text-meta text-muted"><span>Workspace</span>
						<IntakeChoice value={mode === "conversation" ? "Conversation · no checkout" : "Main · fresh clone"} options={[{ label: "Conversation · no checkout", value: "conversation" }, ...(repositories.length === 0 ? [] : [{ label: "Main · fresh clone", value: "isolated" }])]} onChoose={(value) => setMode(value === "isolated" ? "isolated" : "conversation")} />
					</div>
					{mode === "isolated" ? <div className="flex min-w-[180px] flex-1 flex-col gap-1 text-meta text-muted"><span>Repository</span>
						<IntakeChoice value={repository} icon="git" options={repositories.map((name) => ({ label: name, value: name }))} onChoose={setRepository} />
					</div> : null}
				</div>}
				{starting ? null : <p className="m-0 pt-2 text-note text-muted">{mode === "conversation" ? "This Worker starts with no checkout." : "A fresh clone gives this Worker its own checkout, separate from your existing working trees. It starts from main when you send the first message."}</p>}
			</div>
			{refusal === null ? null : <p role="alert" className="mx-auto w-full max-w-[680px] px-4 text-meta text-red">{refusal}</p>}
			<div className="mx-auto w-full max-w-[680px]">
				<Composer value={message} onChange={setMessage} textareaRef={textarea} placeholder="Message your new Worker…" model="" level="" modelInProvider disabled={pending || starting} attachable={false} phone={phone} onSend={() => void send()}
					provider={start === undefined || starting ? undefined : <NewWorkerModelPicker contextId={context.id} start={start} program={program} model={model} blocked={pending} dispatch={dispatch} onChoose={(picked, route) => { setProgram(picked === start.agent.program ? null : picked); setModel(route); }} />}
					footer={pending || starting ? <p role="status" className="m-0 px-4 py-2 text-note text-muted">Starting worker…</p> : undefined} />
			</div>
		</div>
	</section>;
}

/** The roster shows accepted work while a session is still provisioning. */
export function StartingRow({ goal }: { readonly goal: string }) {
	return <div aria-busy="true" data-starting={goal} className="grid h-[38px] grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-[10px] border-b border-line pl-3 pr-2">
		<StateDot state="working" />
		<span className="truncate text-row-title font-medium text-ink">{goal}</span>
		<span className="flex items-center gap-2 text-note text-muted"><Loader size="sm" label="starting" />starting</span>
	</div>;

}
