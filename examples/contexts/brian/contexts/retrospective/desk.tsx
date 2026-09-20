import { useRef, useState } from "react";
import { Composer, controlKey, type Controls, type DeskProps, EmptyState, IconButton, Link, Menu, type MenuItem, Press, Refusal, useControls, useDismiss } from "tend/kit";

import type { WorkerCard } from "./lib/worker-delegation";
import { DiscussionWord, EYEBROW, SeverityChip } from "./marks";
import { dateWordOf, QUESTION_WORD } from "./presentation";
import { stagedFindingOf, type DrawnFinding, type DrawnRun, type RetrospectiveDraw } from "./view";

/* The DESK: one finding's conversation. Its head (the question, the
   severity, the subject, what, since) over a composer whose first words
   start the discussion's session; once one stands, tend.view.tsx draws that
   session's conversation under the same head. */

/** The subject as the desk prints it: a link when the ledger gave the subject a url, mono text otherwise — never a url made up. */
function Subject({ finding }: { readonly finding: DrawnFinding }) {
	if (finding.url === undefined) return <span data-subject="" className="font-mono text-fact text-ink">{finding.subject}</span>;
	return <Link href={finding.url} label={`${finding.subject} on its source`} className="font-mono text-fact"><span data-subject="">{finding.subject}</span></Link>;
}

/** The finding in full, read before the words: the question as the eyebrow, the severity chip and the subject, what went wrong, what happened since, the run's day. The head of the finding's conversation, standing or not yet started. */
export function FindingHead({ finding, run }: { readonly finding: DrawnFinding; readonly run: DrawnRun }) {
	return (
		<div data-finding-head={finding.id} className="mx-auto flex w-[800px] max-w-full flex-col gap-3 px-5 pb-4 pt-[26px]">
			<span data-question="" className={EYEBROW}>Q{finding.question} · {QUESTION_WORD[finding.question]}</span>
			<span className="flex flex-wrap items-center gap-2">
				<SeverityChip severity={finding.severity} />
				<Subject finding={finding} />
			</span>
			<p data-what="" className="m-0 text-[21px] font-semibold leading-[1.3] text-ink">{finding.what}</p>
			<p data-since="" className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-muted">{finding.since}</p>
			<span data-run-day="" className="text-meta text-faint">Retrospective of {dateWordOf(run.at)}</span>
		</div>
	);
}

/** The composer before there is a conversation: the first words start the discussion — `discuss {finding, message}` clones and briefs one session with them as its opening; until the draw carries it, every further send reaches the same session. */
function FirstWords({ finding, controls }: { readonly finding: DrawnFinding; readonly controls: Controls }) {
	const [words, setWords] = useState("");
	const key = controlKey("discuss", finding.id);
	const state = controls.state(key);
	const busy = state.busy === true;
	const send = () => {
		const message = words.trim();
		if (message === "" || busy) return;
		controls.run(key, "discuss", { finding: finding.id, message }, () => {
			setWords("");
			return "";
		});
	};
	return (
		<div data-first-words={finding.id} className="mx-auto mt-auto flex w-[800px] max-w-full flex-col gap-[6px] px-5 pb-5 pt-[22px]">
			<Composer placeholder="Say what you make of it — the first message starts the discussion" value={words} onChange={setWords} model="" level="" disabled={busy} footer={null} padding="" onSend={send} />
			<Refusal text={state.failure} />
		</div>
	);
}

export function Desk({ draw, dispatch, staged, stage }: DeskProps<RetrospectiveDraw, WorkerCard>) {
	const controls = useControls(dispatch);
	const [menu, setMenu] = useState(false);
	const menuRoot = useRef<HTMLDivElement>(null);
	useDismiss(menu, (target) => target instanceof Element && menuRoot.current?.contains(target) === true, () => setMenu(false));
	if (draw === null) return null;
	const found = stagedFindingOf(draw, staged);
	if (found === null) {
		return (
			<EmptyState icon="list" verb={<Press kind="quiet" size="sm" icon="x" onClick={() => stage.close()}>Back to the board</Press>}>
				Finding {staged} is not on the board
			</EmptyState>
		);
	}
	const { run, finding } = found;
	const menuItems: MenuItem[] = [{ label: "Close", onSelect: () => stage.close() }];
	return (
		<div data-desk={finding.id} data-severity={finding.severity} className="flex min-h-0 flex-1 flex-col">
			<div ref={menuRoot} className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3">
				<span className="flex items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Retrospective</span>
					<span className="text-faint">›</span>
					<span className="font-mono">Q{finding.question}</span>
				</span>
				<span className="flex-1" />
				<DiscussionWord discussion={finding.discussion} />
				<IconButton name="dots" label="More" size={16} active={menu} onClick={() => setMenu((held) => !held)} />
				{menu ? (
					<div className="absolute right-2 top-11 z-[3]" onClick={() => setMenu(false)}>
						<Menu items={menuItems} />
					</div>
				) : null}
			</div>
			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
				<FindingHead finding={finding} run={run} />
				<FirstWords finding={finding} controls={controls} />
			</div>
		</div>
	);
}
