import { useEffect, useSyncExternalStore } from "react";
import type { Row } from "./view";

type Entry = { row: Row; kind: "fix" | "review"; accepted?: boolean; error?: string };
const outcome = (row: Row) => JSON.stringify([row.question, row.draft]);
export function createPendingWork() {
  let snapshot: ReadonlyMap<number, Entry> = new Map();
  const listeners = new Set<() => void>();
  const publish = (next: ReadonlyMap<number, Entry>) => { snapshot = next; listeners.forEach((listener) => listener()); };
  return {
    snapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async run(row: Row, kind: Entry["kind"], dispatch: () => Promise<object>) {
      if (snapshot.has(row.number) && snapshot.get(row.number)?.error === undefined) return {};
      const entry: Entry = { row, kind };
      publish(new Map(snapshot).set(row.number, entry));
      try {
        const answer = await dispatch();
        if (snapshot.get(row.number) === entry) publish(new Map(snapshot).set(row.number, { ...entry, accepted: true }));
        return answer;
      } catch (error) {
        if (snapshot.get(row.number) === entry) publish(new Map(snapshot).set(row.number, { ...entry, error: `Could not start ${kind} for #${row.number}. ${error instanceof Error ? error.message : "The request failed. Check the connection and retry."}` }));
        throw error;
      }
    },
    observe(rows: readonly Row[]) {
      const next = new Map(snapshot);
      for (const [pr, entry] of snapshot) {
        const row = rows.find((candidate) => candidate.number === pr);
        if (row === undefined) { if (entry.accepted || entry.error !== undefined) next.delete(pr); continue; }
        const started = row.session?.running === true && (entry.row.session?.running !== true || row.session.startedAt !== entry.row.session.startedAt);
        const finished = entry.accepted && outcome(row) !== outcome(entry.row);
        if (started || finished || (row.actionError && row.actionError !== entry.row.actionError)) next.delete(pr);
      }
      if (next.size !== snapshot.size) publish(next);
    },
    project(rows: readonly Row[]): Row[] {
      return rows.map((row) => {
        const entry = snapshot.get(row.number);
        if (entry === undefined) return row.pending ? { ...row, plate: "working", press: null } : row;
        if (entry.error !== undefined) return { ...entry.row, pending: undefined, actionError: entry.error };
        return { ...row, plate: "working", pending: entry.kind, actionError: undefined, press: null, headline: `Pending ${entry.kind}`, headlineTone: "none" };
      });
    },
  };
}
const stores = new Map<string, ReturnType<typeof createPendingWork>>();
export function usePendingWork(identity: string, rows: readonly Row[], dispatch: (action: string, input: object) => Promise<object>) {
  let store = stores.get(identity);
  if (store === undefined) { store = createPendingWork(); stores.set(identity, store); }
  const owner = store;
  const snapshot = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  useEffect(() => { owner.observe(rows); }, [owner, rows, snapshot]);
  return {
    rows: owner.project(rows),
    dispatch: (action: string, input: object) => {
      const row = rows.find((candidate) => candidate.number === (input as { pr?: number }).pr);
      return row !== undefined && (action === "fix" || action === "review") && row.whyNot[action].length === 0 ? owner.run(row, action, () => dispatch(action, input)) : dispatch(action, input);
    },
  };
}
