import {
  createContext,
  useContext,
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
  chose,
  editsKept,
  heldTo,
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

export type Answering = {
  readonly chosen: readonly Chosen[];
  readonly pressed: string | null;
  readonly held: boolean;
  readonly replies: readonly CallReply[] | null;
  readonly sent: readonly CallReply[] | null;
  /** An answer is on its way or has arrived, and nothing has set it aside since. */
  readonly given: boolean;
  readonly choose: (at: number, label: string) => void;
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

export type Draft = {
  readonly seen: AskView;
  readonly chosen: readonly Chosen[];
};

// The one owner of what is picked and written on each question. Every copy of a card shows it, and only a person's own act writes it.
export type Drafts = {
  readonly get: (key: string) => Draft | null;
  readonly set: (key: string, draft: Draft) => void;
  readonly watch: (changed: () => void) => () => void;
};

export const draftsOf = (): Drafts => {
  const kept = new Map<string, Draft>();
  const watchers = new Set<() => void>();
  return {
    get: (key) => kept.get(key) ?? null,
    set: (key, draft) => {
      kept.set(key, draft);
      watchers.forEach((changed) => changed());
    },
    watch: (changed) => {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
  };
};

export const draftKey = (view: AskView): string =>
  `${view.who.id}\u0000${view.key}`;

// A window's drafts, so leaving a card waiting and coming back finds it as it was. A secret stays with its own card.
export const KeptDrafts = createContext<Drafts | null>(null);

const isHidden = (ask: AskView): boolean =>
  ask.questions.some((question) => question.ownWords === "masked");

const chosenIn = (draft: Draft | null, ask: AskView): readonly Chosen[] => {
  if (draft === null) return ask.questions.map(() => NOTHING_CHOSEN);
  const { seen, chosen } = draft;
  return seen.version === ask.version
    ? chosen
    : ask.questions.map((question, at) => ({
        ...carriedOver(seen, ask, chosen, at),
        edits: editsKept(chosen, seen.questions, question),
      }));
};

type Choosing = (next: (was: readonly Chosen[]) => readonly Chosen[]) => void;

const useDraft = (ask: AskView): readonly [readonly Chosen[], Choosing] => {
  const shared = useContext(KeptDrafts);
  const [own] = useState(draftsOf);
  const drafts = shared === null || isHidden(ask) ? own : shared;
  const key = draftKey(ask);
  const draft = useSyncExternalStore(drafts.watch, () => drafts.get(key));
  const chosen = useMemo(() => chosenIn(draft, ask), [draft, key, ask.version]);
  const choose: Choosing = (next) =>
    drafts.set(key, {
      seen: ask,
      chosen: next(chosenIn(drafts.get(key), ask)),
    });
  return [chosen, choose];
};

export const forAllKey = (label: string): string => `all ${label}`;

export const useAnswering = (ask: AskView, act: Acts): Answering => {
  const latch = useRef<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [sent, setSent] = useState<readonly CallReply[] | null>(null);
  const [given, setGiven] = useState(false);
  const [chosen, setChosen] = useDraft(ask);
  const [version, setVersion] = useState(ask.version);
  const free = () => {
    latch.current = null;
    setPressed(null);
    setSent(null);
    setGiven(false);
  };
  if (version !== ask.version) {
    setVersion(ask.version);
    free();
  }
  useWaitEnds(ask.waitsFor, free);
  const saving = useSavedFirst(ask);
  const held = ask.waitsFor !== null;
  const replies = repliesOf(ask, chosen);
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
  const choose = (at: number, label: string) => {
    const question = ask.questions[at];
    if (question !== undefined)
      setChosen((was) =>
        was.map((one, index) =>
          index === at ? chose(question, one, label) : one,
        ),
      );
  };
  const sendReplies = (key: string, picked: readonly CallReply[] | null) => {
    if (picked !== null)
      acting(
        key,
        { kind: "answer", ask: ask.ask, version: ask.version, replies: picked },
        () => setSent(picked),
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
  const writeUnder = (at: number, label: string, words: string) =>
    setChosen((was) =>
      was.map((one, index) =>
        index === at ? wroteUnder(one, label, words) : one,
      ),
    );
  const chooseAside = (at: number, taken: Taken) =>
    setChosen((was) =>
      was.map((one, index) => (index === at ? tookAside(one, taken) : one)),
    );
  const writeOwn = (at: number, words: string) =>
    setChosen((was) =>
      was.map((one, index) => (index === at ? wroteOwn(one, words) : one)),
    );
  const hold = (at: number, row: ProposedRow, value: Json) =>
    setChosen((was) =>
      was.map((one, index) => (index === at ? heldTo(one, row, value) : one)),
    );
  const clear = () => acting("clear", ask.clear.act, () => {});
  return {
    chosen,
    pressed,
    held,
    replies,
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
