import { useRef, useState } from "react";
import { type DeskProps, IconButton, Press, sendsOnEnter } from "tend/kit";

import { messageOf } from "./lib/errors";
import { sessionIdOf } from "./lib/lead-slot";
import { projectFilterKey, type BacklogDrawLike } from "./presentation";
import type { PROJECT_LEAD_ACTION } from "./project-lead";

type Stage = DeskProps["stage"];

const ASK_LEAD: typeof PROJECT_LEAD_ACTION = "projectLead";

type Asking = { readonly kind: "idle" } | { readonly kind: "asking" } | { readonly kind: "failed"; readonly why: string };

function LeadComposer({ projectName, onAsk }: { readonly projectName: string; readonly onAsk: (words: string) => Promise<void> }) {
	const [words, setWords] = useState("");
	const [asking, setAsking] = useState<Asking>({ kind: "idle" });
	const busy = asking.kind === "asking";
	const send = async () => {
		const said = words.trim();
		if (said === "" || busy) return;
		setAsking({ kind: "asking" });
		try {
			await onAsk(said);
			setWords("");
			setAsking({ kind: "idle" });
		} catch (error) {
			setAsking({ kind: "failed", why: messageOf(error) });
		}
	};
	return (
		<div className="mx-auto flex w-full max-w-[720px] flex-col gap-[6px] px-5 pt-[26px]">
			<div className="border-t border-line" aria-busy={busy || undefined}>
				<textarea
					className="block w-full resize-none border-0 bg-transparent px-[14px] pb-1 pt-3 font-sans text-pane-title font-normal text-ink outline-none placeholder:text-faint"
					rows={Math.min(6, Math.max(1, words.split("\n").length))}
					value={words}
					placeholder={`Ask the lead about ${projectName}`}
					onInput={(event) => setWords((event.target as HTMLTextAreaElement).value)}
					onKeyDown={(event) => {
						if (!sendsOnEnter(event)) return;
						event.preventDefault();
						void send();
					}}
				/>
				<div className="flex items-center gap-1 px-2 pb-2 pt-1">
					<span className="flex-1" />
					<Press kind="primary" size="comfortable" icon="send" busy={busy} disabled={words.trim() === ""} onClick={() => void send()}>
						Ask
					</Press>
				</div>
			</div>
			{asking.kind === "failed" ? <div role="alert" className="text-note text-red">{asking.why}</div> : null}
		</div>
	);
}

/** The lead the station names for the project, else the one Brian's words
 *  just opened; the station names its lead until it archives it. */
const leadOf = (draw: BacklogDrawLike | null, project: string, opened: string | null): string | null => draw?.leads?.[project] ?? opened;

export function ProjectDesk({ project, draw, dispatch, stage, Conversation }: { readonly project: string; readonly draw: BacklogDrawLike | null; readonly dispatch: DeskProps["dispatch"]; readonly stage: Stage; readonly Conversation: DeskProps["Conversation"] }) {
	const [opened, setOpened] = useState<string | null>(null);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const named = draw?.projects.find((candidate) => candidate.id === project) ?? { id: project, name: project };
	const lead = leadOf(draw, project, opened);
	const askLead = async (words: string) => {
		const sessionId = sessionIdOf(await dispatchRef.current(ASK_LEAD, { project, words }));
		if (sessionId !== null) setOpened(sessionId);
	};
	return (
		<div data-project-desk={project} className="flex min-h-0 flex-1 flex-col">
			<div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3 phone:pl-4">
				<span className="flex min-w-0 items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Backlog</span>
					<span className="text-faint">›</span>
					<span className="truncate">{named.name}</span>
				</span>
				<span className="flex-1" />
				<IconButton name="search" label={`Filter Backlog by ${named.name}`} size={14} onClick={() => stage.open(projectFilterKey(named))} />
				<IconButton name="x" label="Close" size={16} onClick={() => stage.close()} />
			</div>
			<section data-project-lead={lead === null ? "none" : "standing"} aria-label="Project lead" className="flex min-h-0 flex-1 flex-col">
				{lead === null ? <LeadComposer projectName={named.name} onAsk={askLead} /> : <Conversation key={lead} sessionId={lead} />}
			</section>
		</div>
	);
}
