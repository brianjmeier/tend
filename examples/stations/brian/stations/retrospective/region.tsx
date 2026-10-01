import { useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Banner, Chip, controlKey, type Controls, cx, EmptyState, Icon, Plate, Press, RegionActions, type RegionProps, StateWord, Tip, useControls } from "tend/kit";

import { countWord } from "./lib/text";
import { DiscussionWord, EYEBROW, SeverityChip } from "./marks";
import type { Improvement } from "./memory";
import { dateWordOf, proposalMarkdown, QUESTION_WORD, RUN_DETAIL, RUN_DOT, runWordOf } from "./presentation";
import { findingOrder, latestRun, type DrawnEdit, type DrawnFinding, type DrawnFriction, type DrawnRun, type RetrospectiveDraw } from "./view";

/* The PAGE: Run in the title's actions — one press spawns one worker, no
   clock. Then the Runs plate, one line per run (`date · dot · word`), the
   newest open, the press opening the run's worker beside; under it the
   run's word with a door to its worker, and for a reported run its
   Findings plate — one line per finding, `severity · Q<n> · subject · what
   · since · discussion`, the row opening the finding's DESK — one card per
   proposed edit with Copy and Discard, and the Kept card listing the facts
   the worker wrote to shared memory. The finding's desk is desk.tsx. The
   view decides; this file is kit pieces over it. */

type Stage = RegionProps["stage"];

const CARD = "mt-4 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3";
/** The chip tracks are fixed — the severity's to `Medium`, the question's to `Q7` — so every row's subject, what and since start on the same line whatever chip the row wears. */
const FINDING_ROW = "grid h-[40px] cursor-pointer items-center gap-x-[10px] border-b border-line px-3 [grid-template-columns:56px_30px_96px_minmax(0,2fr)_minmax(0,1fr)_auto] hover:bg-hover";

function RunPress({ controls, kind = "quiet" }: { readonly controls: Controls; readonly kind?: "quiet" | "primary" }) {
	const state = controls.state("run");
	return (
		<Press kind={kind} size="sm" icon="play" busy={state.busy === true} {...(state.failure === undefined ? {} : { title: state.failure })} onClick={() => controls.run("run", "run", {})}>
			Run
		</Press>
	);
}

/** The press that opens the run's worker beside — none when its session is gone or the stage has no door to sessions. */
const doorTo = (run: DrawnRun, stage: Stage): (() => void) | null => {
	const openSession = stage.openSession;
	if (run.state === "gone" || openSession === undefined) return null;
	return () => openSession(run.session, "beside");
};

/** One line per run: the day, then the state's dot and word — the open one accented. The press selects the run and opens its worker beside; a run whose session is gone only selects. */
function RunLine({ run, selected, onSelect, stage }: { readonly run: DrawnRun; readonly selected: boolean; readonly onSelect: () => void; readonly stage: Stage }) {
	const door = doorTo(run, stage);
	const press = () => {
		onSelect();
		if (door !== null) door();
	};
	return (
		<button
			type="button"
			data-run={run.id}
			data-state={run.state}
			aria-pressed={selected}
			className={cx("flex h-[36px] w-full cursor-pointer appearance-none items-center gap-3 border-0 border-b border-solid border-line bg-transparent px-3 text-left hover:bg-hover focus-visible:outline-accent", selected && "bg-hover")}
			onClick={press}
		>
			<span className="font-mono text-fact text-ink">{dateWordOf(run.at)}</span>
			{run.friction === undefined ? null : <Chip mono={false}>Friction · {run.friction.title}</Chip>}
			<span data-findings="" className="min-w-0 truncate">
				<StateWord state={RUN_DOT[run.state]}>{runWordOf(run)}</StateWord>
			</span>
		</button>
	);
}

/** ⌘-click on a row opens it as a tab, unless the press was on a control of its own. */
const isTabPress = (event: ReactMouseEvent<HTMLElement>): boolean =>
	event.metaKey && !(event.target instanceof Element && event.target.closest("a, button, input, textarea, select, label") !== null);

/** One line per finding: the severity's chip, the question, the subject, what went wrong, what happened since, the discussion's word. The whole row is the press to the finding's desk. */
function FindingLine({ finding, stage }: { readonly finding: DrawnFinding; readonly stage: Stage }) {
	return (
		<div
			data-finding={finding.id}
			data-severity={finding.severity}
			{...(finding.discussion === null ? {} : { "data-discussion": finding.discussion.id })}
			className={FINDING_ROW}
			onClick={() => stage.open(finding.id)}
			onClickCapture={(event) => {
				if (!isTabPress(event)) return;
				event.stopPropagation();
				event.preventDefault();
				stage.open(finding.id, "tab");
			}}
		>
			<SeverityChip severity={finding.severity} />
			<Tip text={QUESTION_WORD[finding.question]}><Chip>Q{finding.question}</Chip></Tip>
			<Tip text={finding.subject}><span data-subject="" className="min-w-0 truncate font-mono text-fact text-ink">{finding.subject}</span></Tip>
			<Tip text={finding.what}><span data-what="" className="min-w-0 truncate text-row-title text-ink">{finding.what}</span></Tip>
			<Tip text={finding.since}><span data-since="" className="min-w-0 truncate text-meta text-muted">{finding.since}</span></Tip>
			<span className="min-w-0"><DiscussionWord discussion={finding.discussion} /></span>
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
			<p data-current="" className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-muted line-through decoration-faint">{edit.current}</p>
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

/** The run's word: its state beside the dot, what that means, and the door to its worker — none when the session is gone. */
function RunWord({ run, stage }: { readonly run: DrawnRun; readonly stage: Stage }) {
	const door = doorTo(run, stage);
	return (
		<div data-run-word="" data-state={run.state} className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="flex min-w-0 flex-col gap-1">
				<StateWord state={RUN_DOT[run.state]}>{runWordOf(run)}</StateWord>
				<span className="text-pane-title font-medium text-ink">{RUN_DETAIL[run.state]}</span>
			</span>
			{door === null ? null : <Press kind="quiet" size="comfortable" icon="terminal" onClick={door}>Open</Press>}
		</div>
	);
}

/** DAY-06: what the station asked this run on — why, and how many friction records. */
function FrictionCard({ friction }: { readonly friction: DrawnFriction }) {
	return (
		<section data-friction={friction.station} aria-label={`Friction asked by ${friction.title}`} className={CARD}>
			<span className={EYEBROW}>Friction · {friction.title} · {countWord(friction.records, "record")}</span>
			<p className="m-0 text-prose leading-[1.45] text-ink">{friction.why}</p>
		</section>
	);
}

/** The station a change is to, by the title the run was asked with when it is the run's own station. */
const changedStationOf = (friction: DrawnFriction, improvement: Improvement): string => (improvement.contextId === friction.station ? friction.title : improvement.contextId);

/** One change the run's worker staged to a station's code: its subject, why, and where the person allows it. Nothing lands from here. */
function ImprovementCard({ improvement, station }: { readonly improvement: Improvement; readonly station: string }) {
	return (
		<section data-improvement={improvement.askId} aria-label={`Proposed improvement to ${station}`} className={CARD}>
			<span className={EYEBROW}>Proposed improvement · {station}</span>
			<span className="text-row-title font-semibold text-ink">{improvement.subject}</span>
			<p className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-muted">{improvement.why}</p>
			<span className="flex items-center gap-2 border-t border-line pt-3 text-meta text-muted">
				<Icon name="check" size={13} />
				Lands only on your Allow, in Day's Needs you under {station}.
			</span>
		</section>
	);
}

/** What stands where the edit cards would: no edit was proposed, or every one was discarded. */
const editsWordOf = (proposed: number, discarded: number): string => (proposed === 0 ? "No edit proposed: the criteria held." : `${discarded} discarded.`);

function FrictionDetail({ run, friction, stage }: { readonly run: DrawnRun; readonly friction: DrawnFriction; readonly stage: Stage }) {
	const findings = [...run.findings].sort(findingOrder);
	const isReported = run.state === "reported";
	return (
		<div data-run-detail={run.id}>
			<RunWord run={run} stage={stage} />
			<FrictionCard friction={friction} />
			{isReported ? (
				<>
					<div className="sticky top-0 z-[1] mt-4 bg-surface">
						<Plate label="Findings" count={findings.length} />
					</div>
					{findings.length === 0 ? <p className="m-0 px-3 py-2 text-meta text-muted">None: the records show nothing worth changing.</p> : findings.map((finding) => <FindingLine key={finding.id} finding={finding} stage={stage} />)}
					{friction.improvements.map((improvement) => <ImprovementCard key={improvement.askId} improvement={improvement} station={changedStationOf(friction, improvement)} />)}
					<KeptCard run={run} />
				</>
			) : null}
		</div>
	);
}

function RunDetail({ run, controls, stage }: { readonly run: DrawnRun; readonly controls: Controls; readonly stage: Stage }) {
	if (run.friction !== undefined) return <FrictionDetail run={run} friction={run.friction} stage={stage} />;
	if (run.state !== "reported") return <RunWord run={run} stage={stage} />;
	const findings = [...run.findings].sort(findingOrder);
	const standing = run.edits.filter((edit) => !edit.isDiscarded);
	const discarded = run.edits.length - standing.length;
	return (
		<div data-run-detail={run.id}>
			<RunWord run={run} stage={stage} />
			<div className="sticky top-0 z-[1] mt-4 bg-surface">
				<Plate label="Findings" count={findings.length} />
			</div>
			{findings.length === 0 ? <p className="m-0 px-3 py-2 text-meta text-muted">None: nothing in the window went wrong.</p> : findings.map((finding) => <FindingLine key={finding.id} finding={finding} stage={stage} />)}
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
					{runs.map((candidate) => <RunLine key={candidate.id} run={candidate} selected={candidate.id === open?.id} onSelect={() => setChosen(candidate.id)} stage={stage} />)}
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

export { Desk, FindingHead } from "./desk";
export { presentRetrospective as present } from "./presentation";
