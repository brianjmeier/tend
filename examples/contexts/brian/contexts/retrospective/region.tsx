import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
	Banner,
	Chip,
	Composer,
	controlKey,
	type Controls,
	cx,
	type DeskProps,
	EmptyState,
	ExternalLink,
	IconButton,
	Menu,
	type MenuItem,
	Plate,
	Press,
	Refusal,
	RegionActions,
	type RegionProps,
	StateWord,
	useControls,
	useDismiss,
} from "tend/kit";

import type { WorkerCard } from "./lib/worker-delegation";
import { dateWordOf, DISCUSSION_DOT, DISCUSSION_WORD, proposalMarkdown, QUESTION_WORD, RUN_DETAIL, RUN_DOT, runWordOf, SEVERITY_TONE, SEVERITY_WORD } from "./presentation";
import { findingOrder, latestRun, stagedFindingOf, type DrawnDiscussion, type DrawnEdit, type DrawnFinding, type DrawnRun, type RetrospectiveDraw } from "./view";

/* The PAGE: Run in the title's actions — one press spawns one worker, no
   clock. Then the Runs plate, one line per run (`date · dot · word`), the
   newest open, the press opening the run's worker beside; under it the
   run's word with a door to its worker, and for a reported run its
   Findings plate — one line per finding, `severity · Q<n> · subject · what
   · since · discussion`, the row opening the finding's DESK — one card per
   proposed edit with Copy and Discard, and the Kept card listing the facts
   the worker wrote to shared memory. The desk is the finding's
   conversation: its head (the question, the severity, the subject, what,
   since) over a composer whose first words start the discussion's session;
   once one stands, tend.view.tsx draws that session's conversation under
   the same head. The view decides; this file is kit pieces over it. */

type Stage = RegionProps["stage"];

const EYEBROW = "inline-flex items-center gap-[6px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint";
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

/** One line per run: the day, then the state's dot and word — the open one accented. The press selects the run and opens its worker beside; a run whose session is gone only selects. */
function RunLine({ run, selected, onSelect, stage }: { readonly run: DrawnRun; readonly selected: boolean; readonly onSelect: () => void; readonly stage: Stage }) {
	const openSession = stage.openSession;
	const press = () => {
		onSelect();
		if (run.state !== "gone" && openSession !== undefined) openSession(run.session, "beside");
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
			<span data-findings="" className="min-w-0 truncate">
				<StateWord state={RUN_DOT[run.state]}>{runWordOf(run)}</StateWord>
			</span>
		</button>
	);
}

function SeverityChip({ severity }: { readonly severity: DrawnFinding["severity"] }) {
	return <Chip tone={SEVERITY_TONE[severity]}>{SEVERITY_WORD[severity]}</Chip>;
}

/** The discussion's dot and word, when one stands on the finding. */
function DiscussionWord({ discussion }: { readonly discussion: DrawnDiscussion | null }) {
	if (discussion === null) return null;
	return (
		<StateWord state={DISCUSSION_DOT[discussion.state]} className="min-w-0 truncate">
			{DISCUSSION_WORD[discussion.state]}
		</StateWord>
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
			<Chip title={QUESTION_WORD[finding.question]}>Q{finding.question}</Chip>
			<span data-subject="" className="min-w-0 truncate font-mono text-fact text-ink" title={finding.subject}>{finding.subject}</span>
			<span data-what="" className="min-w-0 truncate text-row-title text-ink" title={finding.what}>{finding.what}</span>
			<span data-since="" className="min-w-0 truncate text-meta text-muted" title={finding.since}>{finding.since}</span>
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
	const openSession = stage.openSession;
	return (
		<div data-run-word="" data-state={run.state} className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="flex min-w-0 flex-col gap-1">
				<StateWord state={RUN_DOT[run.state]}>{runWordOf(run)}</StateWord>
				<span className="text-pane-title font-medium text-ink">{RUN_DETAIL[run.state]}</span>
			</span>
			{run.state !== "gone" && openSession !== undefined ? (
				<Press kind="quiet" size="comfortable" icon="terminal" onClick={() => openSession(run.session, "beside")}>Open</Press>
			) : null}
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

/* ——— the DESK: one finding's conversation ——— */

/** The subject as the desk prints it: a link when the ledger gave the subject a url, mono text otherwise — never a url made up. */
function Subject({ finding }: { readonly finding: DrawnFinding }) {
	if (finding.url === undefined) return <span data-subject="" className="font-mono text-fact text-ink">{finding.subject}</span>;
	return <ExternalLink href={finding.url} label={`${finding.subject} on its source`} className="font-mono text-fact"><span data-subject="">{finding.subject}</span></ExternalLink>;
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

export { presentRetrospective as present } from "./presentation";
