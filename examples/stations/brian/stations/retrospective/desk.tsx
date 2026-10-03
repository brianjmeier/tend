import { useState } from "react";
import { Composer, controlKey, type Controls, type DeskProps, EmptyState, Link, MenuButton, type MenuItem, Press, Refusal, useControls } from "tend/kit";

import type { WorkerCard } from "./lib/worker-delegation";
import { DiscussionWord, EYEBROW, SeverityChip } from "./marks";
import { dateWordOf, QUESTION_WORD } from "./presentation";
import { stagedFindingOf, type DrawnFinding, type DrawnRun, type RetrospectiveDraw } from "./view";


function Subject({ finding }: { readonly finding: DrawnFinding }) {
	if (finding.url === undefined) return <span data-subject="" className="font-mono text-fact text-ink">{finding.subject}</span>;
	return <Link href={finding.url} label={`${finding.subject} on its source`} className="font-mono text-fact"><span data-subject="">{finding.subject}</span></Link>;
}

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
			<div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3">
				<span className="flex items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Retrospective</span>
					<span className="text-faint">›</span>
					<span className="font-mono">Q{finding.question}</span>
				</span>
				<span className="flex-1" />
				<DiscussionWord discussion={finding.discussion} />
				<MenuButton items={menuItems} label="More" size={16} />
			</div>
			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
				<FindingHead finding={finding} run={run} />
				<FirstWords finding={finding} controls={controls} />
			</div>
		</div>
	);
}
