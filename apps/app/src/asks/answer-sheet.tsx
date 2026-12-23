import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import type { CallId } from "../../../../packages/protocol/src/index";
import {
  NOTHING_CHOSEN,
  wordsUnder,
  type Chosen,
} from "../../../../packages/view/src/asks";
import type {
  Act,
  AskOptionView,
  AskQuestionView,
  AskView,
  Data,
  ShownPage,
} from "../../../../packages/view/src/index";
import { askIn, stepIn, type Live } from "../descriptions/live";
import { Sprite } from "../face/sprite";
import { FIELD } from "../kit/field";
import { GlyphPress } from "../kit/glyph-press";
import { cx, Icon, type IconName } from "../kit/icons";
import { MenuButton, menuGroups, type MenuItem } from "../kit/menu";
import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import { choiceClass, labelledPress } from "../kit/primitives";
import { focusKept, useCover } from "../kit/use-overlay-focus";
import {
  COMMIT_SHORTCUTS,
  isCommit,
  isEditable,
  TEND_ACTION,
} from "../shell/keys";
import { entersAt } from "./keys";
import { WaitsForLink } from "./call-parts";
import {
  glyphOf,
  useDraftAnswering,
  type Answering,
  type Draft,
} from "./answering";
import { useClearOne } from "./clear-all";
import { SKIP_QUESTION } from "./question-words";
import { useShowWords } from "./shown-page";

// It opens on the question itself, never on what answers it.
export const ANSWER_FOCUS = "[data-answering]";

type Drafts = Map<string, Draft>;

const WORDS = {
  own: "My own answer",
  note: "Add a note",
  skip: SKIP_QUESTION,
  ownField: "Your answer",
  noteField: "Your note",
  skipField: "Why you skip",
  several: "Pick any that apply.",
  clear: "Clear without answering",
  open: "Open",
} as const;

const draftKey = (view: AskView): string => `${view.who.id}\u0000${view.key}`;

export const answersHere = (data: Data, view: AskView): boolean => {
  const ask = data.asks.find((one) => one.id === view.key);
  if (ask === undefined || ask.wants.kind !== "answer") return false;
  return (
    view.questions.length > 0 &&
    view.questions.every(
      (question) =>
        question.settings === null && question.ownWords !== "masked",
    )
  );
};

const draftedIn = (draft: Draft | undefined): boolean =>
  draft !== undefined &&
  draft.chosen.some(
    (one) =>
      one.picked.length > 0 ||
      one.aside !== "none" ||
      one.words !== "" ||
      Object.values(one.underOptions).some((words) => words !== ""),
  );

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
      aria-describedby={option.consequence === "" ? undefined : `${id}-leads`}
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
        {option.consequence === "" ? null : (
          <span id={`${id}-leads`} className="text-meta text-muted">
            {option.consequence}
          </span>
        )}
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
  label,
  words,
  onWrite,
  onCommit,
}: {
  readonly label: string;
  readonly words: string;
  readonly onWrite: (words: string) => void;
  readonly onCommit: () => void;
}) {
  return (
    <textarea
      rows={2}
      aria-label={label}
      placeholder={label}
      autoComplete="off"
      autoFocus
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
  if (chosen.aside === "skip")
    return chosen.skipWords !== "" || asked === "note" ? "note" : "none";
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
  const withNotes = chosen.picked.filter(
    (label) => wordsUnder(chosen, label) !== "",
  );
  const labels = withNotes.length === 0 ? chosen.picked.slice(0, 1) : withNotes;
  const ownable =
    question.asides !== "none" ||
    (question.ownWords !== "none" && question.ownWords !== "each option");
  const notable =
    (question.ownWords === "each option" && chosen.picked.length > 0) ||
    chosen.aside === "skip";
  const own = () => {
    if (question.asides !== "none") answering.chooseAside(at, "own");
    setAsked("own");
  };
  const writeOwn = (words: string) =>
    question.asides === "none"
      ? answering.write(at, words)
      : answering.writeAside(at, "own", words);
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
        <p className="m-0 text-ui font-medium text-ink wrap-anywhere">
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
            glyph="skip"
            word={WORDS.skip}
            on={chosen.aside === "skip"}
            disabled={held}
            onPress={() => answering.chooseAside(at, "skip")}
          />
        )}
      </div>
      {writing === "own" ? (
        <Field
          label={`${WORDS.ownField}: ${question.words}`}
          words={chosen.words}
          onWrite={writeOwn}
          onCommit={answering.send}
        />
      ) : null}
      {writing === "note" && chosen.aside === "skip" ? (
        <Field
          label={WORDS.skipField}
          words={chosen.skipWords}
          onWrite={(words) => answering.writeAside(at, "skip", words)}
          onCommit={answering.send}
        />
      ) : null}
      {writing === "note" && chosen.aside === "none" && notable
        ? labels.map((label) => (
            <Field
              key={label}
              label={`${WORDS.noteField} on ${label}`}
              words={wordsUnder(chosen, label)}
              onWrite={(words) => answering.writeUnder(at, label, words)}
              onCommit={answering.send}
            />
          ))
        : null}
    </fieldset>
  );
}

function ShowPress({
  shown,
  asker,
  onAct,
}: {
  readonly shown: ShownPage;
  readonly asker: string;
  readonly onAct: (act: Act) => void;
}) {
  const { word } = useShowWords(shown, asker);
  return (
    <button
      type="button"
      className={cx(labelledPress("ghost"), "min-h-11")}
      onClick={() => onAct(shown.show)}
    >
      <Icon name="file" size={16} />
      {word}
    </button>
  );
}

const toFirstOption = entersAt(
  (answer) =>
    answer.querySelector<HTMLElement>(
      '[data-option][aria-checked="true"]:not(:disabled)',
    ) ?? answer.querySelector<HTMLElement>("[data-option]:not(:disabled)"),
);

const isTend = (event: KeyboardEvent<HTMLElement>): boolean =>
  event.key.toLowerCase() === "t" &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey &&
  !event.shiftKey &&
  !event.nativeEvent.isComposing &&
  event.target instanceof Element &&
  event.currentTarget.contains(event.target) &&
  event.target.closest('[role="menu"], [role="alertdialog"]') === null &&
  !isEditable(event.target);

type AnswerProps = {
  readonly view: AskView;
  readonly act: Live["act"];
  readonly drafts: Drafts;
  readonly onHeld: (held: boolean) => void;
  readonly onClose: () => void;
  readonly onNext: (() => void) | null;
};

function Answer({ view, act, drafts, onHeld, onClose, onNext }: AnswerProps) {
  const heading = useId();
  const answering = useDraftAnswering(
    view,
    act,
    drafts.get(draftKey(view)) ?? null,
  );
  const { chosen, pressed, held, replies, sent, send, clear } = answering;
  const clearing = useClearOne(view.clear, clear);
  useEffect(() => {
    if (sent === null) drafts.set(draftKey(view), { seen: view, chosen });
    else drafts.delete(draftKey(view));
  }, [view, chosen, sent]);
  useEffect(() => onHeld(held || pressed !== null), [held, pressed]);
  useEffect(() => () => onHeld(false), []);
  const section = useRef<HTMLElement | null>(null);
  useEffect(() => focusKept(section.current), []);
  const busy = pressed !== null && !held;
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (!isTend(event)) return toFirstOption(event);
    event.preventDefault();
    if (event.repeat) return;
    if (onNext !== null && !held && !busy) return onNext();
    event.currentTarget.focus();
  };
  const items: MenuItem[] = [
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
  const single = view.questions.length === 1;
  if (single && view.questions[0]?.asides === "offered")
    items.push({
      kind: "glyph",
      icon: "skip",
      label: WORDS.skip,
      onSelect: () => answering.chooseAside(0, "skip"),
    });
  const skipping = single && chosen[0]?.aside === "skip";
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
          items={menuGroups(items, [
            {
              kind: "danger",
              icon: "x",
              label: WORDS.clear,
              onSelect: clearing.press,
            },
          ])}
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
        <h2
          id={heading}
          className="m-0 text-page-heading font-semibold text-ink wrap-anywhere"
        >
          {view.title}
        </h2>
        {view.why === null || view.why === view.title ? null : (
          <p className="m-0 whitespace-pre-wrap text-ui text-muted wrap-anywhere">
            {view.why}
          </p>
        )}
        {view.questions.map((question, at) => (
          <Question
            key={question.key}
            at={at}
            view={view}
            question={question}
            chosen={chosen[at] ?? NOTHING_CHOSEN}
            held={held || busy}
            answering={answering}
          />
        ))}
      </div>
      <footer className="flex min-w-0 flex-col gap-2 border-t border-line px-4 pt-3 pb-[max(var(--safe-area-inset-bottom,0px),12px)]">
        <WaitsForLink view={view} />
        {sent !== null && !held ? (
          <p
            role="status"
            className="m-0 text-meta text-green"
          >{`Answered ${view.who.name}.`}</p>
        ) : null}
        <button
          type="button"
          aria-busy={busy || undefined}
          aria-keyshortcuts={COMMIT_SHORTCUTS}
          disabled={
            replies === null || held || pressed !== null || sent !== null
          }
          className={cx(
            labelledPress("primary"),
            "min-h-11 w-full justify-center",
          )}
          onClick={send}
        >
          <Icon name="send" size={16} />
          {skipping
            ? `${WORDS.skip} for ${view.who.name}`
            : `Answer ${view.who.name}`}
        </button>
        {view.argument === null ? null : (
          <ShowPress
            shown={view.argument}
            asker={view.who.name}
            onAct={(shown) => void act(shown)}
          />
        )}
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
        className="flex max-h-[90dvh] w-full flex-col bg-surface text-ink shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </ModalPanel>
    </ModalLayer>
  );
}

const watchTablet = (changed: () => void): (() => void) => {
  const seen = new MutationObserver(changed);
  seen.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-tablet"],
  });
  return () => seen.disconnect();
};

const wideNow = (): boolean =>
  document.documentElement.hasAttribute("data-tablet");

export const useWide = (): boolean =>
  useSyncExternalStore(watchTablet, wideNow);

export type AnswerSheet = {
  readonly opened: CallId | null;
  readonly show: (view: AskView) => void;
  readonly close: () => void;
};

export const useAnswerSheet = (): AnswerSheet => {
  const [opened, setOpened] = useState<CallId | null>(null);
  const show = useCallback((view: AskView) => setOpened(view.ask), []);
  const close = useCallback(() => setOpened(null), []);
  return useMemo(() => ({ opened, show, close }), [opened, show, close]);
};

type Sheeted = {
  readonly sheet: AnswerSheet;
  readonly locked: boolean;
  readonly wide: boolean;
  readonly drafted: (view: AskView) => boolean;
  readonly answer: ReactNode;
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
  wide,
  nextWaits,
  act,
  children,
}: {
  readonly sheet: AnswerSheet;
  readonly data: Data;
  readonly now: number;
  readonly wide: boolean;
  readonly nextWaits: boolean;
  readonly act: Live["act"];
  readonly children: ReactNode;
}) {
  const [locked, setLocked] = useState(false);
  const drafts = useRef<Drafts>(new Map());
  const { opened, close } = sheet;
  const shown = useMemo(
    () => (opened === null ? null : askIn({ data, now }, opened)),
    [opened, data, now],
  );
  const gone = opened !== null && shown === null;
  useEffect(() => {
    if (gone) close();
  }, [gone]);
  const drafted = useCallback(
    (view: AskView) => draftedIn(drafts.current.get(draftKey(view))),
    [],
  );
  const answer = useMemo(
    () =>
      shown === null ? null : (
        <Answer
          key={draftKey(shown)}
          view={shown}
          act={act}
          drafts={drafts.current}
          onHeld={setLocked}
          onClose={close}
          onNext={
            nextWaits
              ? () => void act({ kind: "next", tendy: shown.open.tendy })
              : null
          }
        />
      ),
    [shown, act, close, nextWaits],
  );
  const sheeted = useMemo(
    () => ({ sheet, locked, wide, drafted, answer }),
    [sheet, locked, wide, drafted, answer],
  );
  return (
    <SheetedContext.Provider value={sheeted}>
      {children}
      {answer !== null && !wide ? (
        <Sheet onClose={close}>{answer}</Sheet>
      ) : null}
    </SheetedContext.Provider>
  );
}
