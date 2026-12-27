import { isRecord, type SayId } from "../../../../packages/protocol/src/index";
import { unscreened } from "./unscreened";
import { NO_NOTICE } from "./hand-off";
import type { Held, ReadHeld, Unseen } from "./held";
import type { Delivery } from "./index";
import type { Transcript, TurnRow } from "./transcript";

export const SAYS_KEPT = 256;

export const identified = (
  item: Delivery,
): item is Delivery & { id: NonNullable<Delivery["id"]> } =>
  item.by.kind === "person" && item.id !== null;

export const UNCONFIRMED =
  "Delivery unconfirmed. The program may have acted on this message before Tend restarted. Check the result before sending it again.";

export const LOST_RECEIPT =
  "Delivery unconfirmed. The program may have acted before losing its reply. Check the result before sending this message again.";

export const warnsOf = (row: TurnRow, id: SayId) =>
  row.kind === "note" &&
  (row.words === UNCONFIRMED || row.words === LOST_RECEIPT) &&
  isRecord(row.detail) &&
  row.detail.deliveryUnconfirmed === id;

// No new held fields: previous readers reject an unknown field. A normal
// Stop clears unseen. While dispatch is in flight, pause the disk image and
// mark exactly the same personal ID both waiting and potentially delivered.
// The live owner still waits for the program's ordinary receipt.
export const dispatchFence = (
  held: Held,
  giving: readonly Delivery[],
): Held => {
  // Do not make extra copies of the screen in this temporary disk image.
  // The original words and file references are sufficient for recovery.
  const people = giving.flatMap(unscreened).filter(identified);
  if (!people.length) return held;
  const ids = new Set(people.map((w) => w.id));
  const rest = (w: Delivery) => !identified(w) || !ids.has(w.id);
  const unseen = held.unseen ?? { words: [], fyis: [], notice: NO_NOTICE };
  return {
    ...held,
    stopped: true,
    words: [...people, ...held.words.filter(rest)],
    unseen: { ...unseen, words: [...unseen.words.filter(rest), ...people] },
  };
};

export const withoutPeople = (unseen: Unseen): Unseen | null => {
  const words = unseen.words.filter((w) => !identified(w));
  return words.length ||
    unseen.fyis.length ||
    unseen.notice.words ||
    unseen.notice.handOff
    ? { ...unseen, words }
    : null;
};

// Reconstruct an uncertain submission, not an agent answer. A crash can
// split the recovery append itself, so leave the paused overlap on disk
// until every missing person row, warning and terminal edge has committed.
export async function recoverDispatch(
  held: Held,
  opened: boolean,
  transcript: () => Transcript,
  save: (snapshot: Held) => Promise<void>,
  said: (delivery: Delivery) => readonly TurnRow[],
  stopped: TurnRow,
  write?: (rows: readonly TurnRow[]) => Promise<void>,
): Promise<boolean> {
  const people = held.unseen?.words.filter(identified) ?? [];
  if (!people.length) return false;
  const queued = new Set(held.words.filter(identified).map((w) => w.id));
  const fenced = held.stopped && people.some((w) => queued.has(w.id));
  if (held.stopped && !fenced) return false;
  const log = transcript();
  const rows = await log.rows();
  const known = new Set(
    rows.flatMap((r) => (r.kind === "person" && r.id !== null ? [r.id] : [])),
  );
  // An already closed turn can have stale unseen data if a crash followed
  // its last transcript write. Leave that case to ordinary reconciliation.
  // Another message may have been steered while the first prompt
  // was still unseen. Do not fold either into a later fresh prompt.
  const pending = people.filter(
    (w) => (fenced && queued.has(w.id)) || opened || !known.has(w.id),
  );
  if (!pending.length) return false;
  if (!fenced || pending.some((w) => !queued.has(w.id)))
    await save(dispatchFence(held, pending));
  const missing: TurnRow[] = [];
  const ids = new Set<SayId>();
  for (const person of pending) {
    if (ids.has(person.id)) continue;
    ids.add(person.id);
    if (!known.has(person.id)) missing.push(...said(person));
    if (!rows.some((r) => warnsOf(r, person.id)))
      missing.push({
        kind: "note",
        words: write ? LOST_RECEIPT : UNCONFIRMED,
        detail: { deliveryUnconfirmed: person.id },
      });
  }
  const last = rows.at(-1);
  if (missing.length || last?.kind !== "turn" || last.edge !== "stopped") {
    if (write) await write([...missing, stopped]);
    else await log.append([...missing, stopped]);
  }
  const rest = (one: Delivery) => !identified(one) || !ids.has(one.id);
  const unseen = held.unseen;
  await save({
    ...held,
    stopped: true,
    words: held.words.filter(rest),
    unseen: unseen && withoutPeople(unseen),
    putBack: held.putBack && rest(held.putBack.words) ? held.putBack : null,
  });
  return true;
}

// An opening updates two files. The adapter has already taken the prompt.
// Reconcile the recorded identity, never infer whether an external effect ran.
export async function recoverOpening(
  before: Held,
  opened: boolean,
  transcript: () => Transcript,
  recorded?: () => Promise<ReadonlySet<string>>,
): Promise<Held> {
  if (before.stopped) return before;
  // Recovery needs standing IDs even if the interrupted turn has produced
  // more than the normal resend window of notes. Read only for candidates.
  const unseen = before.unseen;
  let words = before.words;
  if (opened && words.some(identified)) {
    // The transcript won the race. Restrict removal to the unfinished turn.
    const tail = await transcript().last(SAYS_KEPT);
    const rows =
      tail.length === SAYS_KEPT && !tail.some((r) => r.kind === "turn")
        ? await transcript().rows()
        : tail;
    const at = rows.reduce(
      (last, row, i) => (row.kind === "turn" ? i : last),
      -1,
    );
    if (at !== -1) {
      const taken = new Set(
        rows
          .slice(at + 1)
          .flatMap((r) => (r.kind === "person" && r.id !== null ? [r.id] : [])),
      );
      const kept = words.filter((w) => !identified(w) || !taken.has(w.id));
      if (kept.length !== words.length) words = kept;
    }
  }
  if (unseen && unseen.words.some(identified)) {
    // The held replacement won, or just the opening marker reached disk.
    // Restore missing people ahead of the remaining queue in original order.
    const seen = recorded
      ? await recorded()
      : new Set<string>(
          (await transcript().rows()).flatMap((r) =>
            r.kind === "person" && r.id !== null ? [r.id] : [],
          ),
        );
    const known = new Set(seen);
    for (const w of words) if (w.id !== null) known.add(w.id);
    const missing = unseen.words.filter((w) => {
      if (!identified(w) || known.has(w.id)) return false;
      known.add(w.id);
      return true;
    });
    const other = unseen.words.filter(
      (w) => !identified(w) || (opened && seen.has(w.id)),
    );
    if (other.length !== unseen.words.length) {
      const attached =
        (opened || missing.length) &&
        (unseen.fyis.length || unseen.notice.words || unseen.notice.handOff);
      return {
        ...before,
        words: [...missing, ...words],
        unseen: other.length || attached ? { ...unseen, words: other } : null,
      };
    }
  }
  return words === before.words ? before : { ...before, words };
}

// A missing opening after a stopped edge is presented as queued work.
// Keep its original on-disk evidence across metadata-only edits. In
// particular, writing an FYI must not turn it into an ambiguous old queue.
export type PendingHeld = ReadHeld & {
  readonly forStorage?: (next: Held) => Held;
};

export function pendingOpening(saved: Held, held: Held): PendingHeld {
  if (held.words.length <= saved.words.length) return { kind: "read", held };
  return {
    kind: "read",
    held,
    forStorage: (next) => {
      if (
        next.stopped ||
        next.unseen !== held.unseen ||
        next.words.length !== held.words.length ||
        next.words.some((word, index) => word !== held.words[index])
      )
        return next;
      return { ...next, words: saved.words, unseen: saved.unseen };
    },
  };
}
