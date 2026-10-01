import { useEffect, useMemo, useState } from "react";
import { Suggestion, type RegionProps } from "tend/kit";

import { CleanUpConfirm } from "./clean-up-confirm";
import type { WorkerRegion, WorkerSummary } from "./controller";
import { messageOf } from "./lib/errors";
import { workerTitle } from "./lib/worker-identity";
import type { WorkerDone } from "./view-model-rows";

/* ————— the offer a done word raises (storage cleanup, 2026-09-17) ————— */

/** How long the offer stands unattended: long enough to read a name and
 *  decide, short enough that an ignored one is gone before the next. */
const OFFER_TTL_MS = 12_000;
/** The done words the person let go of — by the x or by the clock — while they
 *  still stood: once per word, so a declined offer does not come back on
 *  the next draw or the next visit. A word that left the board is forgotten. */
const declined = new Set<string>();
type CleanupOffer = { readonly key: string; readonly sessionId: string; readonly name: string; readonly pr: number | null };

/** The done words standing on the board right now, newest first, each
 *  Worker named the way its row names it. */
const offersOf = (draw: WorkerRegion | null, sessions: ReadonlyMap<string, { readonly displayName: string }>): CleanupOffer[] => {
	const hasDoneWordOnBoard = (worker: WorkerSummary): worker is WorkerSummary & { done: WorkerDone; sessionId: string } =>
		worker.done !== undefined && worker.sessionId !== null && sessions.has(worker.sessionId);
	return (draw?.workers ?? [])
		.filter(hasDoneWordOnBoard)
		.sort((left, right) => Date.parse(right.done.at) - Date.parse(left.done.at))
		.map((worker) => ({ key: `${worker.slot}:${worker.done.at}`, sessionId: worker.sessionId, name: workerTitle(worker, sessions), pr: worker.done.pr }));
};

/** The one offer standing: the held one while its word still stands on the
 *  board, else the newest word the person has not let go of. */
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
export function CleanupOffers({ draw, sessions, dispatch, onRefusal }: { readonly draw: WorkerRegion | null; readonly sessions: ReadonlyMap<string, { readonly displayName: string }>; readonly dispatch: RegionProps["dispatch"]; readonly onRefusal: (message: string) => void }) {
	const standing = useMemo(() => offersOf(draw, sessions), [draw, sessions]);
	const [offer, setOffer] = useState<CleanupOffer | null>(null);
	const [confirming, setConfirming] = useState<CleanupOffer | null>(null);
	useEffect(() => {
		const keys = new Set(standing.map((each) => each.key));
		declined.forEach((key) => { if (!keys.has(key)) declined.delete(key); });
		setOffer((held) => nextOffer(held, standing));
	}, [standing]);
	const confirm = confirming === null ? null : (
		<CleanUpConfirm name={confirming.name} onCancel={() => setConfirming(null)} onConfirm={() => {
			setConfirming(null);
			void dispatch("cleanUp", { sessionId: confirming.sessionId, confirmed: true }).catch((error: unknown) => onRefusal(messageOf(error)));
		}} />
	);
	if (offer === null) return confirm;
	const letGo = () => {
		declined.add(offer.key);
		setOffer(null);
	};
	const cleanUp = () => setConfirming(offer);
	return (
		<>
		<Suggestion ttl={OFFER_TTL_MS} action={{ label: "Clean up", icon: "archive", onPress: cleanUp }} onDismiss={letGo}>
			{offer.name} is done{offer.pr === null ? "" : ` · PR #${offer.pr}`}. Clean up its session and clone?
		</Suggestion>
		{confirm}
		</>
	);
}
