import { useEffect, useRef, useState } from "react";
import { Banner, Confirm, IconButton, Plate, Row, type RegionProps } from "tend/kit";

import type { CloneInventoryRow, WorkerCard, WorkerRegion, WorkerSummary } from "./controller";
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
/** The confirm's verb: what the press will do, or that it is doing it. */
const deleteVerb = (selection: DeleteSelection, deleting: boolean): string => {
	if (deleting) return "Deleting…";
	return selection.bulk ? "Delete all permanently" : "Delete permanently";
};

/**
 * Retained clones, split by what deleting them costs (WK-03): the ones the
 * controller finds clean today take a Reclaim with no dialog — nothing is
 * lost — and the header carries that count; the ones with local edits keep
 * Delete and its confirmation, folded under the plate where the scary verb
 * no longer leads. Every verb here is a glyph with its words on hover, and
 * the bulk delete wears red where the Done plate's reversible archive sits
 * (R4); the plate's count carries the number, so a lone group draws no
 * sub-header of its own. The kit has no trash glyph yet, so delete wears ✕.
 * A reclaim's refusals go to the page's banner (`onRefusals`).
 */
export function RetainedClones({ workers, login, now, dispatch, onRefusals }: {
	readonly workers: readonly WorkerSummary[];
	readonly login: string | null;
	readonly now: number;
	readonly dispatch: Dispatch;
	readonly onRefusals: (banner: string | null) => void;
}) {
	const [retainedOpen, setRetainedOpen] = useState(false);
	const [deleteSelection, setDeleteSelection] = useState<DeleteSelection | null>(null);
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const deleteBusy = useRef(false);
	const [deleting, setDeleting] = useState(false);
	const retainedClones = workers.filter(isKept);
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
		setDeleteError(null);
		setDeleteSelection({ workers: [...which].sort((a, b) => Date.parse(retainedAt(b)) - Date.parse(retainedAt(a))), bulk });
	};
	const deleteSelected = async () => {
		if (deleteBusy.current || deleteSelection === null) return;
		deleteBusy.current = true;
		setDeleting(true);
		setDeleteError(null);
		const refused = await refusalsOf(deleteSelection.workers, deleteCloneOf);
		setDeleteSelection(refused.length ? { ...deleteSelection, workers: refused.map((refusal) => refusal.item) } : null);
		setDeleteError(bannerOf(refused.map(namedReason)));
		deleteBusy.current = false;
		setDeleting(false);
	};
	if (retainedClones.length === 0) return null;
	return (
		<>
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
			{deleteSelection !== null ? <Confirm title={deleteSelection.bulk ? "Delete all clones with local edits?" : "Delete retained clone?"} verb={deleteVerb(deleteSelection, deleting)} danger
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
