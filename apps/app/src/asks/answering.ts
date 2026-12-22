import { useRef, useState, type ComponentType, type ReactNode } from "react";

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
  wroteAside,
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
  return kept === undefined
    ? NOTHING_CHOSEN
    : {
        ...NOTHING_CHOSEN,
        words: kept.words,
        skipWords: kept.skipWords,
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
  readonly choose: (at: number, label: string) => void;
  readonly pick: (at: number, label: string) => void;
  readonly answerWith: (at: number, label: string, words: string) => void;
  readonly write: (at: number, words: string) => void;
  readonly writeUnder: (at: number, label: string, words: string) => void;
  readonly chooseAside: (at: number, taken: Taken) => void;
  readonly aside: (at: number, taken: Taken) => void;
  readonly writeAside: (at: number, taken: Taken, words: string) => void;
  readonly hold: (at: number, row: ProposedRow, value: Json) => void;
  readonly send: () => void;
  readonly clear: () => void;
  readonly asking: ReactNode;
};

export type Draft = {
  readonly seen: AskView;
  readonly chosen: readonly Chosen[];
};

export const useAnswering = (ask: AskView, act: Acts): Answering =>
  useDraftAnswering(ask, act, null);

export const useDraftAnswering = (
  ask: AskView,
  act: Acts,
  start: Draft | null,
): Answering => {
  const latch = useRef<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [sent, setSent] = useState<readonly CallReply[] | null>(null);
  const [chosen, setChosen] = useState<readonly Chosen[]>(
    () => start?.chosen ?? ask.questions.map(() => NOTHING_CHOSEN),
  );
  const [seen, setSeen] = useState<AskView>(() => start?.seen ?? ask);
  const free = () => {
    latch.current = null;
    setPressed(null);
    setSent(null);
  };
  if (seen.version !== ask.version) {
    setSeen(ask);
    setChosen((was) =>
      ask.questions.map((question, at) => ({
        ...carriedOver(seen, ask, was, at),
        edits: editsKept(was, seen.questions, question),
      })),
    );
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
    const sending = (sent: Act) => Promise.resolve(act(sent)).then(done, free);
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
  const send = () => {
    if (replies !== null)
      acting(
        "send",
        { kind: "answer", ask: ask.ask, version: ask.version, replies },
        () => setSent(replies),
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
  const sendPicked = (
    at: number,
    question: AskQuestionView,
    label: string,
    picking: (one: Chosen) => Chosen,
  ) => {
    const key =
      question.options.find((option) => option.label === label)?.key ?? label;
    const picked = repliesOf(
      ask,
      chosen.map((one, index) => (index === at ? picking(one) : one)),
    );
    if (picked !== null)
      acting(
        key,
        { kind: "answer", ask: ask.ask, version: ask.version, replies: picked },
        () => setSent(picked),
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
  const chooseAside = (at: number, taken: Taken) => {
    const next = chosen.map((one, index) =>
      index === at ? tookAside(one, taken) : one,
    );
    setChosen(next);
    return next;
  };
  const aside = (at: number, taken: Taken) => {
    const skipped = repliesOf(ask, chooseAside(at, taken));
    if (ask.sendsOnPick && taken === "skip" && skipped !== null)
      acting(
        taken,
        {
          kind: "answer",
          ask: ask.ask,
          version: ask.version,
          replies: skipped,
        },
        () => setSent(skipped),
      );
  };
  const writeAside = (at: number, taken: Taken, words: string) =>
    setChosen((was) =>
      was.map((one, index) =>
        index === at ? wroteAside(one, taken, words) : one,
      ),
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
    choose,
    pick,
    answerWith,
    write,
    writeUnder,
    chooseAside,
    aside,
    writeAside,
    hold,
    send,
    clear,
    asking: saving.asking,
  };
};
