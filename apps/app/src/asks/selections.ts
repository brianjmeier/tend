import {
  choiceKey,
  choiceRevision,
  validChoices,
  isRecord,
  sameJson,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  answerPlanOf,
  mapDraft,
  type Chosen,
} from "../../../../packages/view/src/asks";
import type { AskView } from "../../../../packages/view/src/index";
import type { Stored, StoredRead } from "../stored/stored";

type Picks = readonly Chosen[];
type Indexes = readonly (readonly number[])[];
type Update = (before: Picks, localOnly: boolean) => Picks | null;

export const revisionOf = (view: AskView): number | string =>
  choiceRevision(view.version, view.shared?.together);

// A shared diagram can be opened from any contributor's board. Its first
// member and ordered versions are the same from every entrance.
const address = (view: AskView) => {
  if (!view.keepsPicks) return null;
  const group = view.shared?.together;
  return {
    key: choiceKey(group?.[0]?.ask ?? view.ask),
    revision: revisionOf(view),
  };
};

// Only option numbers travel. A note, a typed answer and the device's
// choice of compact or expanded layout never leave the window.
const marks = (view: AskView, chosen: Picks) => {
  const plan = answerPlanOf(view, chosen);
  return chosen.map((one, i) =>
    plan.states[i] !== "open" || plan.reviews[i] || one.aside !== "none"
      ? []
      : one.picked.map((label) =>
          view.questions[i]!.options.findIndex((o) => o.label === label),
        ),
  );
};

const apply = (view: AskView, raw: Indexes, before: Picks): Picks => {
  const { reviews } = answerPlanOf(view, before);
  const next = [...before];
  let changed = false;
  for (const [i, q] of view.questions.entries()) {
    const selected = raw[i]!;
    const one = before[i]!;
    const picked = selected.map((n) => q.options[n]!.label);
    if (
      one.review?.restored ||
      reviews[i] ||
      sameJson(picked, one.picked) ||
      one.words !== "" ||
      one.aside === "own" ||
      Object.values(one.underOptions).some(Boolean)
    )
      continue;
    next[i] = { ...one, picked, aside: "none", review: undefined };
    changed = true;
  }
  return changed ? mapDraft(view, next) : before;
};

export const selectionsOver = (stored: Stored) => {
  // Keep each question's starting value until this screen has confirmation.
  // The next gesture may need to reconcile several earlier unsaved edits.
  type Progress = {
    revision: number | string;
    saved?: Indexes;
    edits: Map<number, Set<string>>;
  };
  const cards = new Map<string, Progress>();
  const progressFor = (key: string, revision: number | string): Progress => {
    const current = cards.get(key);
    if (current?.revision === revision) return current;
    const fresh: Progress = { revision, edits: new Map() };
    cards.set(key, fresh);
    return fresh;
  };
  const confirmed = (card: Progress, picks: Indexes) => {
    card.saved = picks;
    card.edits.clear();
  };
  // Keep local gestures immediate, but write them in order. An earlier
  // echo must not undo a second pick while it is still on its way.
  const writes = new Map<
    string,
    { value: Json; done: Promise<string | null> }
  >();
  return {
    follow(view: AskView, receive: (update: Update) => void) {
      const at = address(view);
      if (!at) return;
      const card = progressFor(at.key, at.revision);
      const accept = (read: StoredRead) => {
        if (read.kind !== "read") return;
        const { value } = read;
        if (
          !isRecord(value) ||
          value.revision !== at.revision ||
          !validChoices(view.questions, value.picks)
        )
          return;
        const { picks } = value;
        receive((before, localOnly) => {
          // A late receipt can confirm our draft, never undo a failed edit.
          if (localOnly && !sameJson(marks(view, before), picks)) return null;
          const chosen = apply(view, picks, before);
          // If a local note or pending review kept a different choice,
          // an edit elsewhere cannot silently replace the remote one.
          if (sameJson(picks, marks(view, chosen))) confirmed(card, picks);
          return chosen;
        });
      };
      let latest = 0;
      const unsubscribe = stored.follow(at.key, (read) => {
        const n = ++latest;
        const pending = writes.get(at.key);
        if (!pending) return accept(read);
        if (read.kind !== "read" || sameJson(read.value, pending.value)) return;
        // A different screen may have written again before our own receipt
        // arrived. Read back only when the two updates crossed.
        void pending.done.then(async (problem) => {
          if (problem !== null) return;
          if (latest !== n || writes.has(at.key)) return;
          const now = await stored.read(at.key);
          if (latest === n && !writes.has(at.key)) accept(now);
        });
      });
      return () => {
        latest++;
        unsubscribe();
      };
    },
    save(
      view: AskView,
      before: Picks,
      chosen: Picks,
      local: (failed: boolean, merged?: (current: Picks) => Picks) => void,
    ) {
      const at = address(view);
      if (!at) return;
      const picks = marks(view, chosen);
      const initial = marks(view, before);
      if (sameJson(picks, initial)) return;
      const card = progressFor(at.key, at.revision);
      const value = { revision: at.revision, picks };
      let merged: Indexes | undefined;
      const attempt = async (next: Indexes, previous?: Indexes) => {
        const changed = { revision: at.revision, picks: next };
        const problem = await stored.write(
          at.key,
          previous ? { ...changed, previous } : changed,
        );
        if (problem === null) confirmed(card, next);
        return problem;
      };
      const reapply = (latest: Indexes) => {
        const next = [...latest];
        for (const [i, tried] of card.edits) {
          // The receipt may have been lost *after* another device changed
          // this very question. A retry cannot decide between two people.
          if (
            !tried.has(JSON.stringify(latest[i])) &&
            !sameJson(picks[i]!, latest[i]!)
          )
            return "A different choice was saved.";
          next[i] = picks[i]!;
        }
        // Never replay an edit onto an inactive branch or erase a private note.
        if (!sameJson(marks(view, apply(view, next, chosen)), next))
          return "The branch changed.";
        merged = next;
        return attempt(next, latest);
      };
      const write = async (prior?: string | null) => {
        initial.forEach((row, i) => {
          if (sameJson(row, picks[i]!)) return;
          // Any of these edits could have reached the daemon without
          // a receipt. Only remember option numbers until confirmation.
          const tried = card.edits.get(i) ?? new Set<string>();
          tried.add(JSON.stringify(row));
          card.edits.set(i, tried);
        });
        const previous = card.saved;
        // The preceding queued edit may have adopted changes that were
        // still in flight when this gesture happened.
        if (prior === null && previous && !sameJson(previous, initial))
          return reapply(previous);
        const problem = await attempt(picks, previous);
        if (problem === null) return null;

        // One read distinguishes a lost receipt from an edit on another screen.
        // Retry once with all of this screen’s unconfirmed edits.
        const read = await stored.read(at.key);
        if (read.kind !== "read") return problem;
        if (read.value === null) return previous ? attempt(picks) : problem;
        const current = read.value;
        if (
          !isRecord(current) ||
          current.revision !== at.revision ||
          !validChoices(view.questions, current.picks)
        )
          return problem;
        const latest = current.picks;
        if (sameJson(latest, picks)) {
          confirmed(card, picks);
          return null;
        }
        if (previous && sameJson(latest, previous)) return problem;
        return reapply(latest);
      };
      const ahead = writes.get(at.key);
      const done = ahead
        ? ahead.done.then(write)
        : Promise.resolve().then(() => write());
      writes.set(at.key, { value, done });
      void done.then((problem) => {
        if (writes.get(at.key)?.done !== done) return;
        writes.delete(at.key);
        const adopted = merged;
        local(
          problem !== null,
          problem === null && adopted
            ? (current) => apply(view, adopted, current)
            : undefined,
        );
      });
    },
  };
};
