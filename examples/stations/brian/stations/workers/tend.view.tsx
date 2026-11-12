import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import {
	Banner,
	CarryGhost,
	DropLine,
	Grip,
	ContextMenu,
	EmptyState,
	IconButton,
	MenuButton,
	Plate,
	Press,
	RegionActions,
	type RegionProps,
	Row,
	type RowProps,
	sessionKey,
	type SessionOpening,
	StateDot,
	StationSettings,
	useCarry,
	type CarryZone,
	useScreen,
	useSessionAffordances,
	useNow,
	useMintId,
	useRuntime,
	type IntakePrefill,
} from "tend/kit";
import { isLeadSession, LeadSlot } from "./lib/lead-slot";
import { filterKitOf, type FilterKit, type PageFilter } from "./lib/filter-kit";
import { workersFilter } from "./worker-filter";
import { LEAD_REF } from "./lead-ref";

import type { WorkerCard, WorkerRegion } from "./controller";
import { beginNewWorker, NEW_WORKER_DESK, type DraftOpening } from "./new-worker";
import { codePageKey } from "./code-page";
import { KeptClonesPlate } from "./kept-clones";
import { ScheduledMessagesPlate } from "./scheduled-messages";
import { AskAnswer, useAskSettlementDraw } from "./lib/ask-answer";
import { ASKS_SHAPE } from "./lib/asks";
import { messageOf } from "./lib/errors";
import { useSessionRename } from "./lib/session-rename";
import { clip } from "./lib/text";
import { FOLDER_SORTS, SORT_LABEL, type FolderSort } from "./folders/worker-folders";
import { presentProfileWorkers } from "./profile-visibility";
import { bannerOf } from "./refusals";
import { workersScreen } from "./view-model";
import {
	ageOf,
	codeFactsOf,
	dotOf,
	GROUP_LABEL,
	isLooseSlot,
	platesOf,
	topRowsOf,
	UNFILED,
	type GroupBy,
	type WorkerPlate,
	type WorkerRow,
} from "./view-model-rows";
import { toggled, useFolds } from "./lib/folds";
import { ATTENTION_LABEL } from "./lib/inbox";
import { projectCellKey, type Project } from "./lib/projects";
import { isProjectCellOpen, ProjectCellRows } from "./lib/projects/group";

export { Desk, conversation } from "./desk";


const GROUPINGS: readonly GroupBy[] = ["state", "folder", "branch", "machine", "none"];

const PHONE_ASK_CHARS = 48;

const intentOf = (plates: readonly WorkerPlate[], zone: string | undefined): string | undefined => {
	if (zone === undefined) return undefined;
	const plate = plates.find((candidate) => (candidate.id ?? UNFILED) === zone);
	if (plate === undefined) return undefined;
	return plate.unfiled === true ? "Take out of its folder" : `Move to ${plate.label}`;
};

const sharedSort = (plates: readonly WorkerPlate[]): FolderSort | null => {
	const sorts = [...new Set(plates.flatMap((plate) => (plate.sort === undefined ? [] : [plate.sort])))];
	return sorts.length === 1 ? sorts[0]! : null;
};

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

const plateKey = (plate: WorkerPlate): string => plate.id ?? plate.label ?? "all";

const isOpen = (plate: WorkerPlate, folded: ReadonlySet<string>): boolean => !folded.has(plateKey(plate));

const repositoriesOf = (values: Readonly<Record<string, unknown>>): readonly string[] =>
	Array.isArray(values.repositories) ? values.repositories.filter((entry): entry is string => typeof entry === "string") : [];

const hasLogin = (values: Readonly<Record<string, unknown>>): boolean =>
	typeof values.login === "string" && values.login.trim().length > 0;

const ROW_THAT_LEFT: Pick<WorkerRow, "life" | "name"> = { life: "working", name: "" };


const withoutSlots = (rows: readonly WorkerRow[], leaving: ReadonlySet<string>): WorkerRow[] =>
	rows.filter((row) => !leaving.has(row.slot)).map((row) => ({ ...row, children: withoutSlots(row.children, leaving) }));

type ArchiveOutcome = { readonly accepted: readonly string[]; readonly refused: readonly { readonly slot: string; readonly reason: string }[] };

const archiveOutcomeOf = (answer: object): ArchiveOutcome => {
	const settled = answer as { accepted?: readonly { slot?: string }[]; refused?: readonly { workerId?: string; reason?: string }[] };
	return {
		accepted: (settled.accepted ?? []).flatMap((entry) => (entry.slot === undefined ? [] : [entry.slot])),
		refused: (settled.refused ?? []).flatMap((entry) =>
			entry.workerId === undefined || entry.reason === undefined ? [] : [{ slot: entry.workerId, reason: entry.reason }]),
	};
};

type KitFiltering = { readonly kit: FilterKit; readonly filter: PageFilter };

function KitFilteredWorkers({ kit, ...props }: RegionProps<WorkerRegion, WorkerCard> & { readonly kit: FilterKit }) {
	const filter = kit.usePageFilter(kit.store, "workers", { seed: kit.EMPTY_STORED_FILTER, override: null });
	return <WorkersPage {...props} filtering={{ kit, filter }} />;
}

export default function WorkersView(props: RegionProps<WorkerRegion, WorkerCard>) {
	const kit = filterKitOf(props.stage);
	return kit === null ? <WorkersPage {...props} filtering={null} /> : <KitFilteredWorkers {...props} kit={kit} />;
}

function WorkersPage({ draw, sessions: everySession, dispatch, stage, filtering }: RegionProps<WorkerRegion, WorkerCard> & { readonly filtering: KitFiltering | null }) {
	const sessions = useMemo(() => everySession.filter((session) => !isLeadSession(session, LEAD_REF)), [everySession]);
	const mintId = useMintId();
	useAskSettlementDraw(draw, sessions);
	const { intakeRequest, consumeIntake, station } = useRuntime();
	const affordances = useSessionAffordances();
	const settings = stage.settings;
	const needsSetup = settings !== undefined && repositoriesOf(settings.values).length > 0 && !hasLogin(settings.values);
	const [configuring, setConfiguring] = useState(false);
	const [clearError, setClearError] = useState<string | null>(null);
	const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
	const archiveSlots = async (slots: readonly string[]): Promise<void> => {
		setLeaving((held) => new Set([...held, ...slots]));
		setClearError(null);
		const answer = dispatch("archive", { workers: slots.map((slot) => ({ by: "slot", id: slot, reach: "worker" })) });
		const archiving = affordances?.archiving;
		if (archiving !== undefined) {
			const targets = slots.flatMap((slot) => {
				const sessionIds = sessionsOfSlot(slot);
				return sessionIds.length === 0 ? [] : [{ slot, sessionIds }];
			});
			for (const { slot, sessionIds } of targets) {
				archiving(sessionIds, answer.then((settled) => {
					const refused = archiveOutcomeOf(settled).refused.find((entry) => entry.slot === slot);
					if (refused !== undefined) throw new Error(refused.reason);
					return settled;
				}));
			}
		}
		try {
			const outcome = archiveOutcomeOf(await answer);
			const kept = new Set(outcome.accepted);
			setLeaving(new Set(slots.filter((slot) => kept.has(slot))));
			setClearError(bannerOf(outcome.refused.map((entry) => entry.reason)));
		} catch (error) {
			setLeaving(new Set());
			setClearError(bannerOf([messageOf(error)]));
		}
	};
	const sessionsOfSlot = (slot: string): string[] => {
		const sessionId = draw?.workers?.find((worker) => worker.slot === slot)?.sessionId;
		return sessionId === undefined || sessionId === null ? [] : [sessionId];
	};
	useEffect(() => {
		const drawn = new Set((draw?.workers ?? []).map((worker) => worker.slot));
		setLeaving((held) => ([...held].every((slot) => drawn.has(slot)) ? held : new Set([...held].filter((slot) => drawn.has(slot)))));
	}, [draw?.workers]);
	const failedSlots = (draw?.workers ?? []).filter(worker => worker.state === "failed" && worker.sessionId === null && !leaving.has(worker.slot)).map(worker => worker.slot);
	const published = GROUPINGS.find((choice) => choice === draw?.folders?.grouping) ?? "state";
	const [chosen, setChosen] = useState<GroupBy | null>(null);
	const groupBy = chosen ?? published;
	useEffect(() => {
		setChosen((held) => (held === published ? null : held));
	}, [published]);
	const [folded, togglePlate] = useFolds<string>(`tend.workers.${station.id}.plates.v1`, [ATTENTION_LABEL.idle]);
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const [projectFolds, toggleProject] = useFolds<string>(`tend.workers.${station.id}.projects.v1`);
	const shownRows = (plate: WorkerPlate): readonly WorkerRow[] =>
		plate.cells === undefined ? plate.rows : plate.cells.flatMap((cell) => (isProjectCellOpen(cell.rows[0]!.attention, cell, projectFolds) ? cell.rows.map(({ item }) => item) : []));
	const rename = useSessionRename(sessions);
	const screen = useMemo(() => workersScreen(draw, sessions), [draw, sessions]);
	const now = Math.floor(useNow() / 60_000) * 60_000;
	const login = draw?.login ?? null;
	const rows = useMemo(() => withoutSlots(topRowsOf(screen, draw?.workers ?? [], sessions, codeFactsOf(draw), now, login, draw?.asks ?? [], draw?.filed ?? {}, draw?.handoffs ?? {}), leaving), [screen, draw, sessions, now, login, leaving]);
	const origins = useMemo(() => new Map((draw?.workers ?? []).map((worker) => [worker.slot, worker.origin])), [draw?.workers]);
	const filterAdapter = useMemo(() => workersFilter(rows, origins), [rows, origins]);
	const current = filtering?.filter.stored.current ?? null;
	const shown = useMemo(() => (filtering === null || current === null ? rows : rows.filter((row) => filtering.kit.matchFilter(filterAdapter, current, row))), [filtering?.kit, filterAdapter, current, rows]);
	const filterModeOf = () => (filtering === null ? null : filtering.kit.filterCommandCenter(filterAdapter, filtering.filter.stored, filtering.filter.change));
	const latestFilterMode = useRef(filterModeOf);
	latestFilterMode.current = filterModeOf;
	const { registerCommandCenter } = stage;
	const registers = filtering !== null;
	useEffect(() => (registers ? registerCommandCenter?.(() => latestFilterMode.current()!) : undefined), [registers, registerCommandCenter]);
	const filterCenter = useRef<(() => void) | undefined>(undefined);
	useEffect(() => () => filterCenter.current?.(), []);
	const openFilters = () => {
		const mode = latestFilterMode.current();
		if (mode === null) return;
		filterCenter.current?.();
		filterCenter.current = stage.openCommandCenter?.(mode);
	};
	const plates = useMemo(() => platesOf(shown, groupBy, draw?.folders, draw?.projects ?? []), [shown, groupBy, draw?.folders, draw?.projects]);
	const [renamingFolder, setRenamingFolder] = useState<{ readonly id: string; readonly value: string } | null>(null);
	const [folderMenu, setFolderMenu] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null);
	const [folderError, setFolderError] = useState<string | null>(null);
	const foldered = groupBy === "folder";
	const kept = sharedSort(plates);
	const sortWord = kept === null ? "Mixed" : SORT_LABEL[kept];
	const zones: readonly CarryZone[] = useMemo(() => {
		if (!foldered) return [];
		const drawn = plates.map((plate) => ({ zone: plate.id ?? UNFILED, label: plate.label ?? "Unfiled", keys: plate.rows.map((row) => row.slot) }));
		return drawn.some((zone) => zone.zone === UNFILED) ? drawn : [...drawn, { zone: UNFILED, label: "Unfiled", keys: [] }];
	}, [foldered, plates]);
	const onFolderRefusal = (error: unknown) => setFolderError(messageOf(error));
	const carry = useCarry({
		zones,
		enabled: foldered,
		onDrop: ({ key, to, before }) => {
			void dispatch("fileWorker", {
				workerId: key,
				...(to === UNFILED ? {} : { folder: to }),
				...(before === null ? {} : { before }),
			}).then(() => setFolderError(null), onFolderRefusal);
		},
	});
	const carriedRow = carry.carried === null ? null : (rows.find((row) => row.slot === carry.carried!.key) ?? ROW_THAT_LEFT);
	const drawnPlates = useMemo(
		() =>
			carry.carried === null || !foldered || plates.some((plate) => plate.unfiled === true)
				? plates
				: [...plates, { label: "Unfiled", attention: null, id: UNFILED, unfiled: true, rows: [] }],
		[carry.carried, foldered, plates],
	);
	const newFolder = async () => {
		try {
			const made = (await dispatch("newFolder", { label: "New folder" })) as { id?: string; label?: string };
			if (typeof made.id === "string") setRenamingFolder({ id: made.id, value: made.label ?? "New folder" });
			setFolderError(null);
		} catch (error) {
			onFolderRefusal(error);
		}
	};
	const commitFolderRename = (id: string) => {
		const label = renamingFolder?.value.trim() ?? "";
		setRenamingFolder(null);
		if (label.length > 0) void dispatch("renameFolder", { folder: id, label }).catch(onFolderRefusal);
	};
	const byId = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions]);
	const isLoose = (row: WorkerRow): boolean => isLooseSlot(row.slot);
	const archiveRows = async (which: readonly WorkerRow[]) => {
		for (const row of which.filter(isLoose)) {
			const session = row.sessionId === null ? undefined : byId.get(row.sessionId);
			if (session !== undefined) affordances?.archive(session);
		}
		const slots = which.filter((row) => !isLoose(row)).map((row) => row.slot);
		if (slots.length > 0) await archiveSlots(slots);
	};
	const focused = useRef<string | null>(null);
	const [range, setRange] = useState<{ readonly anchor: string; readonly cursor: string } | null>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	const drawnUnder = (top: WorkerRow): WorkerRow[] => {
		const out: WorkerRow[] = [];
		const walk = (row: WorkerRow) => {
			if (row.sessionId !== null && rename.renamingId !== row.sessionId) out.push(row);
			if (!closed.has(row.slot)) row.children.forEach(walk);
		};
		walk(top);
		return out;
	};
	const rowOf = (target: EventTarget | null, top: WorkerRow): { readonly row: WorkerRow; readonly element: HTMLElement } | null => {
		if (!(target instanceof Element)) return null;
		const element = target.closest<HTMLElement>("div[role='button']");
		if (element === null) return null;
		const wrapper = element.closest<HTMLElement>("[data-rows]");
		if (wrapper === null) return null;
		const row = drawnUnder(top)[[...wrapper.querySelectorAll("div[role='button']")].indexOf(element)];
		return row === undefined ? null : { row, element };
	};
	const selectedRows = ((): readonly WorkerRow[] => {
		if (range === null) return [];
		const order = plates.flatMap((plate) => (isOpen(plate, folded) ? shownRows(plate).flatMap(drawnUnder) : []));
		const anchor = order.findIndex((row) => row.slot === range.anchor);
		const cursor = order.findIndex((row) => row.slot === range.cursor);
		if (anchor < 0 || cursor < 0) return [];
		return order.slice(Math.min(anchor, cursor), Math.max(anchor, cursor) + 1);
	})();
	const selectedSlots = new Set(selectedRows.map((row) => row.slot));
	const anchorRow = (): string | null => (listRef.current?.contains(document.activeElement) === true ? focused.current : null);
	const extendTo = (slot: string) => {
		const anchor = anchorRow() ?? slot;
		setRange((held) => ({ anchor: held?.anchor ?? anchor, cursor: slot }));
	};
	const clearSelection = () => setRange(null);
	const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.target instanceof Element && event.target.closest("input, textarea") !== null) return;
		if (event.shiftKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
			const list = listRef.current;
			const current = event.target instanceof Element ? event.target.closest("div[role='button']") : null;
			if (list === null || current === null) return;
			event.preventDefault();
			const rows = [...list.querySelectorAll<HTMLElement>("div[role='button']")];
			const next = rows[rows.indexOf(current as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)];
			if (next === undefined) return;
			const anchor = focused.current;
			if (anchor !== null) setRange((held) => held ?? { anchor, cursor: anchor });
			next.focus();
			return;
		}
		if (selectedRows.length === 0) return;
		if (event.key === "Backspace" || event.key === "Delete") {
			event.preventDefault();
			event.stopPropagation();
			const rows = selectedRows;
			clearSelection();
			void archiveRows(rows);
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			clearSelection();
		}
	};
	const newWorker = (prefill?: IntakePrefill) => {
		const isShaped = prefill?.prompt !== undefined || prefill?.link !== undefined;
		const opening: DraftOpening = isShaped ? { kind: "shaped", words: prefill?.prompt ?? "", link: prefill?.link ?? null } : { kind: "reopen" };
		beginNewWorker({ dispatch, draw, sessions, requestId: mintId(), preview: station.launchPreview ?? null, opening });
		stage.open(NEW_WORKER_DESK);
	};
	const handledIntake = useRef<number | null>(null);
	useEffect(() => {
		if (intakeRequest === undefined) {
			handledIntake.current = null;
			return;
		}
		if (handledIntake.current === intakeRequest.id) return;
		handledIntake.current = intakeRequest.id;
		newWorker(intakeRequest.prefill);
		consumeIntake?.();
	}, [intakeRequest, consumeIntake]);

	const phone = useScreen().kind === "phone";
	const answerOnBoard = (id: string, openDesk: (how: SessionOpening) => void): void => {
		const waiting = byId.get(id)?.conversation?.asks.waiting;
		if (waiting !== undefined && waiting > 0 && stage.openSession !== undefined) stage.openSession(id, "replace", { atShape: ASKS_SHAPE });
		else openDesk("replace");
	};
	const needsProps = (row: WorkerRow, id: string, openDesk: (how: SessionOpening) => void): Partial<RowProps> => {
		if (row.ask === null || row.hand === null) return { lead: <Press kind="ghost" size="comfortable" icon="send" onClick={() => answerOnBoard(id, openDesk)}>Answer</Press> };
		const readQuestion = () => openDesk("replace");
		if (phone) return {
			word: clip(row.hand, PHONE_ASK_CHARS),
			lead: <IconButton name="eye" label="Read question" box={44} onClick={readQuestion} />,
		};
		return {
			lead: <Press kind="ghost" size="comfortable" icon="eye" onClick={readQuestion}>Read question</Press>,
			handTone: "ink",
			handLead: <AskAnswer ask={row.ask} sessionId={id} epoch={byId.get(id)?.conversation?.epoch} dispatch={dispatch} onOpen={() => openDesk("replace")} onRefusal={(message) => setClearError(`${row.name}: ${message}`)} />,
		};
	};
	const pressesOf = (row: WorkerRow, id: string | null, openDesk: ((how: SessionOpening) => void) | undefined): Partial<RowProps> => {
		if (id === null) return { lead: <Press kind="ghost" size="comfortable" icon="x" onClick={() => void archiveSlots([row.slot])}>Clear</Press> };
		if ((row.life === "needs" || row.ask !== null) && openDesk !== undefined) return needsProps(row, id, openDesk);
		return {};
	};
	const rowProps = (row: WorkerRow, child: boolean, zone?: string, project: Project | null = null): RowProps => {
		const id = row.sessionId;
		const openDesk = id === null ? undefined : (how: SessionOpening) => stage.open(sessionKey(id), how);
		const editing = id === null ? undefined : rename.editingOf(id);
		return {
			...(zone === undefined || !foldered
				? {}
				: { grip: <Grip {...carry.grip(zone, row.slot, row.name)} />, ...carry.rowProps(zone, row.slot) }),
			name: row.name,
			state: dotOf(row),
			word: row.word,
			age: ageOf(row.at, now),
			chips: [...(project === null ? [] : [{ text: project.name }]), ...row.chips, ...(row.code === null ? [] : [{ ...row.code, onOpen: () => stage.open(codePageKey(row.slot)) }])],
			...(id !== null && stage.menuFor === id ? { menuOpen: true } : {}),
			...(selectedSlots.has(row.slot) ? { selected: true } : {}),
			...(row.hand === null ? {} : { hand: row.hand }),
			...(child ? { child: true } : {}),
			...(row.children.length === 0
				? {}
				: {
						inside: row.children.map((inner) => ({ ...rowProps(inner, true), id: inner.slot })),
						open: !closed.has(row.slot),
						onToggle: () => setClosed((held) => toggled(held, row.slot)),
					}),
			...(editing === undefined ? {} : { editing }),
			...(openDesk === undefined ? {} : { onOpen: () => openDesk("replace") }),
			...pressesOf(row, id, openDesk),
			actionLayout: "visible",
			onRename: id === null ? undefined : () => rename.begin(id, row.name),
			onOpenBeside: openDesk === undefined ? undefined : () => openDesk("beside"),
			onMore: id === null ? undefined : (event: MouseEvent<HTMLButtonElement>) => {
				stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY });
			},
			onContextMenu: id === null ? undefined : (event: MouseEvent<HTMLDivElement>) => {
				event.preventDefault();
				stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY });
			},
			...(id === null
				? {}
				: {
						onFocus: () => {
							stage.focusRow?.(id);
							focused.current = row.slot;
							setRange((held) => (held === null ? null : { ...held, cursor: row.slot }));
						},
						onBlur: () => {
							stage.focusRow?.(null);
							if (focused.current === row.slot) focused.current = null;
						},
					}),
		};
	};
	const withMetaClick = (row: WorkerRow, node: ReactNode): ReactNode => (
		<div
			key={row.slot}
			data-rows=""
			onMouseDownCapture={(event) => {
				if (event.target instanceof Element && event.target.closest("button, a, input, textarea, select")) return;
				if (!event.shiftKey) return;
				const pressed = rowOf(event.target, row);
				if (pressed === null) return;
				event.preventDefault();
				extendTo(pressed.row.slot);
				pressed.element.focus();
			}}
			onClickCapture={(event) => {
				if (event.target instanceof Element && event.target.closest("button, a, input, textarea, select")) return;
				const pressed = rowOf(event.target, row)?.row;
				if (pressed === undefined || pressed.sessionId === null) return;
				if (event.shiftKey) {
					event.stopPropagation();
					event.preventDefault();
					extendTo(pressed.slot);
					return;
				}
				if (!event.metaKey) {
					if (range !== null) clearSelection();
					return;
				}
				event.stopPropagation();
				event.preventDefault();
				stage.open(sessionKey(pressed.sessionId), "tab");
			}}
		>
			{node}
		</div>
	);

	return (
		<>
			<RegionActions>
				{filtering === null ? null : <filtering.kit.FiltersButton adapter={filterAdapter} stored={filtering.filter.stored} onOpen={openFilters} disabled={stage.openCommandCenter === undefined} />}
				<Press kind="primary" size="comfortable" icon="plus" onClick={() => newWorker()}>New worker</Press>
				{failedSlots.length > 0 ? <Press kind="ghost" size="comfortable" icon="x" onClick={() => void archiveSlots(failedSlots)}>Clear failed ({failedSlots.length})</Press> : null}
				{foldered ? (
					<>
						<Press kind="ghost" size="comfortable" icon="plus" onClick={() => void newFolder()}>
							New folder
						</Press>
						<MenuButton
							items={FOLDER_SORTS.map((by) => ({
								label: SORT_LABEL[by],
								onSelect: () => {
									void dispatch("sortFolder", { by }).catch(onFolderRefusal);
								},
							}))}
							label="Sort"
							icon="chevron_d"
							press={{ word: sortWord }}
						/>
					</>
				) : null}
				<MenuButton
					items={GROUPINGS.map((choice) => ({
						label: GROUP_LABEL[choice],
						onSelect: () => {
							setChosen(choice);
							void dispatch("groupWorkers", { by: choice }).catch(onFolderRefusal);
						},
					}))}
					label="Group by"
					icon="chevron_d"
					press={{ word: GROUP_LABEL[groupBy] }}
				/>
				{settings === undefined || needsSetup ? null : (
					<Press kind="ghost" size="comfortable" icon="settings" onClick={() => setConfiguring((held) => !held)}>
						Configure
					</Press>
				)}
			</RegionActions>
			<LeadSlot dispatch={dispatch} stage={stage} sessions={everySession} refKind={LEAD_REF} label="Lead Worker" />
			{filtering === null ? null : <div className="px-4 pt-2"><filtering.kit.FilterReadout adapter={filterAdapter} filter={filtering.filter} /></div>}
			{clearError ? <Banner tone="lost">{clearError}</Banner> : null}
			{folderError ? <Banner tone="lost">{folderError}</Banner> : null}
			{
}
			{carriedRow === null ? null : (
				<CarryGhost at={carry.at} intent={intentOf(drawnPlates, carry.target?.zone)}>
					<StateDot state={carriedRow.life} />
					{carriedRow.name}
				</CarryGhost>
			)}
			{
}
			{carry.announcement === "" ? null : (
				<p role="status" className="flex items-center gap-2 px-4 pt-2 text-meta text-muted">
					<StateDot state="unread" />
					{carry.announcement}
				</p>
			)}
			{folderMenu === null ? null : (
				<ContextMenu
					items={[
						{
							label: "Rename folder…",
							onSelect: () => {
								const folder = plates.find((candidate) => candidate.id === folderMenu.id);
								const label = folder === undefined || folder.label === null ? "" : folder.label;
								setRenamingFolder({ id: folderMenu.id, value: label });
							},
						},
						{
							label: "Remove folder",
							danger: true,
							onSelect: () => {
								void dispatch("removeFolder", { folder: folderMenu.id }).catch(onFolderRefusal);
							},
						},
					]}
					at={folderMenu}
					label="Folder"
					onClose={() => setFolderMenu(null)}
				/>
			)}
			{
}
			{screen.failures.map((failure) => (
				<Banner key={failure.slot} tone="lost" onRetry={() => void archiveSlots([failure.slot])}>
					{failure.label} · {failure.message}
				</Banner>
			))}

			{settings === undefined || !(needsSetup || configuring) ? null : (
				<div className="px-4 pt-3">
					{needsSetup ? (
						<p className="m-0 pb-2 text-meta text-muted">Add a repository and your GitHub login to delegate.</p>
					) : null}
					<StationSettings
						title="Workers"
						schema={settings.schema}
						values={settings.values}
						file={settings.file}
						machines={settings.machines}
						onSave={settings.configure}
						{...(needsSetup ? {} : { onCancel: () => setConfiguring(false) })}
					/>
				</div>
			)}
			{screen.loading ? (
				<SkeletonRows />
			) : rows.length === 0 ? (
				needsSetup ? null : (
					<EmptyState
						icon="users"
						verb={
							<Press kind="primary" size="comfortable" icon="plus" onClick={() => newWorker()}>
								New worker
							</Press>
						}
					>
						No workers yet
					</EmptyState>
				)
			) : (
				<div ref={listRef} className="px-2 pb-2 pt-1" onKeyDown={onListKeyDown}>
					{

}
					{selectedRows.length > 0 ? (
						<div role="toolbar" aria-label="Selection" className="sticky top-0 z-[2] flex min-h-11 flex-wrap items-center gap-2 bg-surface px-[10px] py-[6px] text-meta text-muted">
							<span className="min-w-0 flex-1 truncate">{selectedRows.length} selected</span>
							<Press kind="ghost" size="comfortable" icon="archive" onClick={() => { const rows = selectedRows; clearSelection(); void archiveRows(rows); }}>Archive</Press>
							<IconButton name="x" label="Clear selection" size={13} box={24} onClick={clearSelection} />
						</div>
					) : null}
					{drawnPlates.map((plate) => {
						const key = plateKey(plate);
						const open = isOpen(plate, folded);
						const zone = foldered ? (plate.id ?? UNFILED) : undefined;
						const own = plate.id !== undefined && plate.unfiled !== true;
						return (
							<div key={key} data-folder={plate.id}>
								{plate.label === null ? null : (
									<div className="sticky top-0 z-[1] flex items-center gap-2 bg-surface">
										<Plate
											label={plate.label}
											count={plate.rows.length}
											open={open}
											onToggle={() => togglePlate(key)}
											className="min-w-0 flex-1"
											{...(zone === undefined ? {} : { ...carry.zoneProps(zone), dropping: carry.target?.zone === zone })}
											{...(own && rename.renamingId === null && renamingFolder !== null && renamingFolder.id === plate.id
												? {
														editing: {
															value: renamingFolder.value,
															onInput: (value: string) => setRenamingFolder({ id: plate.id!, value }),
															onCommit: () => commitFolderRename(plate.id!),
															onCancel: () => setRenamingFolder(null),
														},
													}
												: {})}
											{...(own
												? {
														verbs: (
															<IconButton
																name="dots"
																label={`${plate.label} folder`}
																size={13}
																box={24}
																onClick={(event) => setFolderMenu({ id: plate.id!, x: event.clientX, y: event.clientY })}
															/>
														),
													}
												: {})}
										/>
										{plate.attention === "idle" ? (
											<IconButton name="archive" label={`Archive all ${plate.rows.length}`} size={13} box={24} onClick={() => void archiveRows(plate.rows)} />
										) : null}
									</div>
								)}
								{!open ? null : plate.cells === undefined ? plate.rows.map((row) => withMetaClick(row, <Row {...rowProps(row, false, zone)} />)) : plate.cells.map((cell, place) => (
									<ProjectCellRows key={projectCellKey(cell, place)} cell={cell} scope={cell.rows[0]!.attention} folds={projectFolds} onToggle={toggleProject}>
										{cell.rows.map(({ item: row }) => withMetaClick(row, <Row {...rowProps(row, false, zone, cell.headed ? null : cell.project)} />))}
									</ProjectCellRows>
								))}
								{
}
								{open && zone !== undefined && carry.insertAtEnd(zone) ? <DropLine /> : null}
							</div>
						);
					})}
				</div>
			)}
			{draw === null || draw.keptClones === undefined ? null : <KeptClonesPlate kept={draw.keptClones} sessionIds={new Set(sessions.map((session) => session.id))} dispatch={dispatch} stage={stage} />}
			<ScheduledMessagesPlate sends={draw?.scheduledSends ?? []} dispatch={dispatch} />
		</>
	);
}

export const present = presentProfileWorkers;
