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
	useRuntime,
	type IntakePrefill,
	refusalOf,
} from "tend/kit";

import { DaySuggestions } from "./day-suggestions";
import type { WorkerCard, WorkerRegion } from "./controller";
import { defaultWorkspaceOf, draftSessionOf, letDraftGo, sessionIdOf, slotOf, workspaceWire } from "./intake";
import { slotFromDisplayName } from "./lib/worker-identity";
import { beginNewWorker, NEW_WORKER_DESK } from "./new-worker";
import { AskAnswer, useAskSettlementDraw } from "./lib/ask-answer";
import { messageOf } from "./lib/errors";
import { useSessionRename } from "./lib/session-rename";
import { clip } from "./lib/text";
import { FOLDER_SORTS, SORT_LABEL, type FolderSort } from "./folders/worker-folders";
import { presentProfileWorkers } from "./profile-visibility";
import { bannerOf, refusalsOf } from "./refusals";
import { workersScreen } from "./view-model";
import {
	ageOf,
	dotOf,
	GROUP_LABEL,
	IDLE_DAYS,
	isLooseSlot,
	platesOf,
	topRowsOf,
	UNFILED,
	type GroupBy,
	type WorkerPlate,
	type WorkerRow,
} from "./view-model-rows";

export { Desk, conversation } from "./desk";

/**
 * The Workers page on the Stage 2 kit (h5, page 1 Stations): 'By state ▾'
 * in the header, plates Needs you / Working / Done / Idle (WK-01), one row
 * grammar — dot · name · state word · hand line · repo · branch chips · age
 * · hover verbs (rename · open beside · ⋯; Archive on a Done or Idle row).
 * Right-click is the ⋯ menu; shift-click / ⇧↓ / ⇧↑ build a selection from the
 * focused row and a strip over the plates archives it (WK-03).
 * A parent folds its background Workers as indented child rows ('N inside').
 * 'New worker' opens a draft chat and nothing spawns before its first send.
 * Everything decided lives in `view-model-rows.ts`; this file is kit pieces
 * over it. The draft (`intake.tsx`), Day's tidy proposals (`day-suggestions.tsx`) and the desk (`desk.tsx`) stand beside it.
 */

const GROUPINGS: readonly GroupBy[] = ["state", "folder", "branch", "machine", "none"];

/** The phone's one line: the ask's words in the state word's place (R10),
 *  cut so the name keeps some of the line. */
const PHONE_ASK_CHARS = 48;

/** What letting go over a plate does, in the words the ink label prints. */
const intentOf = (plates: readonly WorkerPlate[], zone: string | undefined): string | undefined => {
	if (zone === undefined) return undefined;
	const plate = plates.find((candidate) => (candidate.id ?? UNFILED) === zone);
	if (plate === undefined) return undefined;
	return plate.unfiled === true ? "Take out of its folder" : `Move to ${plate.label}`;
};

/** The one order press: the sort every folder keeps, or "Mixed" once a drop
 *  has put one of them on Manual of its own. */
const sharedSort = (plates: readonly WorkerPlate[]): FolderSort | null => {
	const sorts = [...new Set(plates.flatMap((plate) => (plate.sort === undefined ? [] : [plate.sort])))];
	return sorts.length === 1 ? sorts[0]! : null;
};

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

const toggled = (set: ReadonlySet<string>, key: string): ReadonlySet<string> => {
	const next = new Set(set);
	if (next.has(key)) next.delete(key);
	else next.add(key);
	return next;
};

/** The repositories a station has configured, as its settings carry them. */
const repositoriesOf = (values: Readonly<Record<string, unknown>>): readonly string[] =>
	Array.isArray(values.repositories) ? values.repositories.filter((entry): entry is string => typeof entry === "string") : [];

const hasLogin = (values: Readonly<Record<string, unknown>>): boolean =>
	typeof values.login === "string" && values.login.trim().length > 0;

/** The row a carry ghost draws when its row is no longer among the drawn. */
const ROW_THAT_LEFT: Pick<WorkerRow, "life" | "name"> = { life: "working", name: "" };


/** Each press started once the one before it has answered, its answer kept by item. */
const inTurn = <T,>(items: readonly T[], press: (item: T) => Promise<unknown>): ReadonlyMap<T, Promise<unknown>> => {
	const answers = new Map<T, Promise<unknown>>();
	let previous: Promise<unknown> = Promise.resolve();
	for (const item of items) {
		const answer = previous.then(() => press(item));
		answers.set(item, answer);
		previous = answer.catch(() => undefined);
	}
	return answers;
};

const withoutSlots = (rows: readonly WorkerRow[], leaving: ReadonlySet<string>): WorkerRow[] =>
	rows.filter((row) => !leaving.has(row.slot)).map((row) => ({ ...row, children: withoutSlots(row.children, leaving) }));

export default function WorkersView({ draw, sessions, dispatch, stage }: RegionProps<WorkerRegion, WorkerCard>) {
	useAskSettlementDraw(draw, sessions);
	const { intakeRequest, consumeIntake } = useRuntime();
	const affordances = useSessionAffordances();
	/* The station's own settings: repository work needs a GitHub login.
	   Conversation-only Workers can start without either setting. */
	const settings = stage.settings;
	const needsSetup = settings !== undefined && repositoriesOf(settings.values).length > 0 && !hasLogin(settings.values);
	const [configuring, setConfiguring] = useState(false);
	const [clearError, setClearError] = useState<string | null>(null);
	/* Optimistic by default: an archived slot leaves the page at the press,
	   its session and sub-Workers leave every other surface with it, and both
	   come back with the refusal if the station says no. The station takes
	   the archives one at a time. */
	const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
	const clearSlots = async (slots: readonly string[]) => {
		setLeaving((held) => new Set([...held, ...slots]));
		setClearError(null);
		const answers = inTurn(slots, (slot) => dispatch("archive", { by: "slot", id: slot }));
		/* A shell from before `archiving` lends no such hand; the page still leaves at the press. */
		for (const [slot, answer] of answers) affordances?.archiving?.(sessionsOfSlot(slot), answer);
		const refused = await refusalsOf(slots, (slot) => answers.get(slot)!);
		const back = new Set(refused.map((refusal) => refusal.item));
		setLeaving((held) => new Set([...held].filter((slot) => !back.has(slot))));
		setClearError(bannerOf(refused.map((refusal) => refusal.reason)));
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
	/* How the page is grouped is the station's answer, not the view's: the
	   sidebar files its rows the same way (folders, decided), and it can only
	   do that from what the station publishes. The choice stands here until
	   the draw carries it back, so the press never waits on a round trip. */
	const published = GROUPINGS.find((choice) => choice === draw?.folders?.grouping) ?? "state";
	const [chosen, setChosen] = useState<GroupBy | null>(null);
	const groupBy = chosen ?? published;
	useEffect(() => {
		setChosen((held) => (held === published ? null : held));
	}, [published]);
	const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const rename = useSessionRename(sessions);
	const screen = useMemo(() => workersScreen(draw, sessions), [draw, sessions]);
	/* The page's clock, to the minute: the ages print minutes at finest and
	   the idle rule reads days, so a render inside the same minute keeps the
	   rows and plates it had (the memos below key on it). */
	const now = Math.floor(useNow() / 60_000) * 60_000;
	const login = draw?.login ?? null;
	const rows = useMemo(() => withoutSlots(topRowsOf(screen, draw?.workers ?? [], sessions, draw?.reveal ?? {}, draw?.monitors ?? {}, now, login, draw?.asks ?? []), leaving), [screen, draw, sessions, now, login, leaving]);
	const plates = useMemo(() => platesOf(rows, groupBy, draw?.folders), [rows, groupBy, draw?.folders]);
	/* ————— folders (the page's fifth grouping) ————— */
	const [renamingFolder, setRenamingFolder] = useState<{ readonly id: string; readonly value: string } | null>(null);
	const [folderMenu, setFolderMenu] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null);
	const [folderError, setFolderError] = useState<string | null>(null);
	const foldered = groupBy === "folder";
	const kept = sharedSort(plates);
	const sortWord = kept === null ? "Mixed" : SORT_LABEL[kept];
	const zones: readonly CarryZone[] = useMemo(() => {
		if (!foldered) return [];
		const drawn = plates.map((plate) => ({ zone: plate.id ?? UNFILED, label: plate.label ?? "Unfiled", keys: plate.rows.map((row) => row.slot) }));
		/* Unfiled is where a Worker comes OUT of a folder, so it is a place
		   to drop even when nothing is standing in it. */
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
	/* What the hand holds, as its row; the ghost draws its dot and name. A
	   row that left the board mid-carry is a working dot with no name. */
	const carriedRow = carry.carried === null ? null : (rows.find((row) => row.slot === carry.carried!.key) ?? ROW_THAT_LEFT);
	/* While something is in the hand, the empty Unfiled plate stands as the
	   way back out of a folder; at rest it would be noise. */
	const drawnPlates = useMemo(
		() =>
			carry.carried === null || !foldered || plates.some((plate) => plate.unfiled === true)
				? plates
				: [...plates, { label: "Unfiled", work: null, id: UNFILED, unfiled: true, rows: [] }],
		[carry.carried, foldered, plates],
	);
	/** A new folder arrives named and waiting to be named: the plate opens as
	 *  a field, the way a new Worker's row does. */
	const newFolder = async () => {
		try {
			const made = (await dispatch("newFolder", { label: "New folder" })) as { id?: string; label?: string };
			if (typeof made.id === "string") setRenamingFolder({ id: made.id, value: made.label ?? "New folder" });
			setFolderError(null);
		} catch (error) {
			onFolderRefusal(error);
		}
	};
	/** The plate's field, saved: an empty name is no name. */
	const commitFolderRename = (id: string) => {
		const label = renamingFolder?.value.trim() ?? "";
		setRenamingFolder(null);
		if (label.length > 0) void dispatch("renameFolder", { folder: id, label }).catch(onFolderRefusal);
	};
	const byId = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions]);
	/* Archive a row (WK-01): a rostered Worker through its slot — the
	   station's archive, which archives the session and reclaims the clone —
	   and a loose session, which the roster cannot name, through the shell's
	   own Archive. The Idle plate's Archive all is the same over its rows. */
	const isLoose = (row: WorkerRow): boolean => isLooseSlot(row.slot);
	const archiveRows = async (which: readonly WorkerRow[]) => {
		for (const row of which.filter(isLoose)) {
			const session = row.sessionId === null ? undefined : byId.get(row.sessionId);
			if (session !== undefined) affordances?.archive(session);
		}
		const slots = which.filter((row) => !isLoose(row)).map((row) => row.slot);
		if (slots.length > 0) await clearSlots(slots);
	};
	/* The selection (WK-03), local to the page: a range between an anchor
	   and a cursor over the rows as drawn — plates in order, a folded plate's
	   or a closed parent's rows skipped, a row without a session (a lost
	   launch) skipped too, since the keyboard cannot reach it. The anchor is
	   the row the keyboard was on when the first shift arrived (A7a's
	   focused row, mirrored here by slot — a ref, as the shell's is: only the
	   handlers read it, and a Tab through the list must not re-render the
	   page); the cursor follows focus while a range stands, so ⇧↓ / ⇧↑ move
	   it by moving focus. Esc, a plain click and the verbs themselves end it. */
	const focused = useRef<string | null>(null);
	const [range, setRange] = useState<{ readonly anchor: string; readonly cursor: string } | null>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	/* The rows the kit draws as `role=button` divs under one top row, in
	   the kit's order: the row itself when it opens (a session, not mid-
	   rename), then its children while it stands open — the same walk the
	   kit's `inside` makes, so a div's place among a wrapper's is its row. */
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
		const order = plates.flatMap((plate) => (folded.has(plate.label ?? "all") ? [] : plate.rows.flatMap(drawnUnder)));
		const anchor = order.findIndex((row) => row.slot === range.anchor);
		const cursor = order.findIndex((row) => row.slot === range.cursor);
		if (anchor < 0 || cursor < 0) return [];
		return order.slice(Math.min(anchor, cursor), Math.max(anchor, cursor) + 1);
	})();
	const selectedSlots = new Set(selectedRows.map((row) => row.slot));
	/* The anchor is trusted only while the ring is still in the list: a row
	   that left the DOM under focus (archived) or a dialog that took
	   the focus fires no blur the page can count on (the same rule as the
	   shell's focused row, A7a). */
	const anchorRow = (): string | null => (listRef.current?.contains(document.activeElement) === true ? focused.current : null);
	const extendTo = (slot: string) => {
		const anchor = anchorRow() ?? slot;
		setRange((held) => ({ anchor: held?.anchor ?? anchor, cursor: slot }));
	};
	const clearSelection = () => setRange(null);
	/* The keys over the list: ⇧↓ / ⇧↑ extend by moving focus to the next
	   row as drawn (the rows are the list's `role=button` divs — the plates
	   and verbs are real buttons); ⌫ / ⌦ archive the selection instead of
	   the shell's one focused row; Esc lets it go. */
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
	/* New worker opens the draft's own desk: the one stepped away from, or a
	   fresh one the moment its record stands. */
	const [awaited, setAwaited] = useState<{ readonly slot: string; readonly words?: string; readonly replaces: readonly string[] } | null>(null);
	/* One draft stands at a time: the desk opens on the new one, and every
	   draft that stood before it goes the way a workspace switch lets one go. */
	const openDesk = (sessionId: string, words: string | undefined, replaces: readonly string[]) => {
		if (words !== undefined && words !== "") void dispatch("holdDraftWords", { workerId: sessionId, words }).catch(() => {});
		stage.open(sessionKey(sessionId));
		for (const slot of replaces) letDraftGo(dispatch, slot);
	};
	/* A board shape's words start a draft of their own; New worker reopens
	   the one stepped away from, else starts one. */
	const newWorker = async (prefill?: IntakePrefill) => {
		const isShaped = prefill?.prompt !== undefined || prefill?.link !== undefined;
		if (!isShaped) {
			beginNewWorker({ dispatch, draw, sessions, requestId: crypto.randomUUID() });
			stage.open(NEW_WORKER_DESK);
			return;
		}
		const standing = sessions.flatMap((session) => {
			const slot = session.unlisted === true ? slotFromDisplayName(session.displayName) : undefined;
			return slot === undefined ? [] : [slot];
		});
		try {
			const answer = await dispatch("prestart", {
				requestId: crypto.randomUUID(),
				workspace: workspaceWire(defaultWorkspaceOf(draw)),
				...(prefill?.link === undefined ? {} : { link: prefill.link }),
			});
			const slot = slotOf(answer);
			const sessionId = sessionIdOf(answer);
			const replaces = standing.filter((held) => held !== slot);
			if (sessionId !== null) openDesk(sessionId, prefill?.prompt, replaces);
			else if (slot !== null) setAwaited({ slot, words: prefill?.prompt, replaces });
		} catch (error) {
			setClearError(refusalOf(error));
		}
	};
	useEffect(() => {
		const standing = draftSessionOf(sessions, awaited?.slot ?? null);
		const failure = draw?.drafts?.find((draft) => draft.slot === awaited?.slot)?.failure;
		if (failure !== undefined) {
			setAwaited(null);
			setClearError(failure);
		}
		if (standing === undefined) return;
		setAwaited(null);
		openDesk(standing.id, awaited?.words, awaited?.replaces ?? []);
	}, [awaited, sessions, draw?.drafts]);
	const handledIntake = useRef<number | null>(null);
	useEffect(() => {
		if (intakeRequest === undefined) {
			// Shell resets request ids after consumption. A later request may use
			// the same number, so the empty interval ends this admission.
			handledIntake.current = null;
			return;
		}
		if (handledIntake.current === intakeRequest.id) return;
		handledIntake.current = intakeRequest.id;
		void newWorker(intakeRequest.prefill);
		consumeIntake?.();
	}, [intakeRequest, consumeIntake]);

	/* A row whose OWN conversation asks answers on line two (R10): the ask
	   in ink where the hand stood, the answer at its right end in the ask's
	   shape, through the station's `answer`; a refusal joins the page's
	   banner under the row's name. The phone has no line two, so there the
	   ask's words stand where the state word did and the tap opens the
	   desk. A needs row with no dialog — `done · your call`, an instruction
	   the agent has not read — keeps Answer, which is the desk (DK-05). */
	const phone = useScreen().kind === "phone";
	const needsProps = (row: WorkerRow, id: string, openDesk: (how: SessionOpening) => void): Partial<RowProps> => {
		if (row.ask === null || row.hand === null) return { lead: <Press kind="ghost" size="comfortable" icon="send" onClick={() => openDesk("replace")}>Answer</Press> };
		if (phone) return { word: clip(row.hand, PHONE_ASK_CHARS) };
		return {
			handTone: "ink",
			handLead: <AskAnswer ask={row.ask} sessionId={id} epoch={byId.get(id)?.conversation?.epoch} dispatch={dispatch} onOpen={() => openDesk("replace")} onRefusal={(message) => setClearError(`${row.name}: ${message}`)} />,
		};
	};
	/* Keep the next task action visible; Archive and Rename remain in More. */
	const pressesOf = (row: WorkerRow, id: string | null, openDesk: ((how: SessionOpening) => void) | undefined): Partial<RowProps> => {
		if (id === null) return { lead: <Press kind="ghost" size="comfortable" icon="x" onClick={() => void clearSlots([row.slot])}>Clear</Press> };
		/* A record ask (lib/asks) answers on its line whatever the process
		   says — a wait on a ticket or a thread takes Brian's paste too. */
		if ((row.life === "needs" || row.ask !== null) && openDesk !== undefined) return needsProps(row, id, openDesk);
		return {};
	};
	/* The row grammar, recursively: a child row is the same row, indented. */
	const rowProps = (row: WorkerRow, child: boolean, zone?: string): RowProps => {
		const id = row.sessionId;
		/* The Worker's one destination, in whichever placement is asked for.
		   The key is the session, spelled the way every entry point spells it
		   (DK-09), so ⌘K and the sidebar land on this very tab. */
		const openDesk = id === null ? undefined : (how: SessionOpening) => stage.open(sessionKey(id), how);
		const editing = id === null ? undefined : rename.editingOf(id);
		return {
			...(zone === undefined || !foldered
				? {}
				: { grip: <Grip {...carry.grip(zone, row.slot, row.name)} />, ...carry.rowProps(zone, row.slot) }),
			name: row.name,
			/* The dot is amber wherever the row is filed under Needs you — a
			   child's ask bubbled to this parent included (review 2.4). */
			state: dotOf(row),
			word: row.word,
			age: ageOf(row.at, now),
			/* The agent's cue is a chip after repo · branch — a background
			   Worker's cue, never a jump (docs/pairing-on-workers.md) — and
			   its monitors ONE chip after that, every monitor in its title,
			   amber once one needs a look (R1). */
			chips: [...row.chips, ...(row.cue === null ? [] : [row.cue]), ...(row.monitors === null ? [] : [row.monitors])],
			/* The row keeps its hover state while its ⋯ menu stands (h5). */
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
			/* One destination, three placements (DK-05): `openDesk` above is
			   the whole of it — the row here, ▣ beside, ⌘-click as a tab, and
			   the ⋯ menu's own splits, which land on the same desk (DK-09). */
			...(openDesk === undefined ? {} : { onOpen: () => openDesk("replace") }),
			...pressesOf(row, id, openDesk),
			actionLayout: "visible",
			onRename: id === null ? undefined : () => rename.begin(id, row.name),
			onOpenBeside: openDesk === undefined ? undefined : () => openDesk("beside"),
			onMore: id === null ? undefined : (event: MouseEvent<HTMLButtonElement>) => {
				stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY });
			},
			/* Right-click is the same menu at the pointer (WK-03); the default
			   prevented, so WebKit's Look Up · Translate never stands in. */
			onContextMenu: id === null ? undefined : (event: MouseEvent<HTMLDivElement>) => {
				event.preventDefault();
				stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY });
			},
			/* The shell knows which row the keyboard is on (WK-03): ⌘E / ⌫
			   archive it without the hover → ⋯ → Archive tour. The page keeps
			   the same row by slot as the selection's anchor, and moves the
			   cursor onto it while a range stands. */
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
	/* ⌘-click opens the desk as a new tab (h2); shift-click extends the
	   selection to the row instead of opening it (WK-03); a plain click ends
	   a standing selection on its way to the desk. The kit row's click
	   carries no event, so both read the capture. A child row's clicks reach
	   this wrapper too, so its `row` is the pressed row only when the press
	   is on the parent's own line. */
	const withMetaClick = (row: WorkerRow, node: ReactNode): ReactNode => (
		<div
			key={row.slot}
			data-rows=""
			onMouseDownCapture={(event) => {
				if (event.target instanceof Element && event.target.closest("button, a, input, textarea, select")) return;
				/* Shift on mousedown: the browser's focus move is held back so
				   the anchor is still the row the keyboard was on, the range is
				   drawn to the pressed row, and then focus follows it — ⇧↓ goes
				   on from there. No text gets painted on the way. */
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
				<Press kind="primary" size="comfortable" icon="plus" onClick={() => void newWorker()}>New worker</Press>
				{failedSlots.length > 0 ? <Press kind="ghost" size="comfortable" icon="x" onClick={() => void clearSlots(failedSlots)}>Clear failed ({failedSlots.length})</Press> : null}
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
			{clearError ? <Banner tone="lost">{clearError}</Banner> : null}
			{folderError ? <Banner tone="lost">{folderError}</Banner> : null}
			{/* What the hand is holding, under the hand — and what letting go
			    here will do (the drag language the app already speaks). */}
			{carriedRow === null ? null : (
				<CarryGhost at={carry.at} intent={intentOf(drawnPlates, carry.target?.zone)}>
					<StateDot state={carriedRow.life} />
					{carriedRow.name}
				</CarryGhost>
			)}
			{/* What the hand is doing, in words — a keyboard carry has nothing
			    else to show for itself. */}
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
			{/* A cleanup that could not finish: one banner row, Retry = archive
			    the slot again (h8; ledger 139 a). */}
			{screen.failures.map((failure) => (
				<Banner key={failure.slot} tone="lost" onRetry={() => void dispatch("archive", { by: "slot", id: failure.slot }).catch(() => {})}>
					{failure.label} · {failure.message}
				</Banner>
			))}
			<DaySuggestions suggestions={draw?.tidy ?? []} workers={draw?.workers ?? []} sessions={byId} dispatch={dispatch} onRefusal={setClearError} />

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
						onFix={settings.fix}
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
							<Press kind="primary" size="comfortable" icon="plus" onClick={() => void newWorker()}>
								New worker
							</Press>
						}
					>
						No workers yet
					</EmptyState>
				)
			) : (
				<div ref={listRef} className="px-2 pb-2 pt-1" onKeyDown={onListKeyDown}>
					{/* The selection strip (WK-03): over the plates, above their
					    sticky headers, while a range stands — its count and the
					    verbs on the set; Esc or a plain click lets it go. */}
					{selectedRows.length > 0 ? (
						<div role="toolbar" aria-label="Selection" className="sticky top-0 z-[2] flex min-h-11 flex-wrap items-center gap-2 bg-surface px-[10px] py-[6px] text-meta text-muted">
							<span className="min-w-0 flex-1 truncate">{selectedRows.length} selected</span>
							<Press kind="ghost" size="comfortable" icon="archive" onClick={() => { const rows = selectedRows; clearSelection(); void archiveRows(rows); }}>Archive</Press>
							<IconButton name="x" label="Clear selection" size={13} box={24} onClick={clearSelection} />
						</div>
					) : null}
					{drawnPlates.map((plate) => {
						const key = plate.id ?? plate.label ?? "all";
						const open = !folded.has(key);
						/* Under By folder the plate is a place a Worker can be
						   dropped, and a folder of its own has verbs. */
						const zone = foldered ? (plate.id ?? UNFILED) : undefined;
						const own = plate.id !== undefined && plate.unfiled !== true;
						return (
							<div key={key} data-folder={plate.id}>
								{plate.label === null ? null : (
									/* The Done and Idle plates' headers carry Archive all with
									   its count (WK-01, review 2 q4): Done is what Brian sweeps,
									   Idle what he forgot — a week-old lane nobody spoke to is
									   not lost, but it need not stand among the live. The Idle
									   plate says its rule beside its name (review 2 q3). */
									<div className="sticky top-0 z-[1] flex items-center gap-2 bg-surface">
										<Plate
											label={plate.label}
											count={plate.rows.length}
											open={open}
											onToggle={() => setFolded((held) => toggled(held, key))}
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
										{plate.work === "idle" ? <span className="shrink-0 text-meta text-faint">nothing said for {IDLE_DAYS}d</span> : null}
										{plate.work === "done" || plate.work === "idle" ? (
											<IconButton name="archive" label={`Archive all ${plate.rows.length}`} size={13} box={24} onClick={() => void archiveRows(plate.rows)} />
										) : null}
									</div>
								)}
								{open ? plate.rows.map((row) => withMetaClick(row, <Row {...rowProps(row, false, zone)} />)) : null}
								{/* The end of a folder is a place too: the line stands there
								    when the hand is past the last row. */}
								{open && zone !== undefined && carry.insertAtEnd(zone) ? <DropLine /> : null}
							</div>
						);
					})}
				</div>
			)}
		</>
	);
}

export const present = presentProfileWorkers;
