import {
  canKeepChoices,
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
import type { Stored } from "../stored/stored";

type Picks = readonly Chosen[];
type Update = (before: Picks) => Picks;

// A shared diagram can be opened from any contributor's board. Its first
// member and ordered versions are the same from every entrance.
const address = (view: AskView) => {
  if (
    view.wants.kind !== "answer" ||
    view.sendsOnPick ||
    view.raisedBy !== "itself" ||
    !canKeepChoices(view.questions)
  )
    return null;
  const group = view.shared?.together;
  return {
    key: choiceKey(group?.[0]?.ask ?? view.ask),
    revision: choiceRevision(view.version, group),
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

const apply = (view: AskView, raw: unknown, before: Picks): Picks => {
  if (!validChoices(view.questions, raw)) return before;
  const next = [...before];
  let changed = false;
  for (const [i, q] of view.questions.entries()) {
    const selected = raw[i]!;
    const one = before[i]!;
    const picked = selected.map((n) => q.options[n]!.label);
    if (
      sameJson(picked, one.picked) ||
      one.words !== "" ||
      one.aside === "own" ||
      Object.values(one.underOptions).some(Boolean)
    )
      continue;
    if (picked.length === 0 && one.review?.restored) continue;
    next[i] = { ...one, picked, aside: "none", review: undefined };
    changed = true;
  }
  return changed ? mapDraft(view, next) : before;
};

export const selectionsOver = (stored: Stored) => {
  // Keep local gestures immediate, but write them in order. An earlier
  // echo must not undo a second pick while it is still on its way.
  const writes = new Map<string, Promise<unknown>>();
  return {
    follow(view: AskView, receive: (update: Update) => void) {
      const at = address(view);
      if (!at) return;
      return stored.follow(at.key, (read) => {
        if (read.kind !== "read" || writes.has(at.key)) return;
        const value = read.value;
        if (!isRecord(value) || value.revision !== at.revision) return;
        receive((before) => apply(view, value.picks, before));
      });
    },
    save(view: AskView, before: Picks, chosen: Picks) {
      const at = address(view);
      if (!at) return;
      const picks = marks(view, chosen);
      if (sameJson(picks, marks(view, before))) return;
      const value: Json = { revision: at.revision, picks };
      const write = () => stored.write(at.key, value);
      const pending = (writes.get(at.key) ?? Promise.resolve()).then(write);
      writes.set(at.key, pending);
      void pending.finally(() => {
        if (writes.get(at.key) === pending) writes.delete(at.key);
      });
    },
  };
};
