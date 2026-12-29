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
import {
  becomes,
  stays,
  type Next,
  type Stored,
  type StoredRead,
} from "../stored/stored";

type Picks = readonly Chosen[];
type Indexes = readonly (readonly number[])[];
type Update = (before: Picks, localOnly: boolean) => Picks | null;

export const revisionOf = (view: AskView): number | string =>
  choiceRevision(view.version, view.shared?.together);

const address = (view: AskView) => {
  if (!view.keepsPicks) return null;
  const group = view.shared?.together;
  return {
    key: choiceKey(group?.[0]?.ask ?? view.ask),
    revision: revisionOf(view),
  };
};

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
  type Progress = {
    revision: number | string;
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
          if (localOnly && !sameJson(marks(view, before), picks)) return null;
          const chosen = apply(view, picks, before);
          if (sameJson(picks, marks(view, chosen))) card.edits.clear();
          return chosen;
        });
      };
      let latest = 0;
      const unsubscribe = stored.follow(at.key, (read) => {
        const n = ++latest;
        const pending = writes.get(at.key);
        if (!pending) return accept(read);
        if (read.kind !== "read" || sameJson(read.value, pending.value)) return;
        void pending.done.then(async (problem) => {
          if (problem !== null) return;
          if (latest !== n || writes.has(at.key)) return;
          const now = await stored.read(at.key, "once");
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
      const onto = (saved: Json | null): Next => {
        if (saved === null) return becomes(value);
        if (
          !isRecord(saved) ||
          saved.revision !== at.revision ||
          !validChoices(view.questions, saved.picks)
        )
          return stays("The question changed.");
        const latest = saved.picks;
        if (sameJson(latest, picks)) return stays(null);
        const next = [...latest];
        for (const [i, tried] of card.edits) {
          if (
            !tried.has(JSON.stringify(latest[i])) &&
            !sameJson(picks[i]!, latest[i]!)
          )
            return stays("A different choice was saved.");
          next[i] = picks[i]!;
        }
        if (!sameJson(marks(view, apply(view, next, chosen)), next))
          return stays("The branch changed.");
        merged = next;
        return becomes({ ...value, picks: next, previous: latest });
      };
      const write = async () => {
        initial.forEach((row, i) => {
          if (sameJson(row, picks[i]!)) return;
          const tried = card.edits.get(i) ?? new Set<string>();
          tried.add(JSON.stringify(row));
          card.edits.set(i, tried);
        });
        let tried: { readonly on: Json | null } | null = null;
        const problem = await stored.change(
          at.key,
          (saved) => {
            tried = { on: saved };
            return onto(saved);
          },
          "once",
        );
        const failed =
          problem === null || tried === null
            ? problem
            : await stored.change(
                at.key,
                (saved) =>
                  sameJson(saved, tried!.on) ? stays(problem) : onto(saved),
                "once",
              );
        if (failed === null) card.edits.clear();
        return failed;
      };
      const ahead = writes.get(at.key);
      const done = (ahead?.done ?? Promise.resolve()).then(write);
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
