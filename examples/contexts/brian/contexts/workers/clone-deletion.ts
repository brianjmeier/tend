import { messageOf } from "./lib/errors";

/** A confirmed batch belongs to the renderer, not the RetainedClones mount.
 * Its result remains visible when the person leaves and returns to Workers. */
export type CloneDeletionItem = {
	readonly slot: string;
	readonly goal: string;
	readonly status: "queued" | "deleting" | "deleted" | "failed";
	readonly error: string | null;
};

export type CloneDeletionSnapshot = {
	readonly items: readonly CloneDeletionItem[];
	readonly running: boolean;
};

type Dispatch = (action: string, input: object) => Promise<object>;

export class CloneDeletion {
	private current: CloneDeletionSnapshot | null = null;
	private readonly listeners = new Set<() => void>();
	private running: Promise<void> = Promise.resolve();

	readonly snapshot = (): CloneDeletionSnapshot | null => this.current;
	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	};

	private publish(snapshot: CloneDeletionSnapshot | null): void {
		this.current = snapshot;
		for (const listener of this.listeners) listener();
	}

	start(items: readonly Pick<CloneDeletionItem, "slot" | "goal">[], dispatch: Dispatch): boolean {
		if (items.length === 0 || this.current?.running || this.current?.items.some(item => item.status === "failed")) return false;
		const unique = [...new Map(items.map(item => [item.slot, item])).values()];
		this.publish({ items: unique.map(item => ({ ...item, status: "queued", error: null })), running: true });
		this.running = this.run(dispatch);
		return true;
	}

	retry(dispatch: Dispatch): boolean {
		if (this.current === null || this.current.running || !this.current.items.some(item => item.status === "failed")) return false;
		this.publish({
			items: this.current.items.map(item => item.status === "failed" ? { ...item, status: "queued", error: null } : item),
			running: true,
		});
		this.running = this.run(dispatch);
		return true;
	}

	dismiss(): boolean {
		if (this.current?.running) return false;
		this.publish(null);
		return true;
	}

	settled(): Promise<void> { return this.running; }

	private async run(dispatch: Dispatch): Promise<void> {
		for (const item of this.current?.items ?? []) {
			if (item.status !== "queued") continue;
			this.replace(item.slot, { status: "deleting", error: null });
			try {
				await dispatch("deleteClone", { workerId: item.slot, confirmDelete: true });
				this.replace(item.slot, { status: "deleted", error: null });
			} catch (error) {
				this.replace(item.slot, { status: "failed", error: messageOf(error) });
			}
		}
		if (this.current !== null) this.publish({ ...this.current, running: false });
	}

	private replace(slot: string, change: Pick<CloneDeletionItem, "status" | "error">): void {
		if (this.current === null) return;
		this.publish({ ...this.current, items: this.current.items.map(item => item.slot === slot ? { ...item, ...change } : item) });
	}
}

export const cloneDeletion = new CloneDeletion();
