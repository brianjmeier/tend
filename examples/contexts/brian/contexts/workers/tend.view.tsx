import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
	Banner,
	Confirm,
	EmptyState,
	IntakeChoice,
	IntakeField,
	IntakeGrid,
	type IntakePrefill,
	IntakeText,
	Loader,
	Menu,
	Plate,
	Press,
	RegionActions,
	RegionIntake,
	type RegionProps,
	Row,
	type RowProps,
	sessionKey,
	type SessionOpening,
	StateDot,
	type DeskProps,
	useContextView,
	useSessionAffordances,
} from "tend/kit";

import selection from "./profile/selection.json";
import { profileConfigurationKey, profileSelectionOf } from "./lib/profile-display";
import { monitorChip } from "./lib/monitor-facts";
import { WorkerDesk, type DeskSession } from "./lib/worker-desk";
import { workerIntakeProfile } from "./intake-profile";
import { presentProfileWorkers, scopeProfileWorkers } from "./profile-visibility";

import type { WorkerCard, WorkerSummary } from "./controller";
import type { WorkerRegion } from "./context";
import { workersScreen } from "./view-model";
import {
	ageOf,
	branchChip,
	GROUP_LABEL,
	platesOf,
	topRowsOf,
	type GroupBy,
	type WorkerRow,
} from "./view-model-rows";

/**
 * The Workers page on the Stage 2 kit (h5, page 1 Contexts): 'By state ▾'
 * in the header, plates Needs you / Working / Done / Idle (WK-01), one row
 * grammar — dot · name · state word · hand line · repo · branch chips · age
 * · hover verbs (rename · open beside · ⋯; Archive on a Done or Idle row).
 * A parent folds its background Workers as indented child rows ('N inside').
 * 'New worker' opens the intake (page 1 NewWorker) and nothing spawns before
 * it is sent. Everything decided lives in `view-model-rows.ts`; this file is
 * kit pieces over it.
 */

/** The repositories the delegate action accepts (its schema's enum; the
 *  list itself lives in a file the view bundle may not reach — ledger). */
const intakeProfile = workerIntakeProfile(profileSelectionOf(selection));
const REPOSITORIES = intakeProfile.repositories;
const defaultRepository = intakeProfile.repository;

const GROUPINGS: readonly GroupBy[] = ["state", "branch", "machine", "none"];

/** Three pulsing rows while the roster is being read (h8 — no SkeletonRow
 *  in the kit yet, ledger). */
function SkeletonRows() {
	return (
		<div aria-busy="true" className="flex flex-col gap-1 px-2 pt-3">
			{[220, 360, 300].map((width) => (
				<div key={width} className="flex h-[38px] items-center border-b border-line pl-3">
					<span className="h-3 animate-pulse rounded-chip bg-hover" style={{ width }} />
				</div>
			))}
		</div>
	);
}

/** The row the sent goal keeps while its spawn is in flight (h8): pulsing
 *  dot · the goal · 'starting', until a row with that goal arrives or the
 *  action refuses (ledger 138 a). */
function StartingRow({ goal }: { readonly goal: string }) {
	return (
		<div
			aria-busy="true"
			data-starting={goal}
			className="grid h-[38px] grid-cols-[14px_minmax(160px,1fr)_110px] items-center gap-3 border-b border-line pl-3 pr-2"
		>
			<StateDot state="working" />
			<span className="truncate text-row-title font-medium text-ink">{goal}</span>
			{/* The spawn in flight wears the leaf beside its word (kit Loader). */}
			<span className="flex items-center gap-2 text-note text-muted">
				<Loader size="sm" label="starting" />
				starting
			</span>
		</div>
	);
}

function NewWorker({
	dispatch,
	machine,
	onSent,
	openRequest,
}: {
	readonly dispatch: RegionProps["dispatch"];
	readonly machine: string | null;
	/** The goal just sent — the page keeps it as a starting row. */
	readonly onSent: (goal: string) => void;
	/** The empty state's + press bumps it (ledger 140). */
	readonly openRequest: number;
}) {
	const context = useContextView();
	const modelLabel = context.defaults?.model?.modelId ?? "default";
	const where = machine ?? "the context's machine";
	const [goal, setGoal] = useState("");
	const [repository, setRepository] = useState<string>(defaultRepository);
	const [mode, setMode] = useState<"isolated" | "shared">("isolated");
	/* Delegate… from a shape (h4): the goal is the box's text and the shape
	   links at spawn — the daemon's SpawnLink rides the action's input. */
	const [link, setLink] = useState<IntakePrefill["link"]>();
	const onRequest = (prefill: IntakePrefill | undefined) => {
		if (prefill?.goal !== undefined) setGoal(prefill.goal);
		setLink(prefill?.link);
	};
	return (
		<RegionIntake
			label="New worker"
			submitLabel="Start worker"
			submitIcon="bolt"
			canSubmit={goal.trim().length > 0}
			openRequest={openRequest}
			onRequest={onRequest}
			onSubmit={() => {
				const sent = goal.trim();
				return dispatch("delegate", {
					role: "frontline",
					goal: sent,
					workspace: { mode, repository, branch: "main" },
					...(link === undefined ? {} : { link }),
				}).then(() => {
					setGoal("");
					setLink(undefined);
					onSent(sent);
				});
			}}
		>
			<IntakeField label="Goal">
				<IntakeText value={goal} autoFocus onInput={setGoal} />
			</IntakeField>
			<IntakeGrid>
				<IntakeField label="Repository">
					<IntakeChoice
						value={repository}
						icon="git"
						options={REPOSITORIES.map((name) => ({ label: name, value: name }))}
						onChoose={setRepository}
					/>
				</IntakeField>
				<IntakeField label="Branch">
					<IntakeChoice
						value={mode === "isolated" ? "main · fresh clone" : "main · shared checkout"}
						options={[
							{ label: "main · fresh clone", value: "isolated" },
							{ label: "main · shared checkout", value: "shared" },
						]}
						onChoose={(value) => setMode(value === "shared" ? "shared" : "isolated")}
					/>
				</IntakeField>
				<IntakeField label="Model">
					<IntakeChoice value={modelLabel} options={[{ label: modelLabel, value: modelLabel }]} onChoose={() => {}} />
				</IntakeField>
				<IntakeField label="Where">
					<IntakeChoice value={where} options={[{ label: where, value: where }]} onChoose={() => {}} />
				</IntakeField>
			</IntakeGrid>
		</RegionIntake>
	);
}

const toggled = (set: ReadonlySet<string>, key: string): ReadonlySet<string> => {
	const next = new Set(set);
	if (next.has(key)) next.delete(key);
	else next.add(key);
	return next;
};

export default function WorkersView({
	draw: allDraw,
	sessions: allSessions,
	dispatch,
	stage,
}: RegionProps<WorkerRegion, WorkerCard>) {
	const { draw, sessions } = useMemo(() => scopeProfileWorkers(allDraw, allSessions, profileSelectionOf(selection)), [allDraw, allSessions]);
	const affordances = useSessionAffordances();
	const [retainedOpen, setRetainedOpen] = useState(false);
	const [deleteSelection, setDeleteSelection] = useState<{ workers: readonly WorkerSummary[]; bulk: boolean } | null>(null);
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const deleteBusy = useRef(false);
	const [deleting, setDeleting] = useState(false);
	const [clearError, setClearError] = useState<string | null>(null);
	const [clearing, setClearing] = useState(false);
	const clearSlots = async (slots: readonly string[]) => {
		setClearing(true);
		setClearError(null);
		const errors: string[] = [];
		for (const slot of slots) {
			try { await dispatch("dismiss", { slot }); }
			catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
		}
		setClearError(errors.length ? errors.join("; ") : null);
		setClearing(false);
	};
	const retainedClones = (draw?.workers ?? []).filter(worker => worker.state === "archived" && worker.cloneRetention !== undefined);
	const askDelete = (workers: readonly WorkerSummary[], bulk: boolean) => {
		setDeleteError(null);
		setDeleteSelection({ workers: [...workers].sort((a, b) => Date.parse(b.cloneRetention!.at) - Date.parse(a.cloneRetention!.at)), bulk });
	};
	const deleteSelected = async () => {
		if (deleteBusy.current || deleteSelection === null) return;
		deleteBusy.current = true;
		setDeleting(true);
		setDeleteError(null);
		const failed: WorkerSummary[] = [];
		const errors: string[] = [];
		for (const worker of deleteSelection.workers) {
			try { await dispatch("deleteClone", { workerId: worker.slot, confirmDelete: true }); }
			catch (error) {
				failed.push(worker);
				errors.push(`${worker.goal}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		setDeleteSelection(failed.length ? { ...deleteSelection, workers: failed } : null);
		setDeleteError(errors.length ? errors.join("; ") : null);
		deleteBusy.current = false;
		setDeleting(false);
	};
	const failedSlots = (draw?.workers ?? []).filter(worker => worker.state === "failed" && worker.sessionId === null).map(worker => worker.slot);
	const [groupBy, setGroupBy] = useState<GroupBy>("state");
	const [groupMenu, setGroupMenu] = useState(false);
	const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const [renaming, setRenaming] = useState<{ readonly id: string; readonly value: string } | null>(null);
	const screen = useMemo(() => workersScreen(draw, sessions), [draw, sessions]);
	/* The page's clock, to the minute: the ages print minutes at finest and
	   the idle rule reads days, so a render inside the same minute keeps the
	   rows and plates it had (the memos below key on it). */
	const now = Math.floor(Date.now() / 60_000) * 60_000;
	const rows = useMemo(() => topRowsOf(screen, draw?.workers ?? [], sessions, draw?.reveal ?? {}, draw?.monitors ?? {}, now), [screen, draw, sessions, now]);
	const plates = useMemo(() => platesOf(rows, groupBy), [rows, groupBy]);
	const byId = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions]);
	/* Archive a row (WK-01): a rostered Worker through its slot — the
	   context's dismiss, which archives the session and reclaims the clone —
	   and a loose session, which the roster cannot name, through the shell's
	   own Archive. The Idle plate's Archive all is the same over its rows. */
	const isLoose = (row: WorkerRow): boolean => row.slot.startsWith("session:");
	const archiveRows = async (which: readonly WorkerRow[]) => {
		for (const row of which.filter(isLoose)) {
			const session = row.sessionId === null ? undefined : byId.get(row.sessionId);
			if (session !== undefined) affordances?.archive(session);
		}
		const slots = which.filter((row) => !isLoose(row)).map((row) => row.slot);
		if (slots.length > 0) await clearSlots(slots);
	};
	const machine = intakeProfile.machine;
	/* Goals sent and not yet standing as rows (h8, ledger 138). */
	const [starting, setStarting] = useState<readonly string[]>([]);
	/* The empty state's + opens the same intake (h8, ledger 140). */
	const [openRequest, setOpenRequest] = useState(0);
	const goals = useMemo(() => new Set(rows.flatMap((row) => [row.name, ...row.children.map((child) => child.name)])), [rows]);
	useEffect(() => {
		setStarting((held) => (held.some((goal) => goals.has(goal)) ? held.filter((goal) => !goals.has(goal)) : held));
	}, [goals]);

	const commitRename = () => {
		if (renaming === null) return;
		const session = byId.get(renaming.id);
		const name = renaming.value.trim();
		setRenaming(null);
		if (session === undefined || affordances === undefined || name.length === 0) return;
		void affordances.rename(session, name).catch(() => {});
	};
	/* The row grammar, recursively: a child row is the same row, indented. */
	const rowProps = (row: WorkerRow, child: boolean): RowProps => {
		const id = row.sessionId;
		/* The Worker's one destination, in whichever placement is asked for.
		   The key is the session, spelled the way every entry point spells it
		   (DK-09), so ⌘K and the sidebar land on this very tab. */
		const openDesk = id === null ? undefined : (how: SessionOpening) => stage.open(sessionKey(id), how);
		return {
			name: row.name,
			state: row.life,
			word: row.word,
			age: ageOf(row.at, now),
			/* The agent's cue is a chip after repo · branch — a background
			   Worker's cue, never a jump (docs/pairing-on-workers.md) — and
			   its monitors one chip each after that (docs/worker-monitors.md). */
			chips: [...row.chips, ...(row.cue === null ? [] : [row.cue]), ...row.monitors.map(monitorChip)],
			/* The row keeps its hover state while its ⋯ menu stands (h5). */
			...(id !== null && stage.menuFor === id ? { menuOpen: true } : {}),
			...(row.hand === null ? {} : { hand: row.hand }),
			...(child ? { child: true } : {}),
			...(row.children.length === 0
				? {}
				: {
						inside: row.children.map((inner) => rowProps(inner, true)),
						open: !closed.has(row.slot),
						onToggle: () => setClosed((held) => toggled(held, row.slot)),
					}),
			...(renaming !== null && renaming.id === id
				? {
						editing: {
							value: renaming.value,
							onInput: (value: string) => setRenaming({ id: renaming.id, value }),
							onCommit: commitRename,
							onCancel: () => setRenaming(null),
						},
					}
				: {}),
			/* One destination, three placements (DK-05): `openDesk` above is
			   the whole of it — the row here, ▣ beside, ⌘-click as a tab, and
			   the ⋯ menu's own splits, which land on the same desk (DK-09). */
			...(openDesk === undefined ? {} : { onOpen: () => openDesk("replace") }),
			/* Clear: a delegation whose spawn was lost has no session to open,
			   so its row says what it can do instead. Archive: a Done or Idle
			   row's verb stands in the hover slot, not only under ⋯ (WK-01). */
			...(id === null
				? { hovered: true, verbs: <Press kind="ghost" size="sm" disabled={clearing} onClick={() => void clearSlots([row.slot])}>Clear</Press> }
				: row.work === "done" || row.work === "idle"
					? { verbs: <Press kind="ghost" size="sm" icon="archive" disabled={clearing} onClick={() => void archiveRows([row])}>Archive</Press> }
					: {}),
			onRename: id === null ? undefined : () => setRenaming({ id, value: row.name }),
			onOpenBeside: openDesk === undefined ? undefined : () => openDesk("beside"),
			onMore: id === null ? undefined : (event: MouseEvent<HTMLButtonElement>) => {
				stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY });
			},
			/* The shell knows which row the keyboard is on (WK-03): ⌘E / ⌫
			   archive it without the hover → ⋯ → Archive tour. */
			...(id === null || stage.focusRow === undefined
				? {}
				: { onFocus: () => stage.focusRow?.(id), onBlur: () => stage.focusRow?.(null) }),
		};
	};
	/* ⌘-click opens the desk as a new tab (h2); the kit row's click carries
	   no event. */
	const withMetaClick = (row: WorkerRow, node: ReactNode): ReactNode => (
		<div
			key={row.slot}
			onClickCapture={(event) => {
				if (!event.metaKey || row.sessionId === null) return;
				event.stopPropagation();
				event.preventDefault();
				stage.open(sessionKey(row.sessionId), "tab");
			}}
		>
			{node}
		</div>
	);

	return (
		<>
			<RegionActions>
				{failedSlots.length > 0 ? <Press kind="ghost" size="sm" disabled={clearing} onClick={() => void clearSlots(failedSlots)}>Clear failed ({failedSlots.length})</Press> : null}
				<span className="relative">
					<Press kind="ghost" size="sm" icon="chevron_d" onClick={() => setGroupMenu((held) => !held)}>
						{GROUP_LABEL[groupBy]}
					</Press>
					{groupMenu ? (
						<span className="absolute right-0 top-7 z-[3]">
							<Menu
								items={GROUPINGS.map((choice) => ({
									label: GROUP_LABEL[choice],
									onSelect: () => {
										setGroupBy(choice);
										setGroupMenu(false);
									},
								}))}
							/>
						</span>
					) : null}
				</span>
			</RegionActions>
			{clearError ? <Banner tone="lost">{clearError}</Banner> : null}
			<NewWorker dispatch={dispatch} machine={machine} openRequest={openRequest} onSent={(goal) => setStarting((held) => [...held, goal])} />
			{/* A cleanup that could not finish: one banner row, Retry = dismiss
			    the slot again (h8; ledger 139 a). */}
			{screen.failures.map((failure) => (
				<Banner key={failure.slot} tone="lost" onRetry={() => void dispatch("dismiss", { slot: failure.slot }).catch(() => {})}>
					{failure.label} · {failure.message}
				</Banner>
			))}

			{screen.loading ? (
				<SkeletonRows />
			) : rows.length === 0 && starting.length === 0 ? (
				<EmptyState
					icon="users"
					verb={
						<Press kind="primary" size="sm" icon="plus" onClick={() => setOpenRequest((held) => held + 1)}>
							New worker
						</Press>
					}
				>
					No workers yet
				</EmptyState>
			) : (
				<div className="px-2 pb-2 pt-1">
					{starting.map((goal) => (
						<StartingRow key={goal} goal={goal} />
					))}
					{plates.map((plate) => {
						const key = plate.label ?? "all";
						const open = !folded.has(key);
						return (
							<div key={key}>
								{plate.label === null ? null : (
									/* The Idle plate's header carries Archive all (WK-01): a
									   week-old lane nobody spoke to is not lost, but it need
									   not stand among the live. */
									<div className="sticky top-0 z-[1] flex items-center gap-2 bg-surface">
										<Plate
											label={plate.label}
											count={plate.rows.length}
											open={open}
											onToggle={() => setFolded((held) => toggled(held, key))}
											className="min-w-0 flex-1"
										/>
										{plate.work === "idle" ? (
											<Press kind="ghost" size="sm" icon="archive" disabled={clearing} onClick={() => void archiveRows(plate.rows)}>Archive all</Press>
										) : null}
									</div>
								)}
								{open ? plate.rows.map((row) => withMetaClick(row, <Row {...rowProps(row, false)} />)) : null}
							</div>
						);
					})}
				</div>
			)}
			{retainedClones.length > 0 ? (
				<div className="px-2 pb-2">
					<div className="flex items-center gap-2">
						<Plate label="Retained clones" count={retainedClones.length} open={retainedOpen} onToggle={() => setRetainedOpen(open => !open)} className="min-w-0 flex-1" />
						<Press kind="ghost" size="sm" disabled={deleting} onClick={() => askDelete(retainedClones, true)}>Delete all clones</Press>
					</div>
					{retainedOpen ? retainedClones.map(worker => (
						<div key={worker.slot} className="[&_.font-hand]:font-sans [&_.text-hand]:text-meta [&>div]:grid-cols-[14px_minmax(120px,1fr)_110px_minmax(60px,1fr)_minmax(150px,2fr)_40px_100px] [&_[aria-label=Rename]]:hidden [&_[aria-label='Open_beside']]:hidden [&_[aria-label=More]]:hidden" title={worker.workspace && "cwd" in worker.workspace ? worker.workspace.cwd : worker.goal}>
							<Row name={worker.goal} state="resting" word="clone retained" age={ageOf(worker.cloneRetention!.at, now)}
								hand={worker.cloneRetention!.reason}
								chips={worker.workspace?.mode === "isolated" ? [worker.workspace.repository, branchChip(worker.workspace.branch)] : []}
								hovered
								verbs={<Press kind="ghost" size="sm" disabled={deleting} onClick={() => askDelete([worker], false)}>Delete clone</Press>}
							/>
						</div>
					)) : null}
				</div>
			) : null}
			{deleteSelection !== null ? <Confirm title={deleteSelection.bulk ? "Delete all retained clones?" : "Delete retained clone?"} verb={deleting ? "Deleting…" : deleteSelection.bulk ? "Delete all permanently" : "Delete permanently"} danger
				onCancel={() => { if (!deleteBusy.current) setDeleteSelection(null); }}
				onConfirm={() => void deleteSelected()}>
				<p>This permanently deletes {deleteSelection.bulk ? "the listed clones" : "the clone"}, including local edits and unpushed commits. This cannot be undone.</p>
				{deleteSelection.bulk ? <>
					<p className="mt-2">{deleteSelection.workers.length} retained clones · most recently retained first</p>
					<ul className="mt-2 max-h-[40vh] overflow-y-auto space-y-2" aria-label="Clones to delete">
						{deleteSelection.workers.map(worker => <li key={worker.slot}>
							<div className="break-words font-medium text-ink">{worker.goal}</div>
							<div className="break-all text-meta">{worker.workspace && "cwd" in worker.workspace ? worker.workspace.cwd : worker.slot}</div>
						</li>)}
					</ul>
				</> : null}
				{deleteError ? <div role="alert" className="mt-2"><Banner tone="lost">Deletion could not be confirmed for: {deleteError}. Retry the remaining clones or cancel.</Banner></div> : null}
			</Confirm> : null}

		</>
	);
}

const configurationKey = profileConfigurationKey(profileSelectionOf(selection));

export const present = (props: Parameters<typeof presentProfileWorkers>[0]) => ({
	...presentProfileWorkers(props, profileSelectionOf(selection)),
	configurationKey,
});

/* ————— the desk: one Worker's files, board and chat (docs/pairing-on-workers.md) ————— */

/**
 * The shared pairing desk (`lib/worker-desk.tsx`) over this Worker's own
 * workspace: the draw's `files[sessionId]` is its root — the managed clone
 * or the shared checkout the roster records — and `reveal[sessionId]` its
 * agent's cue. A Worker without a workspace has no Files, and the desk says
 * so. The same profile scope as the page: the other profile's Workers are
 * not on this desk either.
 */
export function Desk(props: DeskProps<WorkerRegion, WorkerCard>) {
	const { draw, sessions } = scopeProfileWorkers(props.draw, props.sessions, profileSelectionOf(selection));
	const files = draw?.files ?? {};
	const crumb = (session: DeskSession): string => {
		const entry = files[session.id];
		return `Worker · ${session.machine}${entry === undefined ? "" : ` · ${entry.label}`}`;
	};
	return <WorkerDesk {...props} draw={draw} sessions={sessions} files={files} reveal={draw?.reveal ?? {}} crumb={crumb} />;
}
