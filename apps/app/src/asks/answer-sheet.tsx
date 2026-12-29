import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import {
  isSignIn,
  type CallId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  mapDraft,
  NOTHING_CHOSEN,
  wroteOwn,
  wordsUnder,
  type Chosen,
} from "../../../../packages/view/src/asks";
import type {
  AskOptionView,
  AskQuestionView,
  AskView,
  Data,
} from "../../../../packages/view/src/index";
import { askIn, stepIn, type Live } from "../descriptions/live";
import { Sprite } from "../face/sprite";
import { FIELD } from "../kit/field";
import { GlyphPress } from "../kit/glyph-press";
import { cx, Icon, type IconName } from "../kit/icons";
import { MenuButton, type MenuItem } from "../kit/menu";
import { PressButton } from "../kit/press-button";
import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import { choiceClass, FOCUS_RING, labelledPress } from "../kit/primitives";
import { focusKept, useCover } from "../kit/use-overlay-focus";
import {
  COMMIT_SHORTCUTS,
  isCommit,
  isEditable,
  TEND_ACTION,
} from "../shell/keys";
import { entersAt } from "./keys";
import { ForAllPresses, WaitsForLink } from "./call-parts";
import {
  glyphOf,
  draftedIn,
  draftKey,
  draftsOf,
  KeptDrafts,
  useAnswering,
  type Answering,
  type Draft,
  type Drafts,
} from "./answering";
import { useClearOne } from "./clear-all";
import { LEAVE_OUT, OWN_ANSWER, useAnswerField } from "./question-words";
import { Opens, Questions } from "./question-map";
import { Skipping, SkipPress } from "./skip";
import { AskWhy } from "./why";
import { AskContent, hasContent } from "./ask-content";
import type { Stored } from "../stored/stored";
import { useTimers } from "../kit/timers";
import { RefusedCall } from "../outcome";
import { useOnTablet } from "../screen/on-screen";

// It opens on the question itself, never on what answers it.
export const ANSWER_FOCUS = "[data-answering]";

const WORDS = {
  own: OWN_ANSWER,
  note: "Add a note",
  out: LEAVE_OUT,
  ownField: "Your answer",
  noteField: "Your note",
  several: "Pick any that apply.",
  clear: "Clear",
  open: "Open",
} as const;

export const answersHere = (data: Data, view: AskView): boolean => {
  const ask = data.asks.find((one) => one.id === view.key);
  if (ask === undefined || ask.wants.kind !== "answer" || isSignIn(ask))
    return false;
  return (
    view.questions.length > 0 &&
    view.questions.every(
      (question) =>
        question.settings === null && question.ownWords !== "masked",
    )
  );
};

function Option({
  question,
  option,
  on,
  onChoose,
}: {
  readonly question: AskQuestionView;
  readonly option: AskOptionView;
  readonly on: boolean;
  readonly onChoose: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role={question.several ? "checkbox" : "radio"}
      aria-checked={on}
      aria-labelledby={`${id}-name`}
      aria-describedby={
        option.consequence === "" && option.opens === undefined
          ? undefined
          : `${id}-leads`
      }
      data-option={option.key}
      className={cx(
        choiceClass(on),
        "flex min-h-11 w-full items-center gap-3 px-4 py-3",
      )}
      onClick={onChoose}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={`${id}-name`} className="text-ui font-semibold">
          {option.label}
        </span>
        <span
          id={`${id}-leads`}
          className="flex flex-col gap-0.5 text-meta text-muted empty:hidden"
        >
          {option.consequence}
          {option.opens === undefined ? null : (
            <Opens id={`${id}-opens`} words={option.opens} />
          )}
        </span>
      </span>
      <Icon name={glyphOf(on, question.several, false)} size={18} />
    </button>
  );
}

function Aside({
  glyph,
  word,
  on,
  disabled,
  onPress,
}: {
  readonly glyph: IconName;
  readonly word: string;
  readonly on: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      className={cx(labelledPress("ghost"), "min-h-11 text-accent-text")}
      onClick={onPress}
    >
      <Icon name={glyph} size={16} />
      {word}
    </button>
  );
}

function Field({
  ref,
  label,
  words,
  opened,
  onWrite,
  onCommit,
}: {
  readonly ref: RefObject<HTMLTextAreaElement | null> | null;
  readonly label: string;
  readonly words: string;
  readonly opened: boolean;
  readonly onWrite: (words: string) => void;
  readonly onCommit: () => void;
}) {
  return (
    <textarea
      ref={ref}
      rows={2}
      aria-label={label}
      placeholder={label}
      autoComplete="off"
      autoFocus={opened}
      className={cx(
        FIELD,
        "h-auto min-h-11 w-full resize-none py-2 field-sizing-content",
      )}
      value={words}
      onChange={(event) => onWrite(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (!isCommit(event.nativeEvent)) return;
        event.preventDefault();
        onCommit();
      }}
    />
  );
}

type Writing = "none" | "own" | "note";

const writingOf = (
  question: AskQuestionView,
  chosen: Chosen,
  asked: Writing,
): Writing => {
  if (
    chosen.aside === "own" ||
    (question.options.length === 0 && question.ownWords !== "none")
  )
    return "own";
  if (
    question.asides === "none" &&
    question.ownWords !== "none" &&
    question.ownWords !== "each option" &&
    chosen.words !== ""
  )
    return "own";
  if (chosen.aside === "out") return "none";
  if (chosen.picked.some((label) => wordsUnder(chosen, label) !== ""))
    return "note";
  return asked;
};

function Question({
  at,
  view,
  question,
  chosen,
  held,
  answering,
}: {
  readonly at: number;
  readonly view: AskView;
  readonly question: AskQuestionView;
  readonly chosen: Chosen;
  readonly held: boolean;
  readonly answering: Answering;
}) {
  const [asked, setAsked] = useState<Writing>("none");
  const writing = writingOf(question, chosen, asked);
  const field = useAnswerField();
  const withNotes = chosen.picked.filter(
    (label) => wordsUnder(chosen, label) !== "",
  );
  const labels = withNotes.length === 0 ? chosen.picked.slice(0, 1) : withNotes;
  const ownable =
    question.asides !== "none" ||
    (question.ownWords !== "none" && question.ownWords !== "each option");
  const notable =
    question.ownWords === "each option" && chosen.picked.length > 0;
  const own = () => {
    field.request();
    if (question.asides !== "none") answering.chooseAside(at, "own");
    setAsked("own");
  };
  const writeOwn = (words: string) =>
    question.asides === "none"
      ? answering.write(at, words)
      : answering.writeOwn(at, words);
  const choose = (option: AskOptionView) => {
    if (question.asides === "none" && chosen.words !== "")
      answering.write(at, "");
    answering.choose(at, option.label);
    setAsked("none");
  };
  return (
    <fieldset
      data-question={at}
      disabled={held}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      {view.questions.length > 1 || question.words !== view.title ? (
        <p className="m-0 whitespace-pre-wrap text-ui font-medium text-ink wrap-anywhere">
          {question.words}
        </p>
      ) : null}
      {question.several ? (
        <p className="m-0 text-meta text-muted">{WORDS.several}</p>
      ) : null}
      {question.options.length === 0 ? null : (
        <div
          role={question.several ? "group" : "radiogroup"}
          aria-label={question.words}
          className="flex min-w-0 flex-col gap-2"
        >
          {question.options.map((option) => (
            <Option
              key={option.key}
              question={question}
              option={option}
              on={
                chosen.picked.includes(option.label) && chosen.aside === "none"
              }
              onChoose={() => choose(option)}
            />
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap gap-x-3">
        {ownable && question.options.length > 0 ? (
          <Aside
            glyph="pencil"
            word={WORDS.own}
            on={writing === "own"}
            disabled={held}
            onPress={own}
          />
        ) : null}
        {notable && writing !== "note" ? (
          <Aside
            glyph="plus"
            word={WORDS.note}
            on={false}
            disabled={held}
            onPress={() => setAsked("note")}
          />
        ) : null}
        {view.questions.length === 1 || question.asides === "none" ? null : (
          <Aside
            glyph="minus"
            word={WORDS.out}
            on={chosen.aside === "out"}
            disabled={held}
            onPress={() => {
              answering.chooseAside(at, "out");
              setAsked("none");
            }}
          />
        )}
      </div>
      {writing === "own" ? (
        <Field
          label={`${WORDS.ownField}: ${question.words}`}
          words={chosen.words}
          ref={field.ref}
          opened={false}
          onWrite={writeOwn}
          onCommit={answering.send}
        />
      ) : null}
      {writing === "note" && chosen.aside === "none" && notable
        ? labels.map((label) => (
            <Field
              key={label}
              label={`${WORDS.noteField} on ${label}`}
              words={wordsUnder(chosen, label)}
              ref={null}
              opened={asked === "note" || answering.chosenHere}
              onWrite={(words) => answering.writeUnder(at, label, words)}
              onCommit={answering.send}
            />
          ))
        : null}
    </fieldset>
  );
}

const toFirstOption = entersAt(
  (answer) =>
    answer.querySelector<HTMLElement>(
      '[data-option][aria-checked="true"]:not(:disabled)',
    ) ?? answer.querySelector<HTMLElement>("[data-option]:not(:disabled)"),
);

const isLetter = (event: KeyboardEvent<HTMLElement>, letter: string): boolean =>
  event.key.toLowerCase() === letter &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey &&
  !event.shiftKey &&
  !event.nativeEvent.isComposing &&
  event.target instanceof Element &&
  event.currentTarget.contains(event.target) &&
  event.target.closest('[role="menu"], [role="alertdialog"]') === null &&
  !isEditable(event.target);

// Long enough for a second tap meant for the question before.
const SETTLES_MS = 500;

type Lost = {
  readonly kind: "refused" | "no reply";
  readonly words: string;
};

/** Why an answer cannot be sent yet: one is on its way already, or the question came up by itself under a finger just now. */
type NotYet = "on its way" | "just up" | null;

type AnswerProps = {
  readonly view: AskView;
  readonly notYet: NotYet;
  readonly lost: Lost | null;
  readonly act: Live["act"];
  readonly onHeld: (held: boolean) => void;
  readonly onGiven: (view: AskView, given: boolean) => void;
  readonly onClose: () => void;
  readonly onNext: (() => void) | null;
};

function Answer({
  view,
  notYet,
  lost,
  act,
  onHeld,
  onGiven,
  onClose,
  onNext,
}: AnswerProps) {
  const heading = useId();
  const kept = useAnswering(view, act);
  const { chosen, pressed, held, replies, sent, clear } = kept;
  const send = notYet === null ? kept.send : () => {};
  const answering = { ...kept, send };
  const given = kept.given || notYet === "on its way";
  const clearing = useClearOne(view.clear, clear);
  useEffect(() => onHeld(held || pressed !== null), [held, pressed]);
  useEffect(() => () => onHeld(false), []);
  useLayoutEffect(() => onGiven(view, given), [given]);
  const skips = useContext(Skipping);
  const section = useRef<HTMLElement | null>(null);
  useEffect(() => focusKept(section.current), []);
  const busy = (pressed !== null && !held) || notYet === "on its way";
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    const skipping = skips !== null && isLetter(event, "s");
    if (!skipping && !isLetter(event, "t")) return toFirstOption(event);
    event.preventDefault();
    if (event.repeat) return;
    if (skipping) {
      event.currentTarget.focus();
      return skips(view.key);
    }
    if (onNext !== null && !held && !busy) return onNext();
    event.currentTarget.focus();
  };
  const items: readonly MenuItem[] = [
    {
      kind: "glyph",
      icon: "external",
      label: `${WORDS.open} ${view.who.name}`,
      onSelect: () => {
        onClose();
        void act(stepIn(view.open.tendy));
      },
    },
  ];
  return (
    <section
      ref={section}
      aria-labelledby={heading}
      data-answering={view.key}
      tabIndex={-1}
      className="flex max-h-full min-h-0 w-full min-w-0 flex-col focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2"
      onKeyDown={keyed}
    >
      <header className="flex min-w-0 items-center gap-3 border-b border-line px-4 py-3">
        <Sprite
          palette={view.who.palette}
          size="asker"
          pose="attentive"
          ahead={null}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-ui font-semibold text-ink wrap-anywhere">
            {view.who.name}
          </span>
          <span className="text-meta text-muted wrap-anywhere">{`${view.who.garden} · ${view.at}`}</span>
        </span>
        <MenuButton
          label={`More for ${view.who.name}`}
          width={244}
          disabled={held || busy}
          items={items}
        />
        <GlyphPress
          glyph="inbox"
          look="action"
          words={TEND_ACTION}
          keys={null}
          current={false}
          disabled={onNext === null || held || busy}
          onPress={() => onNext?.()}
        />
        <GlyphPress
          glyph="x"
          look="action"
          words="Close"
          keys={null}
          current={false}
          disabled={false}
          onPress={onClose}
        />
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-4">
        {hasContent(view) ? (
          <AskContent view={view} why={view.why} act={act} heading={heading} />
        ) : (
          <>
            <h2
              id={heading}
              className="m-0 text-page-heading font-semibold text-ink wrap-anywhere"
            >
              {view.title}
            </h2>
            {view.why === null || view.why === view.title ? null : (
              <AskWhy
                why={view.why}
                drawn={view.wordsDrawn === "commands" ? "commands" : "plain"}
                className={cx(
                  "whitespace-pre-wrap text-ui text-muted wrap-anywhere",
                  // Its lines give way to the answers here.
                  view.wordsDrawn === "commands" && "contents",
                )}
              />
            )}
          </>
        )}
        <Questions view={view} answering={answering}>
          {(question, at) => (
            <Question
              key={question.key}
              at={at}
              view={view}
              question={question}
              chosen={chosen[at] ?? NOTHING_CHOSEN}
              held={held || busy}
              answering={answering}
            />
          )}
        </Questions>
      </div>
      <footer className="flex min-w-0 flex-col gap-2 border-t border-line px-4 pt-3 pb-[max(var(--safe-area-inset-bottom,0px),12px)]">
        <WaitsForLink view={view} />
        {lost === null ? null : (
          <p
            role="alert"
            tabIndex={0}
            className={cx(
              "m-0 max-h-[20dvh] overflow-y-auto overscroll-contain text-meta wrap-anywhere",
              lost.kind === "refused" ? "text-red" : "text-ink",
              FOCUS_RING,
            )}
          >
            {lost.words}
          </p>
        )}
        {sent !== null && !held ? (
          <p role="status" className="m-0 text-meta text-green">
            {view.shared === undefined
              ? `Answered ${view.who.name}.`
              : "Map answered."}
          </p>
        ) : null}
        <button
          type="button"
          aria-busy={busy || undefined}
          aria-keyshortcuts={COMMIT_SHORTCUTS}
          disabled={
            replies === null ||
            held ||
            pressed !== null ||
            sent !== null ||
            notYet !== null
          }
          className={cx(
            labelledPress("primary"),
            "min-h-11 w-full justify-center",
          )}
          onClick={send}
        >
          <Icon name="send" size={16} />
          {answering.branches !== null && answering.left > 0
            ? `Answer · ${answering.left} left`
            : view.shared === undefined
              ? `Answer ${view.who.name}`
              : "Answer map"}
        </button>
        <div className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
          <ForAllPresses
            view={view}
            answering={{ ...answering, held: held || notYet !== null }}
          />
          <SkipPress call={view.key} />
          <PressButton
            look="ghost"
            glyph="x"
            word={WORDS.clear}
            title={view.clear.says}
            aria-label={view.clear.says}
            disabled={held || busy || notYet !== null}
            onPress={clearing.press}
          />
        </div>
        {clearing.confirm}
        {answering.asking}
      </footer>
    </section>
  );
}

function Sheet({
  children,
  onClose,
}: {
  readonly children: ReactNode;
  readonly onClose: () => void;
}) {
  const cover = useCover(ANSWER_FOCUS, onClose);
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-end bg-scrim"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label="Question"
        data-question-sheet=""
        className="flex max-h-[90dvh] w-full flex-col text-ink floating"
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </ModalPanel>
    </ModalLayer>
  );
}

/** The words of a message that stand in an answer. Until they are changed there they are still the message's, not an answer begun. */
export type Carried = {
  readonly ask: CallId;
  readonly tendy: TendyId;
  readonly words: string;
  readonly key: string;
  readonly question: string;
  readonly choice: Chosen;
};

export type AnswerSheet = {
  readonly opened: CallId | null;
  readonly drafts: Drafts;
  readonly carried: RefObject<Carried | null>;
  readonly show: (view: AskView, typed: string) => void;
  readonly close: () => void;
};

const answeredWith = (view: AskView, typed: string): Draft | null => {
  const [question, ...more] = view.questions;
  if (question === undefined || more.length > 0) return null;
  const answer = (one: Chosen): Draft => ({
    seen: view,
    chosen: mapDraft(view, [one]),
  });
  if (question.asides !== "none")
    return answer(wroteOwn(NOTHING_CHOSEN, typed));
  return question.ownWords === "shown"
    ? answer({ ...NOTHING_CHOSEN, words: typed })
    : null;
};

const lostOf = (view: AskView, failed: unknown): Lost => {
  const question = view.questions.map((one) => one.words).join(" ");
  const answer = `answer to ${view.who.name} about “${question}”`;
  return failed instanceof RefusedCall
    ? {
        kind: "refused",
        words: `Your ${answer} did not count: ${failed.message}`,
      }
    : {
        kind: "no reply",
        words: `No reply came to your ${answer}, so it may have arrived.`,
      };
};

export const useAnswerSheet = (stored?: Stored): AnswerSheet => {
  const [opened, setOpened] = useState<CallId | null>(null);
  const drafts = useMemo(() => draftsOf(stored), [stored]);
  const carried = useRef<Carried | null>(null);
  const putBack = useCallback((): void => {
    const was = carried.current;
    if (was === null) return;
    carried.current = null;
    const kept = drafts.get(was.key);
    if (kept === null) return;
    const at = kept.seen.questions.findIndex((one) => one.key === was.question);
    if (at < 0 || kept.chosen[at] !== was.choice) return;
    const chosen = [...kept.chosen];
    chosen[at] = NOTHING_CHOSEN;
    drafts.set(was.key, { ...kept, chosen });
  }, [drafts]);
  const show = useCallback(
    (view: AskView, typed: string): void => {
      putBack();
      const words = typed.trim();
      const key = draftKey(view);
      const kept = drafts.get(key);
      const answer =
        words === "" || draftedIn(kept, view)
          ? null
          : answeredWith(view, words);
      if (answer !== null) {
        const draft = { ...answer, mode: kept?.mode };
        drafts.set(key, draft);
        carried.current = {
          ask: view.ask,
          tendy: view.open.tendy,
          words,
          key,
          question: view.questions[0]!.key,
          choice: draft.chosen[0]!,
        };
      }
      setOpened(view.ask);
    },
    [drafts, putBack],
  );
  const close = useCallback((): void => {
    putBack();
    setOpened(null);
  }, [putBack]);
  return useMemo(
    () => ({ opened, drafts, carried, show, close }),
    [opened, drafts, carried, show, close],
  );
};

type Sheeted = {
  readonly sheet: AnswerSheet;
  readonly locked: boolean;
  readonly wide: boolean;
  readonly drafted: (view: AskView) => boolean;
  readonly answer: ReactNode;
  /** Draws the open question itself, so no sheet rises over it. */
  readonly drawsIt: () => () => void;
};

const SheetedContext = createContext<Sheeted | null>(null);

export const useSheeted = (): Sheeted => {
  const sheeted = useContext(SheetedContext);
  if (sheeted === null)
    throw new Error("Questions are answered under an AnswerSheetHost.");
  return sheeted;
};

export function AnswerSheetHost({
  sheet,
  data,
  now,
  nextWaits,
  questions,
  onAnswered,
  act,
  children,
}: {
  readonly sheet: AnswerSheet;
  readonly data: Data;
  readonly now: number;
  readonly nextWaits: boolean;
  /** Every question the sheet could show, in the order they wait. */
  readonly questions: readonly AskView[];
  readonly onAnswered: (carried: Carried) => void;
  readonly act: Live["act"];
  readonly children: ReactNode;
}) {
  const wide = useOnTablet();
  const [locked, setLocked] = useState(false);
  const [drawing, setDrawing] = useState(0);
  const { opened, drafts, carried, show, close } = sheet;
  const timers = useTimers();
  const [onItsWay, setOnItsWay] = useState<ReadonlySet<CallId>>(new Set());
  const [justUp, setJustUp] = useState<CallId | null>(null);
  const [lost, setLost] = useState<Lost | null>(null);
  const latest = useRef({ data, now, opened });
  latest.current = { data, now, opened };
  useEffect(() => {
    if (opened === null) setLost(null);
  }, [opened]);
  useEffect(() => {
    if (justUp === null) return;
    const timer = timers.setTimeout(() => setJustUp(null), SETTLES_MS);
    return () => timers.clearTimeout(timer);
  }, [justUp, timers]);
  const answered = useRef<AskView | null>(null);
  const shown = useMemo(
    () => (opened === null ? null : askIn({ data, now }, opened)),
    [opened, data, now],
  );
  const drawnLast = useRef<AskView | null>(null);
  if (shown !== null) drawnLast.current = shown;
  const gone = opened !== null && shown === null;
  useEffect(() => {
    if (!gone) return;
    const map = drawnLast.current?.shared?.key;
    const rest =
      map === undefined
        ? undefined
        : questions.find((one) => one.shared?.key === map);
    if (rest !== undefined) return show(rest, "");
    const from = answered.current?.ask === opened ? answered.current : null;
    answered.current = null;
    const next =
      from === null
        ? undefined
        : (questions.find((one) => one.who.id === from.who.id) ?? questions[0]);
    if (next === undefined) return close();
    setJustUp(next.ask);
    show(next, "");
  }, [gone]);
  const given = useCallback((view: AskView, isGiven: boolean): void => {
    answered.current = isGiven ? view : null;
  }, []);
  const answers = useCallback<Live["act"]>(
    (doing) => {
      if (doing.kind !== "answer") return act(doing);
      const { ask, replies } = doing;
      const view = askIn(latest.current, ask);
      const message = carried.current;
      const at =
        view?.questions.findIndex((one) => one.key === message?.question) ?? -1;
      const along =
        message?.ask === ask && replies[at]?.words.includes(message.words)
          ? message
          : null;
      if (along !== null) carried.current = null;
      setLost(null);
      const sending = new Set(doing.together?.map((one) => one.ask) ?? [ask]);
      setOnItsWay((was) => new Set([...was, ...sending]));
      const arrived = (): void =>
        setOnItsWay(
          (was) => new Set([...was].filter((one) => !sending.has(one))),
        );
      return Promise.resolve(act(doing)).then(
        () => {
          arrived();
          if (along !== null) onAnswered(along);
        },
        (failed: unknown) => {
          arrived();
          if (along !== null) carried.current ??= along;
          // With no sheet up, the notice every refusal gets is in view.
          if (latest.current.opened !== null && view !== null)
            setLost(lostOf(view, failed));
          throw failed;
        },
      );
    },
    [act, carried, onAnswered],
  );
  const drawsIt = useCallback(() => {
    setDrawing((was) => was + 1);
    return () => setDrawing((was) => was - 1);
  }, []);
  const drafted = useCallback(
    (view: AskView) =>
      view.waitsFor === null && draftedIn(drafts.get(draftKey(view)), view),
    [drafts],
  );
  const notYet = ((): NotYet => {
    if (shown === null) return null;
    if (onItsWay.has(shown.ask)) return "on its way";
    return justUp === shown.ask ? "just up" : null;
  })();
  const answer = useMemo(
    () =>
      shown === null ? null : (
        <Answer
          key={draftKey(shown)}
          view={shown}
          notYet={notYet}
          lost={lost}
          act={answers}
          onHeld={setLocked}
          onGiven={given}
          onClose={close}
          onNext={
            nextWaits
              ? () => void act({ kind: "next", tendy: shown.open.tendy })
              : null
          }
        />
      ),
    [shown, notYet, lost, act, answers, close, nextWaits, given],
  );
  const sheeted = useMemo(
    () => ({ sheet, locked, wide, drafted, answer, drawsIt }),
    [sheet, locked, wide, drafted, answer, drawsIt],
  );
  return (
    <SheetedContext.Provider value={sheeted}>
      <KeptDrafts.Provider value={drafts}>
        {children}
        {answer !== null && drawing === 0 ? (
          <Sheet onClose={close}>{answer}</Sheet>
        ) : null}
      </KeptDrafts.Provider>
    </SheetedContext.Provider>
  );
}
