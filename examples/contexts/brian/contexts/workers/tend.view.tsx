import { PiConversationToolBody } from "@ui/conversation-pi"
import { FileCueBody } from "./lib/desk-cue-renderer"
import type { ConversationToolBodyProps } from "tend/kit"
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import {
	Banner,
	CarryGhost,
	DropLine,
	Grip,
	Confirm,
	EmptyState,
	IconButton,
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
	Suggestion,
	type DeskProps,
	useCarry,
	type CarryZone,
	useContextView,
	useScreen,
	useSessionAffordances,
} from "tend/kit";

import { AskAnswer } from "./lib/ask-answer";
import { CLONE_RETENTION, retentionOf, type CloneRetention } from "./lib/clone-retention";
import { clip } from "./lib/text";
import { WorkerDesk, type DeskSession } from "./lib/worker-desk";
import { planKey, planOfKey, recordOf, WorkflowDesk, workflowKey, workflowOfKey, WorkflowPlan } from "./lib/workflow-panel";
import { workerIntakeProfile } from "./intake-profile";
import { presentProfileWorkers, scopeProfileWorkers } from "./profile-visibility";

import type { CloneInventoryRow, WorkerCard, WorkerSummary } from "./controller";
import { workerTitle } from "./lib/worker-inbox";
import type { WorkerRegion } from "./context";
import { workersScreen } from "./view-model";
import {
	ageOf,
	CLONE_KEPT,
	cloneName,
	dotOf,
	workspaceChips,
	GROUP_LABEL,
	IDLE_DAYS,
	nodeOfSlot,
	platesOf,
	topRowsOf,
	UNFILED,
	workflowOfSlot,
	type GroupBy,
	type WorkerDone,
	type WorkerPlate,
	type WorkerRow,
} from "./view-model-rows";
import { messageOf } from "./lib/errors";
import { FOLDER_SORTS, SORT_LABEL, type FolderSort } from "./lib/worker-folders";

/**
 * The Workers page on the Stage 2 kit (h5, page 1 Contexts): 'By state ▾'
 * in the header, plates Needs you / Working / Done / Idle (WK-01), one row
 * grammar — dot · name · state word · hand line · repo · branch chips · age
 * · hover verbs (rename · open beside · ⋯; Archive on a Done or Idle row).
 * Right-click is the ⋯ menu; shift-click / ⇧↓ / ⇧↑ build a selection from the
 * focused row and a strip over the plates archives or kills it (WK-03).
 * A parent folds its background Workers as indented child rows ('N inside').
 * 'New worker' opens the intake (page 1 NewWorker) and nothing spawns before
 * it is sent. Everything decided lives in `view-model-rows.ts`; this file is
 * kit pieces over it.
 */

/** The repositories the delegate action accepts (its schema's enum; the
 *  list itself lives in a file the view bundle may not reach — ledger). */
const intakeProfile = workerIntakeProfile();
const REPOSITORIES = intakeProfile.repositories;
const defaultRepository = intakeProfile.repository;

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

/** The row the sent goal keeps while its spawn is in flight (h8): pulsing
 *  dot · the goal · 'starting', until a row with that goal arrives or the
 *  action refuses (ledger 138 a). */
function StartingRow({ goal }: { readonly goal: string }) {
	return (
		<div
			aria-busy="true"
			data-starting={goal}
			className="grid h-[38px] grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-[10px] border-b border-line pl-3 pr-2"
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
		if (prefill?.prompt !== undefined) setGoal(prefill.prompt);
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

/* ————— the offer a done word raises (storage cleanup, 2026-09-17) ————— */

/** How long the offer stands unattended: long enough to read a name and
 *  decide, short enough that an ignored one is gone before the next. */
const OFFER_TTL_MS = 12_000;
/** The done words Brian let go of — by the x or by the clock — while they
 *  still stood: once per word, so a declined offer does not come back on
 *  the next draw or the next visit. A word that left the board is forgotten. */
const declined = new Set<string>();
type CleanupOffer = { readonly key: string; readonly sessionId: string; readonly name: string; readonly pr: number | null };

/** The done words standing on the board right now, newest first, each
 *  Worker named the way its row and its inbox ask name it. */
const offersOf = (draw: WorkerRegion | null, sessions: ReadonlyMap<string, { readonly displayName: string }>): CleanupOffer[] => {
	const hasDoneWordOnBoard = (worker: WorkerSummary): worker is WorkerSummary & { done: WorkerDone; sessionId: string } =>
		worker.done !== undefined && worker.sessionId !== null && sessions.has(worker.sessionId);
	return (draw?.workers ?? [])
		.filter(hasDoneWordOnBoard)
		.sort((left, right) => Date.parse(right.done.at) - Date.parse(left.done.at))
		.map((worker) => ({ key: `${worker.slot}:${worker.done.at}`, sessionId: worker.sessionId, name: workerTitle(worker, sessions), pr: worker.done.pr }));
};

/** The one offer standing: the held one while its word still stands on the
 *  board, else the newest word Brian has not let go of. */
const nextOffer = (held: CleanupOffer | null, standing: readonly CleanupOffer[]): CleanupOffer | null => {
	if (held !== null && standing.some((offer) => offer.key === held.key)) return held;
	return standing.find((offer) => !declined.has(offer.key)) ?? null;
};

/**
 * A Worker's own word that it is done raises the offer to clean it up:
 * bottom-right, one press, gone by itself. Clean up is the context's verb
 * — archive through the one lifecycle path, the clone going with the
 * record — so the desk's ask and this offer are the same press. Mounted
 * once, on the page; the desk carries the ask itself.
 */
function CleanupOffers({ draw, sessions, dispatch, onRefusal }: { readonly draw: WorkerRegion | null; readonly sessions: ReadonlyMap<string, { readonly displayName: string }>; readonly dispatch: RegionProps["dispatch"]; readonly onRefusal: (message: string) => void }) {
	const standing = useMemo(() => offersOf(draw, sessions), [draw, sessions]);
	const [offer, setOffer] = useState<CleanupOffer | null>(null);
	useEffect(() => {
		const keys = new Set(standing.map((each) => each.key));
		declined.forEach((key) => { if (!keys.has(key)) declined.delete(key); });
		setOffer((held) => nextOffer(held, standing));
	}, [standing]);
	if (offer === null) return null;
	const letGo = () => {
		declined.add(offer.key);
		setOffer(null);
	};
	const cleanUp = () => {
		void dispatch("cleanUp", { sessionId: offer.sessionId }).catch((error: unknown) => onRefusal(messageOf(error)));
	};
	return (
		<Suggestion ttl={OFFER_TTL_MS} action={{ label: "Clean up", icon: "archive", onPress: cleanUp }} onDismiss={letGo}>
			{offer.name} is done{offer.pr === null ? "" : ` · PR #${offer.pr}`}. Clean up its session and clone?
		</Suggestion>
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
	const { draw, sessions } = useMemo(() => scopeProfileWorkers(allDraw, allSessions), [allDraw, allSessions]);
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
			try { await dispatch("archive", { slot }); }
			catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
		}
		setClearError(errors.length ? errors.join("; ") : null);
		setClearing(false);
	};
	/* Retained: archived with a retention record, or departed — the session
	   left without the archive hook, so the clone stayed with no verb to
	   reach it — with an isolated clone still recorded. */
	const isDepartedWithClone = (worker: WorkerSummary): boolean => worker.state === "departed" && worker.workspace?.mode === "isolated";
	/* A clone a session still works in — the PRs babysitter after a handoff — is nobody's to reclaim or delete, so it is not listed as kept. */
	const isKept = (worker: WorkerSummary): boolean => worker.cloneInUse !== true && ((worker.state === "archived" && worker.cloneRetention !== undefined) || isDepartedWithClone(worker));
	const retainedClones = (draw?.workers ?? []).filter(isKept);
	const retainedAt = (worker: WorkerSummary): string => worker.cloneRetention?.at ?? worker.createdAt ?? "";
	/* Why each clone is retained, asked of the controller (WK-03): the
	   roster's `cloneRetention` records the refusal at archive time, and a
	   clone refused for a transient reason — git could not be read, the
	   removal was not proven — may be clean today. The `clones` action
	   inspects them anew and never deletes; a `clean` verdict is the one word
	   Reclaim acts on, anything else (or no answer yet) keeps the clone under
	   Delete with its confirmation. Re-asked when the retained set changes. */
	const [inventory, setInventory] = useState<ReadonlyMap<string, { readonly status: CloneInventoryRow["status"]; readonly why: CloneRetention }>>(new Map());
	const retainedKey = retainedClones.map(worker => worker.slot).join("\n");
	/* `dispatch` is a fresh closure per render (RegionView); the effect keys
	   on the retained set alone and reads the current one. */
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	useEffect(() => {
		if (retainedKey.length === 0) return;
		let stale = false;
		void dispatchRef.current("clones", {}).then((result) => {
			if (stale) return;
			const clones = (result as { clones?: readonly CloneInventoryRow[] }).clones ?? [];
			setInventory(new Map(clones.map(clone => [clone.workerId, { status: clone.status, why: retentionOf(clone) }])));
		}).catch(() => { if (!stale) setInventory(new Map()); });
		return () => { stale = true; };
	}, [retainedKey]);
	const isReclaimable = (worker: WorkerSummary): boolean => inventory.get(worker.slot)?.status === "clean";
	const reclaimable = retainedClones.filter(isReclaimable);
	const withEdits = retainedClones.filter(worker => !isReclaimable(worker));
	/* The groups say their names only when both stand (R4). */
	const hasBothGroups = reclaimable.length > 0 && withEdits.length > 0;
	/* Why the clone is kept, as a fragment for the reason line and the
	   controller's sentence for the title (R7): the inventory's word today,
	   else the roster's from archive time, else a departure nothing recorded. */
	const whyKept = (worker: WorkerSummary): CloneRetention => {
		const inventoried = inventory.get(worker.slot);
		if (inventoried !== undefined) return inventoried.why;
		return worker.cloneRetention === undefined ? CLONE_RETENTION.leftWithoutArchiving : retentionOf(worker.cloneRetention);
	};
	/* The row's title is the whole goal (R6), so where the clone lives moves
	   to the repo chip's title — the chip stands for that checkout. */
	const cloneChips = (worker: WorkerSummary) => {
		const cwd = worker.workspace !== undefined && "cwd" in worker.workspace ? worker.workspace.cwd : null;
		return workspaceChips(worker.workspace, login).map((chip, index) => (index === 0 && cwd !== null ? { ...chip, title: cwd } : chip));
	};
	const [reclaiming, setReclaiming] = useState(false);
	/* Reclaim: no dialog — the controller just said there is no local work to
	   lose. The deletion is the same user-only `deleteClone`, confirmed here
	   on the controller's word rather than Brian's. */
	const reclaim = async (workers: readonly WorkerSummary[]) => {
		setReclaiming(true);
		const errors: string[] = [];
		for (const worker of workers.filter(isReclaimable)) {
			try { await dispatch("deleteClone", { workerId: worker.slot, confirmDelete: true }); }
			catch (error) { errors.push(`${worker.goal}: ${error instanceof Error ? error.message : String(error)}`); }
		}
		setClearError(errors.length ? errors.join("; ") : null);
		setReclaiming(false);
	};
	const askDelete = (workers: readonly WorkerSummary[], bulk: boolean) => {
		setDeleteError(null);
		setDeleteSelection({ workers: [...workers].sort((a, b) => Date.parse(retainedAt(b)) - Date.parse(retainedAt(a))), bulk });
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
	/* How the page is grouped is the context's answer, not the view's: the
	   sidebar files its rows the same way (folders, decided), and it can only
	   do that from what the context publishes. The choice stands here until
	   the draw carries it back, so the press never waits on a round trip. */
	const published = GROUPINGS.find((choice) => choice === draw?.folders?.grouping) ?? "state";
	const [chosen, setChosen] = useState<GroupBy | null>(null);
	const groupBy = chosen ?? published;
	useEffect(() => {
		setChosen((held) => (held === published ? null : held));
	}, [published]);
	const [groupMenu, setGroupMenu] = useState(false);
	const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
	const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
	const [renaming, setRenaming] = useState<{ readonly id: string; readonly value: string } | null>(null);
	const screen = useMemo(() => workersScreen(draw, sessions), [draw, sessions]);
	/* The page's clock, to the minute: the ages print minutes at finest and
	   the idle rule reads days, so a render inside the same minute keeps the
	   rows and plates it had (the memos below key on it). */
	const now = Math.floor(Date.now() / 60_000) * 60_000;
	const login = draw?.login ?? null;
	const rows = useMemo(() => topRowsOf(screen, draw?.workers ?? [], sessions, draw?.reveal ?? {}, draw?.monitors ?? {}, now, login, draw?.asks ?? [], draw?.workflows ?? []), [screen, draw, sessions, now, login]);
	const plates = useMemo(() => platesOf(rows, groupBy, draw?.folders), [rows, groupBy, draw?.folders]);
	/* ————— folders (the page's fifth grouping) ————— */
	const [renamingFolder, setRenamingFolder] = useState<{ readonly id: string; readonly value: string } | null>(null);
	const [sortMenu, setSortMenu] = useState(false);
	const [folderMenu, setFolderMenu] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null);
	const [folderError, setFolderError] = useState<string | null>(null);
	const foldered = groupBy === "folder";
	const zones: readonly CarryZone[] = useMemo(() => {
		if (!foldered) return [];
		const drawn = plates.map((plate) => ({ zone: plate.id ?? UNFILED, label: plate.label ?? "Unfiled", keys: plate.rows.map((row) => row.slot) }));
		/* Unfiled is where a Worker comes OUT of a folder, so it is a place
		   to drop even when nothing is standing in it. */
		return drawn.some((zone) => zone.zone === UNFILED) ? drawn : [...drawn, { zone: UNFILED, label: "Unfiled", keys: [] }];
	}, [foldered, plates]);
	const onFolderRefusal = (error: unknown) =>
		setFolderError(error instanceof Error ? error.message : String(error));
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
	   context's archive, which archives the session and reclaims the clone —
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
			if (row.sessionId !== null && renaming?.id !== row.sessionId) out.push(row);
			if (!closed.has(row.slot)) row.children.forEach(walk);
		};
		walk(top);
		return out;
	};
	const rowOf = (target: EventTarget | null, top: WorkerRow): { readonly row: WorkerRow; readonly element: HTMLElement } | null => {
		if (!(target instanceof Element)) return null;
		const element = target.closest<HTMLElement>("div[role='button']");
		const wrapper = element?.closest<HTMLElement>("[data-rows]");
		if (element === null || element === undefined || wrapper === null || wrapper === undefined) return null;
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
	   that left the DOM under focus (archived, killed) or a dialog that took
	   the focus fires no blur the page can count on (the same rule as the
	   shell's focused row, A7a). */
	const anchorRow = (): string | null => (listRef.current?.contains(document.activeElement) === true ? focused.current : null);
	const extendTo = (slot: string) => {
		const anchor = anchorRow() ?? slot;
		setRange((held) => ({ anchor: held?.anchor ?? anchor, cursor: slot }));
	};
	const clearSelection = () => setRange(null);
	const [killing, setKilling] = useState<readonly WorkerRow[] | null>(null);
	/* Kill is the shell's own verb on each session (the ⋯ menu's Kill,
	   confirmed there too); the clones are kept, as that dialog says. */
	const killRows = (which: readonly WorkerRow[]) => {
		for (const row of which) {
			const session = row.sessionId === null ? undefined : byId.get(row.sessionId);
			if (session !== undefined) affordances?.kill(session);
		}
		setKilling(null);
		clearSelection();
	};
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
	/* A row whose OWN conversation asks answers on line two (R10): the ask
	   in ink where the hand stood, the answer at its right end in the ask's
	   shape, through the context's `answer`; a refusal joins the page's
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
			handLead: <AskAnswer ask={row.ask} sessionId={id} dispatch={dispatch} onOpen={() => openDesk("replace")} onRefusal={(message) => setClearError(`${row.name}: ${message}`)} />,
		};
	};
	/* Keep the next task action visible; Archive and Rename remain in More. */
	const pressesOf = (row: WorkerRow, id: string | null, openDesk: ((how: SessionOpening) => void) | undefined): Partial<RowProps> => {
		if (id === null && placeOfRow(row) !== null) return {};
		if (id === null) return { lead: <Press kind="ghost" size="comfortable" icon="x" disabled={clearing} onClick={() => void clearSlots([row.slot])}>Clear</Press> };
		/* A record ask (lib/asks) answers on its line whatever the process
		   says — a wait on a ticket or a thread takes Brian's paste too. */
		if ((row.life === "needs" || row.ask !== null) && openDesk !== undefined) return needsProps(row, id, openDesk);
		return {};
	};
	/* A workflow's row opens its owner's desk on the plan; a node's row its
	   panel (v4 §3). Null for a row that stands for a session or a lost launch. */
	const placeOfRow = (row: WorkerRow): string | null => {
		const owner = workflowOfSlot(row.slot);
		if (owner !== null) return planKey(owner);
		const contextId = nodeOfSlot(row.slot);
		return contextId === null ? null : workflowKey(contextId);
	};
	/* The row grammar, recursively: a child row is the same row, indented. */
	const rowProps = (row: WorkerRow, child: boolean, zone?: string): RowProps => {
		const id = row.sessionId;
		/* The Worker's one destination, in whichever placement is asked for.
		   The key is the session, spelled the way every entry point spells it
		   (DK-09), so ⌘K and the sidebar land on this very tab. */
		const place = placeOfRow(row);
		const openPlace = place === null ? undefined : (how: SessionOpening) => stage.open(place, how);
		const openDesk = id === null ? openPlace : (how: SessionOpening) => stage.open(sessionKey(id), how);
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
			...pressesOf(row, id, openDesk),
			actionLayout: "visible",
			onRename: id === null ? undefined : () => setRenaming({ id, value: row.name }),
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
			<CleanupOffers draw={draw} sessions={byId} dispatch={dispatch} onRefusal={setClearError} />
			<RegionActions>
				{failedSlots.length > 0 ? <Press kind="ghost" size="comfortable" icon="x" disabled={clearing} onClick={() => void clearSlots(failedSlots)}>Clear failed ({failedSlots.length})</Press> : null}
				{foldered ? (
					<>
						<Press kind="ghost" size="comfortable" icon="plus" onClick={() => void newFolder()}>
							New folder
						</Press>
						<span className="relative">
							<Press kind="ghost" size="comfortable" icon="chevron_d" onClick={() => setSortMenu((held) => !held)}>
								{sharedSort(plates) === null ? "Mixed" : SORT_LABEL[sharedSort(plates)!]}
							</Press>
							{sortMenu ? (
								<span className="absolute right-0 top-7 z-[3]">
									<Menu
										items={FOLDER_SORTS.map((by) => ({
											label: SORT_LABEL[by],
											onSelect: () => {
												setSortMenu(false);
												void dispatch("sortFolder", { by }).catch(onFolderRefusal);
											},
										}))}
									/>
								</span>
							) : null}
						</span>
					</>
				) : null}
				<span className="relative">
					<Press kind="ghost" size="comfortable" icon="chevron_d" onClick={() => setGroupMenu((held) => !held)}>
						{GROUP_LABEL[groupBy]}
					</Press>
					{groupMenu ? (
						<span className="absolute right-0 top-7 z-[3]">
							<Menu
								items={GROUPINGS.map((choice) => ({
									label: GROUP_LABEL[choice],
									onSelect: () => {
										setChosen(choice);
										setGroupMenu(false);
										void dispatch("groupWorkers", { by: choice }).catch(onFolderRefusal);
									},
								}))}
							/>
						</span>
					) : null}
				</span>
			</RegionActions>
			{clearError ? <Banner tone="lost">{clearError}</Banner> : null}
			{folderError ? <Banner tone="lost">{folderError}</Banner> : null}
			{/* What the hand is holding, under the hand — and what letting go
			    here will do (the drag language the app already speaks). */}
			{carry.carried === null ? null : (
				<CarryGhost at={carry.at} intent={intentOf(drawnPlates, carry.target?.zone)}>
					<StateDot state={rows.find((row) => row.slot === carry.carried!.key)?.life ?? "working"} />
					{rows.find((row) => row.slot === carry.carried!.key)?.name ?? ""}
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
				<span className="fixed z-[var(--z-menu)]" style={{ left: folderMenu.x, top: folderMenu.y }}>
					<Menu
						items={[
							{
								label: "Rename folder…",
								onSelect: () => {
									const folder = plates.find((candidate) => candidate.id === folderMenu.id);
									setRenamingFolder({ id: folderMenu.id, value: folder?.label ?? "" });
									setFolderMenu(null);
								},
							},
							{
								label: "Remove folder",
								danger: true,
								onSelect: () => {
									setFolderMenu(null);
									void dispatch("removeFolder", { folder: folderMenu.id }).catch(onFolderRefusal);
								},
							},
						]}
					/>
				</span>
			)}
			<NewWorker dispatch={dispatch} machine={machine} openRequest={openRequest} onSent={(goal) => setStarting((held) => [...held, goal])} />
			{/* A cleanup that could not finish: one banner row, Retry = archive
			    the slot again (h8; ledger 139 a). */}
			{screen.failures.map((failure) => (
				<Banner key={failure.slot} tone="lost" onRetry={() => void dispatch("archive", { slot: failure.slot }).catch(() => {})}>
					{failure.label} · {failure.message}
				</Banner>
			))}

			{screen.loading ? (
				<SkeletonRows />
			) : rows.length === 0 && starting.length === 0 ? (
				<EmptyState
					icon="users"
					verb={
						<Press kind="primary" size="comfortable" icon="plus" onClick={() => setOpenRequest((held) => held + 1)}>
							New worker
						</Press>
					}
				>
					No workers yet
				</EmptyState>
			) : (
				<div ref={listRef} className="px-2 pb-2 pt-1" onKeyDown={onListKeyDown}>
					{starting.map((goal) => (
						<StartingRow key={goal} goal={goal} />
					))}
					{/* The selection strip (WK-03): over the plates, above their
					    sticky headers, while a range stands — its count and the two
					    verbs on the set; Esc or a plain click lets it go. */}
					{selectedRows.length > 0 ? (
						<div role="toolbar" aria-label="Selection" className="sticky top-0 z-[2] flex min-h-11 flex-wrap items-center gap-2 bg-surface px-[10px] py-[6px] text-meta text-muted">
							<span className="min-w-0 flex-1 truncate">{selectedRows.length} selected</span>
							<Press kind="ghost" size="comfortable" icon="archive" disabled={clearing} onClick={() => { const rows = selectedRows; clearSelection(); void archiveRows(rows); }}>Archive</Press>
							<Press kind="ghost" size="comfortable" icon="square" onClick={() => setKilling(selectedRows)}>Kill</Press>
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
											{...(own && renaming === null && renamingFolder !== null && renamingFolder.id === plate.id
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
											<IconButton name="archive" label={`Archive all ${plate.rows.length}`} size={13} box={24} disabled={clearing} onClick={() => void archiveRows(plate.rows)} />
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
			{retainedClones.length > 0 ? (
				/* Retained clones, split by what deleting them costs (WK-03):
				   the ones the controller finds clean today take a Reclaim with
				   no dialog — nothing is lost — and the header carries that count;
				   the ones with local edits keep Delete and its confirmation,
				   folded under the plate where the scary verb no longer leads.
				   Every verb here is a glyph with its words on hover, and the
				   bulk delete wears red where the Done plate's reversible archive
				   sits (R4); the plate's count carries the number, so a lone
				   group draws no sub-header of its own. The kit has no trash
				   glyph yet, so delete wears ✕. */
				<div className="px-2 pb-2">
					<div className="flex items-center gap-2">
						<Plate label="Retained clones" count={retainedClones.length} open={retainedOpen} onToggle={() => setRetainedOpen(open => !open)} className="min-w-0 flex-1" />
						{reclaimable.length > 0 ? (
							<IconButton name="refresh" label={`Reclaim ${reclaimable.length}`} size={13} box={24} busy={reclaiming} disabled={reclaiming} onClick={() => void reclaim(reclaimable)} />
						) : null}
						{withEdits.length > 0 ? (
							<IconButton name="trash" label="Delete all with edits" size={13} box={24} tone="danger" disabled={deleting} onClick={() => askDelete(withEdits, true)} />
						) : null}
					</div>
					{retainedOpen ? [
						{ key: "reclaimable", label: "Reclaimable · no local work", clones: reclaimable, verb: (worker: WorkerSummary) => <IconButton name="refresh" label="Reclaim" size={13} box={24} disabled={reclaiming} onClick={() => void reclaim([worker])} /> },
						{ key: "edits", label: "With local edits", clones: withEdits, verb: (worker: WorkerSummary) => <IconButton name="trash" label="Delete clone" tone="danger" size={13} box={28} disabled={deleting} onClick={() => askDelete([worker], false)} /> },
					].filter(group => group.clones.length > 0).map(group => (
						<div key={group.key}>
							{hasBothGroups ? (
								<div className="flex h-7 items-center gap-2 pl-[10px] text-meta text-muted">
									<span className="min-w-0 flex-1 truncate">{group.label} <span className="font-mono text-fact text-faint">{group.clones.length}</span></span>
								</div>
							) : null}
							{/* A retained clone has no session: no rename, no desk beside,
							    no ⋯ — the kit's maintenance glyphs hidden; its one verb is
							    the row's lead, drawn at rest (F1). */}
							{group.clones.map(worker => {
								const why = whyKept(worker);
								return (
								<div key={worker.slot} className="[&_[data-hand]]:text-meta [&_[aria-label=Rename]]:hidden [&_[aria-label='Open_beside']]:hidden [&_[aria-label=More]]:hidden" title={worker.goal}>
									<Row name={cloneName(worker.goal, worker.slot)} state="resting" word={CLONE_KEPT} age={ageOf(retainedAt(worker), now)}
										hand={why.fragment}
										handTitle={why.sentence}
										chips={cloneChips(worker)}
										lead={group.verb(worker)}
									/>
								</div>
								);
							})}
						</div>
					)) : null}
				</div>
			) : null}
			{killing !== null ? (
				<Confirm title={killing.length === 1 ? `Kill ${killing[0]!.name}?` : `Kill ${killing.length} workers?`} verb="Kill" danger onCancel={() => setKilling(null)} onConfirm={() => killRows(killing)}>
					<p>{killing.length === 1 ? "The clone is kept." : "The clones are kept."}</p>
				</Confirm>
			) : null}
			{deleteSelection !== null ? <Confirm title={deleteSelection.bulk ? "Delete all clones with local edits?" : "Delete retained clone?"} verb={deleting ? "Deleting…" : deleteSelection.bulk ? "Delete all permanently" : "Delete permanently"} danger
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

export const present = (props: Parameters<typeof presentProfileWorkers>[0]) => presentProfileWorkers(props);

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
	const { draw, sessions } = scopeProfileWorkers(props.draw, props.sessions);
	const files = draw?.files ?? {};
	/* A session's name for the workflow's rows: the board's, else the roster's goal, else the id. */
	const nameOf = (id: string): string => {
		const onBoard = sessions.find((candidate) => candidate.id === id);
		if (onBoard !== undefined && onBoard.displayName.length > 0) return onBoard.displayName;
		return draw?.workers.find((candidate) => candidate.sessionId === id)?.goal ?? id;
	};
	/* A node of a Worker's workflow (workflows design v3 §4): the panel, not a session's desk. */
	if (workflowOfKey(props.staged) !== null) {
		return (
			<WorkflowDesk
				workflows={draw?.workflows}
				sessions={sessions}
				staged={props.staged}
				names={nameOf}
				dispatch={props.dispatch}
				stage={props.stage}
				fold={(message) => (
					<EmptyState icon="shapes" verb={<Press kind="quiet" size="sm" icon="x" onClick={props.stage.close}>Back to the board</Press>}>
						{message}
					</EmptyState>
				)}
			/>
		);
	}
	const crumb = (session: DeskSession): string => {
		const entry = files[session.id];
		return `Worker · ${session.machine}${entry === undefined ? "" : ` · ${entry.label}`}`;
	};
	/* What is read before the words: the Worker's own word that it is done,
	   whose answer is Brian's call, made here. */
	const head = (session: DeskSession) => {
		const worker = draw?.workers.find((candidate) => candidate.sessionId === session.id);
		if (worker?.done === undefined) return undefined;
		return <DoneAsk sessionId={session.id} done={worker.done} dispatch={props.dispatch} />;
	};
	/* The desk's plan region (workflows design v4 §2): the Worker's workflow
	   as one unit, when it has one. */
	const plan = (session: DeskSession) => {
		const workflow = recordOf(draw?.workflows, session.id);
		return workflow === null ? undefined : <WorkflowPlan record={workflow} stage={props.stage} names={nameOf} />;
	};
	/* A workflow's row lands on its owner's desk, opened on the plan. */
	const planOwner = planOfKey(props.staged);
	const landing = planOwner === null ? {} : { staged: sessionKey(planOwner), openOn: "plan" };
	return <WorkerDesk {...props} {...landing} toolBody={WorkersToolBody} draw={draw} sessions={sessions} files={files} reveal={draw?.reveal ?? {}} treeMoved={draw?.treeMoved ?? {}} crumb={crumb} head={head} plan={plan} />;
}

/**
 * The ask a done Worker makes of Brian (docs/pairing-on-workers.md): its
 * summary, then his choices. Clean up ends the session and deletes its clone
 * and its children's, local work included; with a PR, Babysit keeps this very
 * session on the PR — compacted, moved into Pull Requests, watching. A fresh
 * session on the PR is the PRs page's own press: clean up here, Fix there.
 */
function DoneAsk({ sessionId, done, dispatch }: { readonly sessionId: string; readonly done: WorkerDone; readonly dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"] }) {
	const [busy, setBusy] = useState<string | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const press = async (verb: string, action: string, input: object) => {
		setBusy(verb);
		setRefusal(null);
		try { await dispatch(action, input); }
		catch (error) { setRefusal(messageOf(error)); }
		finally { setBusy(null); }
	};
	return (
		<div data-done-ask="" className="mx-3 mt-2 flex flex-col gap-2 rounded-card border border-line bg-card px-3 py-2">
			<div className="flex items-center gap-2">
				<StateDot state="needs" />
				<span className="text-row-title font-semibold text-ink">done{done.pr === null ? "" : ` · PR #${done.pr}`} · your call</span>
			</div>
			<p className="m-0 text-meta text-ink">{done.summary}</p>
			<div className="flex flex-wrap items-center gap-2">
				{done.pr === null ? null : (
					<Press kind="primary" size="comfortable" icon="eye" busy={busy === "babysit"} disabled={busy !== null} onClick={() => void press("babysit", "babysit", { pr: done.pr, sessionId })}>Babysit #{done.pr} here</Press>
				)}
				<Press kind="ghost" size="comfortable" icon="archive" busy={busy === "cleanUp"} disabled={busy !== null} onClick={() => void press("cleanUp", "cleanUp", { sessionId })}>Clean up</Press>
				<span className="text-note text-muted">{done.pr === null ? "Clean up ends the session and deletes its clone, its subworkers' too." : `Babysit keeps this session on #${done.pr}, compacted and moved into Pull Requests. Clean up ends it and deletes its clone; for a fresh session on the PR, clean up here and press Fix there.`}</span>
			</div>
			{refusal === null ? null : <span role="alert" className="text-note text-red">{refusal}</span>}
		</div>
	);
}

/** Stable authored composition: readable receipts in every opening, with
 * explicit Pi fallback. The desk binds its own return callback per opening. */
function WorkersToolBody(props: ConversationToolBodyProps) {
  return <FileCueBody {...props} Next={PiConversationToolBody} />
}
export const conversation = { ToolBody: WorkersToolBody }
