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
type Update = (before: Picks) => Picks;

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

const apply = (
  view: AskView,
  raw: readonly (readonly number[])[],
  before: Picks,
): Picks => {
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
  // A missed update must never let this screen roll back another screen's
  // choices. Only a read or a successful write advances our saved copy.
  const saved = new Map<string, { revision: number | string; picks: Json }>();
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
        receive((before) => {
          const chosen = apply(view, picks, before);
          // If a local note or pending review kept a different choice,
          // an edit elsewhere cannot silently replace the remote one.
          if (sameJson(picks, marks(view, chosen)))
            saved.set(at.key, { revision: at.revision, picks });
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
      local: (failed: boolean) => void,
    ) {
      const at = address(view);
      if (!at) return;
      const picks = marks(view, chosen);
      if (sameJson(picks, marks(view, before))) return;
      const value = { revision: at.revision, picks };
      const write = async () => {
        const was = saved.get(at.key);
        const problem = await stored.write(
          at.key,
          was?.revision === at.revision
            ? { ...value, previous: was.picks }
            : value,
        );
        if (problem === null) saved.set(at.key, value);
        return problem;
      };
      const done = (writes.get(at.key)?.done ?? Promise.resolve()).then(write);
      writes.set(at.key, { value, done });
      void done.then((problem) => {
        if (writes.get(at.key)?.done !== done) return;
        writes.delete(at.key);
        local(problem !== null);
      });
    },
  };
};
