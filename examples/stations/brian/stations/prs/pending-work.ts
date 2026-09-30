import { useEffect, useSyncExternalStore } from "react";
import type { Row } from "./view";

type Entry = { row: Row; kind: "fix" | "review"; accepted?: boolean; error?: string };
const outcome = (row: Row) => JSON.stringify([row.question, row.draft]);
/** The entry has done its work: the row it stood for is gone and it had its answer, or the worker started, the outcome moved, or the row now carries its own refusal. */
const isSettled = (entry: Entry, row: Row | undefined): boolean => {
  if (row === undefined) return entry.accepted === true || entry.error !== undefined;
  const started = row.session?.running === true && (entry.row.session?.running !== true || row.session.startedAt !== entry.row.session.startedAt);
  const finished = entry.accepted === true && outcome(row) !== outcome(entry.row);
  const refused = Boolean(row.actionError) && row.actionError !== entry.row.actionError;
  return started || finished || refused;
};
/** Fix and Review are launched through the pending store only where the lane would take the press; any other press goes straight through. */
const launchOf = (row: Row | undefined, action: string): { row: Row; kind: Entry["kind"] } | null =>
  row !== undefined && (action === "fix" || action === "review") && row.whyNot[action].length === 0 ? { row, kind: action } : null;
/* The Draft switch is optimistic (PR lane density, 2026-09-14): it flips on the press, GitHub answers behind it, and a refusal flips it back — the failure lands beside the row as any verb's does. */
type Flips = ReadonlyMap<number, boolean>;
export function createPendingWork() {
  let snapshot: ReadonlyMap<number, Entry> = new Map();
  let flips: Flips = new Map();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  const publish = (next: ReadonlyMap<number, Entry>) => { snapshot = next; notify(); };
  const publishFlips = (next: Flips) => { flips = next; notify(); };
  return {
    snapshot: () => snapshot,
    flips: () => flips,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async flipDraft(pr: number, draft: boolean, dispatch: () => Promise<object>) {
      publishFlips(new Map(flips).set(pr, draft));
      try {
        return await dispatch();
      } catch (error) {
        if (flips.get(pr) === draft) { const next = new Map(flips); next.delete(pr); publishFlips(next); }
        throw error;
      }
    },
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
      const byNumber = new Map(rows.map((row) => [row.number, row]));
      const settled: Flips = new Map([...flips].filter(([pr, draft]) => byNumber.get(pr)?.isDraft !== draft));
      if (settled.size !== flips.size) publishFlips(settled);
      const next = new Map([...snapshot].filter(([pr, entry]) => !isSettled(entry, byNumber.get(pr))));
      if (next.size !== snapshot.size) publish(next);
    },
    project(rows: readonly Row[]): Row[] {
      return rows.map((bare) => {
        const flip = flips.get(bare.number);
        const row = flip === undefined ? bare : { ...bare, isDraft: flip };
        const entry = snapshot.get(row.number);
        if (entry === undefined) return row.pending ? { ...row, plate: "working", press: null } : row;
        if (entry.error !== undefined) return { ...entry.row, pending: null, actionError: entry.error };
        return { ...row, plate: "working", pending: entry.kind, actionError: null, press: null, headline: `Pending ${entry.kind}`, headlineTone: "none" };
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
  const flips = useSyncExternalStore(owner.subscribe, owner.flips, owner.flips);
  useEffect(() => { owner.observe(rows); }, [owner, rows, snapshot, flips]);
  return {
    rows: owner.project(rows),
    dispatch: (action: string, input: object) => {
      const row = rows.find((candidate) => candidate.number === (input as { pr?: number }).pr);
      if (action === "set-draft" && row !== undefined) return owner.flipDraft(row.number, (input as { draft: boolean }).draft, () => dispatch(action, input));
      const launch = launchOf(row, action);
      if (launch !== null) return owner.run(launch.row, launch.kind, () => dispatch(action, input));
      return dispatch(action, input);
    },
  };
}
