import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";

import type {
  CallReply,
  Json,
  ProposedRow,
  GardenProposal,
} from "../../../../packages/protocol/src/index";
import {
  answerPlanOf,
  chose,
  editsKept,
  heldTo,
  mapDraft,
  NOTHING_CHOSEN,
  repliesOf,
  tookAside,
  wroteOwn,
  wroteUnder,
  type Aside,
  type Chosen,
} from "../../../../packages/view/src/asks";
import type {
  Act,
  Acts,
  AskQuestionView,
  AskView,
} from "../../../../packages/view/src/index";
import type { Stored } from "../stored/stored";
import { revisionOf, selectionsOver } from "./selections";
import { useSavedFirst } from "./saved-first";
import { useWaitEnds } from "./wait-ends";

export const glyphOf = (
  on: boolean,
  several: boolean,
  sends: boolean,
): "send" | "check" | "square" | "circle" => {
  if (on) return sends ? "send" : "check";
  return several ? "square" : "circle";
};

const sameQuestion = (one: AskQuestionView, other: AskQuestionView): boolean =>
  one.words === other.words && one.ownWords === other.ownWords;

const sameOptions = (one: AskQuestionView, other: AskQuestionView): boolean =>
  one.several === other.several &&
  JSON.stringify(one.settings) === JSON.stringify(other.settings) &&
  one.options.length === other.options.length &&
  one.options.every((option, at) => {
    const beside = other.options[at]!;
    return (
      option.label === beside.label && option.consequence === beside.consequence
    );
  });

const carriedFrom = (seen: AskView, ask: AskView, at: number): number => {
  const question = ask.questions[at]!;
  const before = seen.questions[at];
  if (before !== undefined && sameQuestion(before, question)) return at;
  const moved = seen.questions.findIndex((one) => sameQuestion(one, question));
  if (moved !== -1) return moved;
  const reworded =
    before !== undefined &&
    before.ownWords === question.ownWords &&
    !ask.questions.some((one) => sameQuestion(one, before));
  return reworded ? at : -1;
};

const carriedOver = (
  seen: AskView,
  ask: AskView,
  was: readonly Chosen[],
  at: number,
): Chosen => {
  const from = carriedFrom(seen, ask, at);
  const wasWhen = seen.questions[from]?.when;
  const when = ask.questions[at]?.when;
  if (wasWhen?.question !== when?.question || wasWhen?.option !== when?.option)
    return NOTHING_CHOSEN;
  const kept = from === -1 ? undefined : was[from];
  if (kept === undefined) return NOTHING_CHOSEN;
  const before = seen.questions[from]!;
  const question = ask.questions[at]!;
  const unchanged =
    ask.raisedBy === "tend" &&
    seen.why === ask.why &&
    sameQuestion(before, question) &&
    sameOptions(before, question);
  return {
    ...NOTHING_CHOSEN,
    ...(unchanged ? { picked: kept.picked, aside: kept.aside } : {}),
    words: kept.words,
    underOptions: kept.underOptions,
  };
};

export type Taken = Exclude<Aside, "none">;

export type Hold = (row: ProposedRow, value: Json) => void;

export type HeldFrame = "edge" | "boxed";

export type HeldDrawing = ComponentType<{
  readonly settings: GardenProposal;
  readonly chosen: Chosen;
  readonly onHold: Hold;
  readonly frame: HeldFrame;
}>;

type MapMode = "compact" | "expanded";

export type Answering = ReturnType<typeof answerPlanOf> & {
  readonly mode: MapMode;
  readonly setMode: (mode: MapMode) => void;
  readonly localOnly: boolean;
  readonly chosen: readonly Chosen[];
  /** What is chosen now was chosen on this copy of the card, not on another one or before it was drawn. */
  readonly chosenHere: boolean;
  /** Which questions another copy has answered since this one was drawn. This copy shows the choice and opens nothing for it. */
  readonly elsewhere: readonly boolean[];
  readonly acts: Acted;
  readonly pressed: string | null;
  readonly held: boolean;
  readonly sent: readonly CallReply[] | null;
  /** An answer is on its way or has arrived, and nothing has set it aside since. */
  readonly given: boolean;
  readonly editing: number;
  readonly edit: (at: number, advance?: boolean) => void;
  readonly confirmAnswer: (at: number) => void;
  readonly choose: (at: number, label: string, stay?: boolean) => void;
  readonly pick: (at: number, label: string) => void;
  readonly pickForAll: (label: string) => void;
  readonly answerWith: (at: number, label: string, words: string) => void;
  readonly write: (at: number, words: string) => void;
  readonly writeUnder: (at: number, label: string, words: string) => void;
  readonly chooseAside: (at: number, taken: Taken) => void;
  readonly writeOwn: (at: number, words: string) => void;
  readonly hold: (at: number, row: ProposedRow, value: Json) => void;
  readonly send: () => void;
  readonly clear: () => void;
  readonly asking: ReactNode;
};

/** Tells of each act on any copy of the card before it is drawn, and whether it was on this one. */
export type Acted = (told: (here: boolean) => void) => () => void;

type OneAct = { readonly copy: symbol; readonly chosen: readonly Chosen[] };

export type Draft = {
  readonly localOnly?: boolean;
  /** The last act on any copy of the card, and the last on each question by its key. */
  readonly last?: OneAct;
  readonly taken?: Readonly<Record<string, OneAct>>;
  readonly seen: AskView;
  readonly chosen: readonly Chosen[];
  readonly mode?: MapMode;
};

const localOnlyFor = (draft: Draft | null, view: AskView): boolean =>
  draft?.localOnly === true && revisionOf(draft.seen) === revisionOf(view);

// The one owner of what is picked and written on each question. Every copy of a card shows it, and only a person's own act writes it.
export type Drafts = {
  readonly follow: (view: AskView) => (() => void) | undefined;
  readonly get: (key: string) => Draft | null;
  readonly set: (key: string, draft: Draft) => void;
  readonly watch: (changed: () => void) => () => void;
};

export const draftsOf = (stored?: Stored): Drafts => {
  const kept = new Map<string, Draft>();
  const watchers = new Set<() => void>();
  const put = (key: string, draft: Draft) => {
    kept.set(key, draft);
    watchers.forEach((changed) => changed());
  };
  const selections = stored && selectionsOver(stored);
  return {
    get: (key) => kept.get(key) ?? null,
    follow: (view) => {
      const key = draftKey(view);
      return selections?.follow(view, (update) => {
        const latest = kept.get(key) ?? null;
        const before = chosenIn(latest, view);
        const localOnly = localOnlyFor(latest, view);
        const chosen = update(before, localOnly);
        if (chosen !== null && (chosen !== before || localOnly))
          put(key, { ...latest, localOnly: false, seen: view, chosen });
      });
    },
    set: (key, draft) => {
      const before = kept.get(key) ?? null;
      put(key, { ...draft, localOnly: localOnlyFor(before, draft.seen) });
      selections?.save(
        draft.seen,
        chosenIn(before, draft.seen),
        draft.chosen,
        (failed, merge) => {
          const latest = kept.get(key);
          if (!latest || revisionOf(latest.seen) !== revisionOf(draft.seen))
            return;
          const chosen = merge ? merge(latest.chosen) : latest.chosen;
          if (chosen !== latest.chosen || Boolean(latest.localOnly) !== failed)
            put(key, { ...latest, chosen, localOnly: failed });
        },
      );
    },
    watch: (changed) => {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
  };
};

export const draftKey = (view: AskView): string =>
  view.shared === undefined
    ? `${view.who.id}\u0000${view.key}`
    : `map\u0000${view.shared.key}`;

// A window's drafts, so leaving a card waiting and coming back finds it as it was. A secret stays with its own card.
export const KeptDrafts = createContext<Drafts | null>(null);

const isHidden = (ask: AskView): boolean =>
  ask.questions.some((question) => question.ownWords === "masked");

const chosenIn = (draft: Draft | null, ask: AskView): readonly Chosen[] => {
  if (draft === null) return ask.questions.map(() => NOTHING_CHOSEN);
  const { seen, chosen } = draft;
  if (ask.shared !== undefined) {
    // A new contributor can shift the question numbers. Keep notes only
    // with their original author's question at its original version.
    const previous = new Map(
      seen.questions.map((one, index) => [one.key, chosen[index]]),
    );
    return ask.questions.map(
      (question) => previous.get(question.key) ?? NOTHING_CHOSEN,
    );
  }
  return seen.version === ask.version
    ? chosen
    : ask.questions.map((question, at) => ({
        ...carriedOver(seen, ask, chosen, at),
        edits: editsKept(chosen, seen.questions, question),
      }));
};

export const draftedIn = (draft: Draft | null, view: AskView): boolean =>
  draft !== null &&
  chosenIn(draft, view).some(
    (one) =>
      one.picked.length > 0 ||
      one.aside !== "none" ||
      one.words !== "" ||
      Object.values(one.underOptions).some((words) => words !== ""),
  );

type Choosing = (next: (was: readonly Chosen[]) => readonly Chosen[]) => void;

const useDraft = (ask: AskView) => {
  const shared = useContext(KeptDrafts);
  const [own] = useState(() => draftsOf());
  const drafts = shared === null || isHidden(ask) ? own : shared;
  const key = draftKey(ask);
  const draft = useSyncExternalStore(drafts.watch, () => drafts.get(key));
  const revision = revisionOf(ask);
  useEffect(() => drafts.follow(ask), [drafts, key, revision]);
  const chosen = useMemo(() => chosenIn(draft, ask), [draft, key, revision]);
  const [copy] = useState(() => Symbol("copy"));
  const [before] = useState(() => draft?.taken);
  const setChosen: Choosing = (next) => {
    const latest = drafts.get(key);
    const was = chosenIn(latest, ask);
    const picks = next(was);
    const chosen = mapDraft(ask, picks);
    const last = { copy, chosen };
    const here = ask.questions.flatMap((question, at) =>
      picks[at] === was[at] ? [] : [[question.key, last]],
    );
    drafts.set(key, {
      seen: ask,
      mode: latest?.mode,
      chosen,
      last,
      taken: { ...latest?.taken, ...Object.fromEntries(here) },
    });
  };
  const setMode = (mode: MapMode) => {
    const latest = drafts.get(key) ?? { seen: ask, chosen };
    drafts.set(key, { ...latest, mode, last: { copy, chosen: latest.chosen } });
  };
  const acts: Acted = useCallback(
    (told) => {
      let seen = drafts.get(key)?.last;
      return drafts.watch(() => {
        const last = drafts.get(key)?.last;
        if (last === undefined || last === seen) return;
        seen = last;
        told(last.copy === copy);
      });
    },
    [drafts, key, copy],
  );
  return {
    chosen,
    chosenHere:
      draft?.last?.copy === copy && draft.last.chosen === draft.chosen,
    elsewhere: ask.questions.map((question) => {
      const taken = draft?.taken?.[question.key];
      return (
        taken !== undefined &&
        taken.copy !== copy &&
        taken !== before?.[question.key]
      );
    }),
    acts,
    setChosen,
    localOnly: localOnlyFor(draft, ask),
    mode: draft?.mode ?? ("compact" as const),
    setMode,
  };
};

export const forAllKey = (label: string): string => `all ${label}`;

export const useAnswering = (ask: AskView, act: Acts): Answering => {
  const latch = useRef<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [sent, setSent] = useState<readonly CallReply[] | null>(null);
  const [given, setGiven] = useState(false);
  const {
    chosen,
    chosenHere,
    elsewhere,
    acts,
    setChosen,
    mode,
    setMode,
    localOnly,
  } = useDraft(ask);
  const revision = revisionOf(ask);
  const [version, setVersion] = useState(revision);
  const latest = useRef(revision);
  latest.current = revision;
  const free = () => {
    latch.current = null;
    setPressed(null);
    setSent(null);
    setGiven(false);
  };
  if (version !== revision) {
    setVersion(revision);
    free();
  }
  useWaitEnds(ask.waitsFor, free);
  const saving = useSavedFirst(ask);
  const held = ask.waitsFor !== null;
  const plan = answerPlanOf(ask, chosen);
  const { replies } = plan;
  // Keep a typed note in place even as the diagram changes. A pick can
  // move on, and pressing a node always reopens that exact question.
  const [selected, setSelected] = useState<{
    key: string;
    advance: boolean;
  } | null>(null);
  const edit = (at: number, advance = false) => {
    const key = ask.questions[at]?.key;
    if (plan.branches !== null && key !== undefined)
      setSelected({ key, advance });
  };
  const selectedAt =
    selected === null
      ? -1
      : ask.questions.findIndex((one) => one.key === selected.key);
  const confirmAnswer = (at: number) => {
    if (!plan.reviews[at] || held || pressed !== null) return;
    setChosen((was) =>
      was.map((one, index) =>
        index === at ? { ...one, review: undefined } : one,
      ),
    );
    edit(at, true);
  };
  const editing =
    plan.states[selectedAt] === "open" &&
    (!selected?.advance || plan.next === 0)
      ? selectedAt
      : Math.max(0, plan.next - 1);
  const acting = (key: string, doing: Act, done: () => void) => {
    if (latch.current !== null || held) return;
    latch.current = key;
    setPressed(key);
    const sending = (sent: Act) => {
      setGiven(sent.kind === "answer");
      return Promise.resolve(act(sent)).then(done, free);
    };
    if (doing.kind !== "answer" || !saving.saves(doing.replies))
      return void sending(doing);
    saving
      .asks(doing.replies)
      .then(
        (replies) =>
          replies === null ? free() : sending({ ...doing, replies }),
        free,
      );
  };
  const choose = (at: number, label: string, stay = false) => {
    const question = ask.questions[at];
    if (question !== undefined) {
      edit(at, !stay && !question.several);
      setChosen((was) =>
        was.map((one, index) =>
          index === at ? chose(question, one, label) : one,
        ),
      );
    }
  };
  const sendReplies = (key: string, picked: readonly CallReply[] | null) => {
    if (picked !== null)
      acting(
        key,
        {
          kind: "answer",
          ask: ask.ask,
          version: ask.version,
          replies: picked,
          ...(ask.shared === undefined
            ? {}
            : { together: ask.shared.together }),
        },
        () => {
          if (latest.current === revision) setSent(picked);
        },
      );
  };
  const send = () => sendReplies("send", replies);
  const pickForAll = (label: string) =>
    sendReplies(
      forAllKey(label),
      repliesOf(
        ask,
        ask.questions.map((question, at) =>
          chose(question, chosen[at] ?? NOTHING_CHOSEN, label),
        ),
      ),
    );
  const sendPicked = (
    at: number,
    question: AskQuestionView,
    label: string,
    picking: (one: Chosen) => Chosen,
  ) => {
    const key =
      question.options.find((option) => option.label === label)?.key ?? label;
    sendReplies(
      key,
      repliesOf(
        ask,
        chosen.map((one, index) => (index === at ? picking(one) : one)),
      ),
    );
  };
  const pick = (at: number, label: string) => {
    const question = ask.questions[at];
    if (question === undefined) return;
    if (!ask.sendsOnPick) return choose(at, label);
    sendPicked(at, question, label, (one) => chose(question, one, label));
  };
  const answerWith = (at: number, label: string, words: string) => {
    const question = ask.questions[at];
    if (question !== undefined)
      sendPicked(at, question, label, (one) => wroteUnder(one, label, words));
  };
  const write = (at: number, words: string) =>
    setChosen((was) =>
      was.map((one, index) => (index === at ? { ...one, words } : one)),
    );
  const writeUnder = (at: number, label: string, words: string) => {
    edit(at);
    setChosen((was) =>
      was.map((one, index) =>
        index === at ? wroteUnder(one, label, words) : one,
      ),
    );
  };
  const chooseAside = (at: number, taken: Taken) => {
    edit(at, taken === "out");
    setChosen((was) =>
      was.map((one, index) => (index === at ? tookAside(one, taken) : one)),
    );
  };
  const writeOwn = (at: number, words: string) => {
    edit(at);
    setChosen((was) =>
      was.map((one, index) => (index === at ? wroteOwn(one, words) : one)),
    );
  };
  const hold = (at: number, row: ProposedRow, value: Json) =>
    setChosen((was) =>
      was.map((one, index) => (index === at ? heldTo(one, row, value) : one)),
    );
  const clear = () => acting("clear", ask.clear.act, () => {});
  return {
    chosen,
    chosenHere,
    elsewhere,
    acts,
    mode,
    setMode,
    pressed,
    held,
    ...plan,
    localOnly,
    editing,
    edit,
    confirmAnswer,
    sent,
    given,
    choose,
    pick,
    pickForAll,
    answerWith,
    write,
    writeUnder,
    chooseAside,
    writeOwn,
    hold,
    send,
    clear,
    asking: saving.asking,
  };
};
