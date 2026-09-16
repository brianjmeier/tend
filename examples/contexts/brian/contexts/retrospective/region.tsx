import { useState, type ReactNode } from "react";
import {
	Banner,
	Chip,
	controlKey,
	type Controls,
	cx,
	EmptyState,
	Plate,
	Press,
	RegionActions,
	type RegionProps,
	StateDot,
	useControls,
} from "tend/kit";

import { dateWordOf, findingsWordOf, proposalMarkdown, QUESTION_WORD, RUN_DOT, RUN_WORD, SEVERITY_DOT } from "./presentation";
import { findingOrder, latestRun, type DrawnEdit, type DrawnFinding, type DrawnRun, type RetrospectiveDraw } from "./view";

/* The PAGE: Run in the title's actions — one press spawns one worker, no
   clock. Then the Runs plate, one line per run (`dot · date · findings`),
   the newest open; under it the run's Findings plate — one line per finding,
   `dot · Q<n> · subject · what · since`, the severity as the dot — one card
   per proposed edit with Copy and Discard, and the Kept card listing the
   facts the worker wrote to shared memory. The view decides; this file is
   kit pieces over it. */

type Stage = RegionProps["stage"];

/* The amber and red dots on a finding carry a halo, so the worst is found down a long plate. */
const HALO: Readonly<Partial<Record<DrawnFinding["severity"], string>>> = {
	medium: "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]",
	high: "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-red)_22%,transparent)]",
};

const EYEBROW = "inline-flex items-center gap-[6px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint";
const CARD = "mt-4 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3";

function RunPress({ controls, kind = "quiet" }: { readonly controls: Controls; readonly kind?: "quiet" | "primary" }) {
	const state = controls.state("run");
	return (
		<Press kind={kind} size="sm" icon="play" busy={state.busy === true} {...(state.failure === undefined ? {} : { title: state.failure })} onClick={() => controls.run("run", "run", {})}>
			Run
		</Press>
	);
}

/** One line per run: the state's dot, the day, what it found — the open one accented. */
function RunLine({ run, selected, onSelect }: { readonly run: DrawnRun; readonly selected: boolean; readonly onSelect: () => void }) {
	return (
		<button
			type="button"
			data-run={run.id}
			data-state={run.state}
			aria-pressed={selected}
			className={cx("flex h-[36px] w-full cursor-pointer appearance-none items-center gap-3 border-0 border-b border-solid border-line bg-transparent px-3 text-left hover:bg-hover focus-visible:outline-accent", selected && "bg-hover")}
			onClick={onSelect}
		>
			<StateDot state={RUN_DOT[run.state]} />
			<span className="font-mono text-fact text-ink">{dateWordOf(run.at)}</span>
			<span data-findings="" className="text-meta text-muted">{findingsWordOf(run)}</span>
		</button>
	);
}

/** One line per finding: the severity's dot, the question, the subject, what went wrong, what happened since. */
function FindingLine({ finding }: { readonly finding: DrawnFinding }) {
	return (
		<div data-finding={finding.id} data-severity={finding.severity} className="flex h-[40px] items-center gap-3 border-b border-line px-3">
			<StateDot state={SEVERITY_DOT[finding.severity]} className={HALO[finding.severity]} />
			<Chip title={QUESTION_WORD[finding.question]}>Q{finding.question}</Chip>
			<span data-subject="" className="flex-none font-mono text-fact text-ink">{finding.subject}</span>
			<span data-what="" className="min-w-0 flex-1 truncate text-row-title text-ink" title={finding.what}>{finding.what}</span>
			<span data-since="" className="min-w-0 max-w-[360px] truncate text-meta text-muted" title={finding.since}>{finding.since}</span>
		</div>
	);
}

/** One proposed edit: the criterion, the line as it stands and the new one, the cases — Copy takes the proposal as the file a person posts, Discard drops it. */
function EditCard({ edit, run, controls }: { readonly edit: DrawnEdit; readonly run: DrawnRun; readonly controls: Controls }) {
	const [copied, setCopied] = useState(false);
	const key = controlKey("discard", edit.id);
	const discard = controls.state(key);
	const copy = () => {
		void navigator.clipboard?.writeText(proposalMarkdown(edit, run));
		setCopied(true);
	};
	return (
		<section data-edit={edit.id} aria-label={`Proposed edit to ${edit.criterion}`} className={CARD}>
			<span className={EYEBROW}>Proposed edit</span>
			<span className="text-row-title font-semibold text-ink">{edit.criterion}</span>
			<p data-current="" className="m-0 whitespace-pre-wrap border-l-0 text-prose leading-[1.45] text-muted line-through decoration-faint">{edit.current}</p>
			<p data-proposed="" className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-ink">{edit.proposed}</p>
			<span data-cases="" className="flex flex-wrap items-center gap-1">
				{edit.cases.map((one) => <Chip key={one}>{one}</Chip>)}
			</span>
			<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				<Press kind="primary" size="comfortable" icon="file" onClick={copy}>{copied ? "Copied" : "Copy"}</Press>
				<Press kind="danger" size="comfortable" icon="x" busy={discard.busy === true} {...(discard.failure === undefined ? {} : { title: discard.failure })} onClick={() => controls.run(key, "discard", { run: run.id, edit: edit.index })}>
					Discard
				</Press>
			</div>
		</section>
	);
}

/** The facts the worker wrote to shared memory, each with its tags. */
function KeptCard({ run }: { readonly run: DrawnRun }) {
	return (
		<section data-kept="" aria-label="Kept in shared memory" className={CARD}>
			<span className={EYEBROW}>Kept · {run.facts.length}</span>
			{run.facts.length === 0 ? (
				<span className="text-meta text-muted">Nothing was missing.</span>
			) : (
				run.facts.map((fact) => (
					<span key={fact.sentence} data-fact="" className="flex min-w-0 flex-col gap-1">
						<span className="text-prose leading-[1.45] text-ink">{fact.sentence}</span>
						<span className="flex flex-wrap items-center gap-1">{fact.tags.map((tag) => <Chip key={tag} mono={false}>{tag}</Chip>)}</span>
					</span>
				))
			)}
		</section>
	);
}

/** What a run without a report says: the worker is on it, or it left without a word. */
function RunWord({ run, stage }: { readonly run: DrawnRun; readonly stage: Stage }) {
	const word = run.state === "working" ? "The worker is reading the ledger and what happened since." : "The worker left without filing a report.";
	return (
		<div data-run-word="" data-state={run.state} className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="flex min-w-0 flex-col gap-1">
				<span className="inline-flex items-center gap-[6px] text-pane-title font-medium text-ink"><StateDot state={RUN_DOT[run.state]} />{RUN_WORD[run.state]}</span>
				<span className="text-meta text-muted">{word}</span>
			</span>
			{stage.openSession === undefined ? null : (
				<Press kind="quiet" size="comfortable" icon="terminal" onClick={() => stage.openSession?.(run.session, "beside")}>Open</Press>
			)}
		</div>
	);
}

/** What stands where the edit cards would: no edit was proposed, or every one was discarded. */
const editsWordOf = (proposed: number, discarded: number): string => (proposed === 0 ? "No edit proposed: the criteria held." : `${discarded} discarded.`);

function RunDetail({ run, controls, stage }: { readonly run: DrawnRun; readonly controls: Controls; readonly stage: Stage }) {
	if (run.state !== "reported") return <RunWord run={run} stage={stage} />;
	const findings = [...run.findings].sort(findingOrder);
	const standing = run.edits.filter((edit) => !edit.isDiscarded);
	const discarded = run.edits.length - standing.length;
	return (
		<div data-run-detail={run.id}>
			<div className="sticky top-0 z-[1] mt-4 bg-surface">
				<Plate label="Findings" count={findings.length} />
			</div>
			{findings.length === 0 ? <p className="m-0 px-3 py-2 text-meta text-muted">None: nothing in the window went wrong.</p> : findings.map((finding) => <FindingLine key={finding.id} finding={finding} />)}
			{standing.map((edit) => <EditCard key={edit.id} edit={edit} run={run} controls={controls} />)}
			{standing.length === 0 ? <p data-no-edits="" className="m-0 mt-4 px-3 text-meta text-muted">{editsWordOf(run.edits.length, discarded)}</p> : null}
			{standing.length > 0 && discarded > 0 ? <p className="m-0 mt-2 px-3 text-fact text-faint">{discarded} discarded</p> : null}
			<KeptCard run={run} />
		</div>
	);
}

export default function RetrospectiveView({ draw, dispatch, stage }: RegionProps<RetrospectiveDraw>) {
	const controls = useControls(dispatch);
	const [chosen, setChosen] = useState<string | null>(null);
	const run = controls.state("run");
	const runs = draw?.runs ?? [];
	const open = runs.find((candidate) => candidate.id === chosen) ?? (draw === null ? null : latestRun(draw));
	const body = (): ReactNode => {
		if (draw === null) return null;
		if (runs.length === 0) return <EmptyState icon="clock" verb={<RunPress controls={controls} kind="primary" />}>No retrospective yet</EmptyState>;
		return (
			<>
				<div data-plate="runs">
					<div className="sticky top-0 z-[1] bg-surface"><Plate label="Runs" count={runs.length} /></div>
					{runs.map((candidate) => <RunLine key={candidate.id} run={candidate} selected={candidate.id === open?.id} onSelect={() => setChosen(candidate.id)} />)}
				</div>
				{open === null ? null : <RunDetail run={open} controls={controls} stage={stage} />}
			</>
		);
	};
	return (
		<>
			{draw === null ? null : (
				<RegionActions>
					<RunPress controls={controls} />
				</RegionActions>
			)}
			<div data-retrospective-page="" className="px-2 pb-2 pt-[2px] phone:px-0 phone:pt-0">
				{run.failure === undefined ? null : <Banner tone="lost" onRetry={() => controls.run("run", "run", {})}>{run.failure}</Banner>}
				{body()}
			</div>
		</>
	);
}

export { presentRetrospective as present } from "./presentation";
