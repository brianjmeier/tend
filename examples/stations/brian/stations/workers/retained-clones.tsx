import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Confirm, IconButton, Plate, Press, Row, type RegionProps } from "tend/kit";

import type { CloneInventoryRow, WorkerCard, WorkerRegion, WorkerSummary } from "./controller";
import { cloneDeletion, type CloneDeletion } from "./clone-deletion";
import { CLONE_RETENTION, retentionOf, type CloneRetention } from "./lib/clone-retention";
import { bannerOf, refusalsOf, type Refusal } from "./refusals";
import { ageOf, CLONE_KEPT, cloneName, workspaceChips } from "./view-model-rows";

type Dispatch = RegionProps<WorkerRegion, WorkerCard>["dispatch"];
type DeleteSelection = { workers: readonly WorkerSummary[]; bulk: boolean };

/* Retained: archived with a retention record, or departed — the session
   left without the archive hook, so the clone stayed with no verb to
   reach it — with an isolated clone still recorded. */
const isDepartedWithClone = (worker: WorkerSummary): boolean => worker.state === "departed" && worker.workspace?.mode === "isolated";
/* A clone a session still works in — the PRs babysitter after a handoff — is nobody's to reclaim or delete, so it is not listed as kept. */
const isKept = (worker: WorkerSummary): boolean => worker.cloneInUse !== true && ((worker.state === "archived" && worker.cloneRetention !== undefined) || isDepartedWithClone(worker));
const retainedAt = (worker: WorkerSummary): string => worker.cloneRetention?.at ?? worker.createdAt ?? "";
const namedReason = (refusal: Refusal<WorkerSummary>): string => `${refusal.item.goal}: ${refusal.reason}`;
/**
 * Retained clones, split by what deleting them costs (WK-03): the ones the
 * controller finds clean today take a Reclaim with no dialog — nothing is
 * lost — and the header carries that count; the ones with local edits keep
 * Delete and its confirmation, folded under the plate where the scary verb
 * no longer leads. Every verb here is a glyph with its words on hover, and
 * the bulk delete wears red where the Done plate's reversible archive sits
 * (R4); the plate's count carries the number, so a lone group draws no
 * sub-header of its own.
 * A reclaim's refusals go to the page's banner (`onRefusals`).
 */
export function RetainedClones({ workers, login, now, dispatch, onRefusals, deletion = cloneDeletion }: {
	readonly workers: readonly WorkerSummary[];
	readonly login: string | null;
	readonly now: number;
	readonly dispatch: Dispatch;
	readonly onRefusals: (banner: string | null) => void;
	/** The renderer-lifetime operation owner; injected by focused view tests. */
	readonly deletion?: CloneDeletion;
}) {
	const [retainedOpen, setRetainedOpen] = useState(false);
	const [deleteSelection, setDeleteSelection] = useState<DeleteSelection | null>(null);
	const job = useSyncExternalStore(deletion.subscribe, deletion.snapshot);
	const deletedSlots = new Set(job?.items.filter(item => item.status === "deleted").map(item => item.slot) ?? []);
	const retainedClones = workers.filter(worker => isKept(worker) && !deletedSlots.has(worker.slot));
	const deleteUnavailable = job?.running === true || job?.items.some(item => item.status === "failed") === true;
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
	   on the controller's word rather than the person's. */
	const deleteCloneOf = (worker: WorkerSummary) => dispatch("deleteClone", { workerId: worker.slot, confirmDelete: true });
	const reclaim = async (which: readonly WorkerSummary[]) => {
		setReclaiming(true);
		const refused = await refusalsOf(which.filter(isReclaimable), deleteCloneOf);
		onRefusals(bannerOf(refused.map(namedReason)));
		setReclaiming(false);
	};
	const askDelete = (which: readonly WorkerSummary[], bulk: boolean) => {
		if (deleteUnavailable) return;
		setDeleteSelection({ workers: [...which].sort((a, b) => Date.parse(retainedAt(b)) - Date.parse(retainedAt(a))), bulk });
	};
	const deleteSelected = () => {
		if (deleteSelection === null) return;
		/* The owner catches each refusal and publishes progress after this view
		   unmounts. Closing the dialog does not wait for a remote clone. */
		deletion.start(deleteSelection.workers.map(worker => ({ slot: worker.slot, goal: worker.goal })), dispatchRef.current);
		setDeleteSelection(null);
	};
	if (retainedClones.length === 0 && job === null) return null;
	const deletedCount = job?.items.filter(item => item.status === "deleted").length ?? 0;
	const failed = job?.items.filter(item => item.status === "failed") ?? [];
	return (
		<>
			{job !== null ? (
				<div role={failed.length > 0 && !job.running ? "alert" : "status"} aria-label="Clone deletion progress" className="border-b border-line bg-paper-deep px-3 py-2 text-ui text-ink">
					<div className="flex items-center gap-2">
						<span className="min-w-0 flex-1">{job.running ? `Deleting clones: ${deletedCount} of ${job.items.length} complete.` : `${deletedCount} of ${job.items.length} clones deleted.`}</span>
						{failed.length > 0 && !job.running ? <Press kind="quiet" size="sm" onClick={() => deletion.retry(dispatchRef.current)}>Retry failed clones</Press> : null}
						{!job.running ? <Press kind="quiet" size="sm" onClick={() => deletion.dismiss()}>Dismiss</Press> : null}
					</div>
					{failed.length > 0 ? <ul className="mt-1 space-y-1 break-words text-red" aria-label="Clones that could not be deleted">
						{failed.map(item => <li key={item.slot}>{item.goal}: {item.error}</li>)}
					</ul> : null}
				</div>
			) : null}
			{retainedClones.length > 0 ? (
			<div className="px-2 pb-2">
				<div className="flex items-center gap-2">
					<Plate label="Retained clones" count={retainedClones.length} open={retainedOpen} onToggle={() => setRetainedOpen(open => !open)} className="min-w-0 flex-1" />
					{reclaimable.length > 0 ? (
						<IconButton name="refresh" label={`Reclaim ${reclaimable.length}`} size={13} box={24} busy={reclaiming} disabled={reclaiming} onClick={() => void reclaim(reclaimable)} />
					) : null}
					{withEdits.length > 0 ? (
						<IconButton name="trash" label="Delete all with edits" size={13} box={24} tone="danger" disabled={deleteUnavailable} onClick={() => askDelete(withEdits, true)} />
					) : null}
				</div>
				{retainedOpen ? [
					{ key: "reclaimable", label: "Reclaimable · no local work", clones: reclaimable, verb: (worker: WorkerSummary) => <IconButton name="refresh" label="Reclaim" size={13} box={24} disabled={reclaiming} onClick={() => void reclaim([worker])} /> },
					{ key: "edits", label: "With local edits", clones: withEdits, verb: (worker: WorkerSummary) => <IconButton name="trash" label="Delete clone" tone="danger" size={13} box={28} disabled={deleteUnavailable} onClick={() => askDelete([worker], false)} /> },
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
			{deleteSelection !== null ? <Confirm title={deleteSelection.bulk ? "Delete all clones with local edits?" : "Delete retained clone?"} verb={deleteSelection.bulk ? "Delete all permanently" : "Delete permanently"} danger
				onCancel={() => setDeleteSelection(null)}
				onConfirm={deleteSelected}>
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
			</Confirm> : null}
		</>
	);
}
