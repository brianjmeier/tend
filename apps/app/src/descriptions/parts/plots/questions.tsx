import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import {
  countedCalls,
  SHARED_CALLS,
} from "../../../../../../packages/protocol/src/index";
import {
  NOTHING_CHOSEN,
  wordsUnder,
  type Chosen,
} from "../../../../../../packages/view/src/asks";
import {
  tallyOf,
  type Act,
  type AskOptionView,
  type AskQuestionView,
  type AskView,
  type Data,
  type ShownPage,
} from "../../../../../../packages/view/src/index";
import {
  glyphOf,
  useDraftAnswering,
  type Answering,
  type Draft,
} from "../../../asks/answering";
import { CallCard } from "../../../asks/call-card";
import { useClearOne } from "../../../asks/clear-all";
import { SKIP_QUESTION } from "../../../asks/question-words";
import { useShowWords } from "../../../asks/shown-page";
import { Sprite } from "../../../face/sprite";
import { FIELD } from "../../../kit/field";
import { GlyphPress } from "../../../kit/glyph-press";
import { cx, Icon, type IconName } from "../../../kit/icons";
import { MenuButton, menuGroups, type MenuItem } from "../../../kit/menu";
import { ModalLayer, ModalPanel } from "../../../kit/modal-layer";
import {
  choiceClass,
  FOCUS_RING,
  labelledPress,
} from "../../../kit/primitives";
import { Segmented } from "../../../kit/segmented";
import { useCover } from "../../../kit/use-overlay-focus";
import { useSheetBack } from "../../../screen/back";
import { TEND_ACTION } from "../../../shell/keys";
import { askIn, type Live, type Moment } from "../../live";
import type { Grown } from "../plot/plot";

type Shows = "questions" | "tendies";

type Drafts = Map<string, Draft>;

const WORDS = {
  show: "Show",
  tendies: "Tendies",
  draft: "Draft",
  own: "My own answer",
  note: "Add a note",
  skip: SKIP_QUESTION,
  ownField: "Your answer",
  noteField: "Your note",
  skipField: "Why you skip",
  several: "Pick any that apply.",
  clear: "Clear without answering",
  open: "Open",
  in: "in",
} as const;

const draftKey = (view: AskView): string => `${view.who.id}\u0000${view.key}`;

const waitingIn = (live: Live, grown: readonly Grown[]): readonly AskView[] =>
  grown
    .filter((one) => one.sleep.kind === "awake")
    .flatMap((one) =>
      one.needs.flatMap((need) =>
        need.on === "you" ? (askIn(live, need.key) ?? []) : [],
      ),
    );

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

const drafted = (draft: Draft | undefined): boolean =>
  draft !== undefined &&
  draft.chosen.some(
    (one) =>
      one.picked.length > 0 ||
      one.aside !== "none" ||
      one.words !== "" ||
      Object.values(one.underOptions).some((words) => words !== ""),
  );

function Asked({
  view,
  under,
  draft,
  current,
  locked,
  onOpen,
}: {
  readonly view: AskView;
  readonly under: string | null;
  readonly draft: boolean;
  readonly current: boolean;
  readonly locked: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        data-asked={view.key}
        data-stop=""
        data-need="you"
        aria-current={current || undefined}
        disabled={locked && !current}
        className={cx(
          "flex min-h-11 w-full min-w-0 cursor-pointer items-start gap-3 rounded-card border p-3 text-left disabled:cursor-default disabled:opacity-60",
          current
            ? "border-accent bg-accent-wash"
            : "border-line bg-card hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={onOpen}
      >
        <Sprite
          palette={view.who.palette}
          size="mini"
          pose="attentive"
          ahead={null}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 flex-1 text-ui text-ink wrap-break-word">
              <span className="font-semibold wrap-anywhere">
                {view.who.name}
              </span>
              {under === null ? null : (
                <span className="text-ui font-medium text-ink">{` ${WORDS.in} ${under}`}</span>
              )}
            </span>
            <span className="flex-none font-mono text-fact text-muted">
              {view.at}
            </span>
          </span>
          <span className="min-w-0 text-ui text-ink wrap-anywhere">
            {draft ? (
              <span className="text-muted">{`${WORDS.draft} · `}</span>
            ) : null}
            {view.title}
          </span>
        </span>
      </button>
    </li>
  );
}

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
}: {
  readonly label: string;
  readonly words: string;
  readonly onWrite: (words: string) => void;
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
        />
      ) : null}
      {writing === "note" && chosen.aside === "skip" ? (
        <Field
          label={WORDS.skipField}
          words={chosen.skipWords}
          onWrite={(words) => answering.writeAside(at, "skip", words)}
        />
      ) : null}
      {writing === "note" && chosen.aside === "none" && notable
        ? labels.map((label) => (
            <Field
              key={label}
              label={`${WORDS.noteField} on ${label}`}
              words={wordsUnder(chosen, label)}
              onWrite={(words) => answering.writeUnder(at, label, words)}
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

type AnswerProps = {
  readonly view: AskView;
  readonly act: Live["act"];
  readonly start: Draft | null;
  readonly keep: (draft: Draft | null) => void;
  readonly onHeld: (held: boolean) => void;
  readonly onClose: () => void;
  readonly onNext: (() => void) | null;
};

function Answer({
  view,
  act,
  start,
  keep,
  onHeld,
  onClose,
  onNext,
}: AnswerProps) {
  const heading = useId();
  const answering = useDraftAnswering(view, act, start);
  const { chosen, pressed, held, replies, sent, send, clear } = answering;
  const clearing = useClearOne(view.clear, clear);
  useEffect(
    () => keep(sent === null ? { seen: view, chosen } : null),
    [view, chosen, sent],
  );
  useEffect(() => onHeld(held || pressed !== null), [held, pressed]);
  useEffect(() => () => onHeld(false), []);
  const busy = pressed !== null && !held;
  const items: MenuItem[] = [
    {
      kind: "glyph",
      icon: "external",
      label: `${WORDS.open} ${view.who.name}`,
      onSelect: () => {
        onClose();
        void act({
          kind: "open",
          subject: { kind: "tendy", tendy: view.open.tendy },
        });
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
      aria-labelledby={heading}
      data-answering={view.key}
      className="flex max-h-full min-h-0 w-full min-w-0 flex-col"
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
        {view.waitsFor === null ? null : (
          <p
            role="status"
            className="m-0 text-meta text-muted"
          >{`Your answer waits for the link to ${view.waitsFor}.`}</p>
        )}
        {sent !== null && !held ? (
          <p
            role="status"
            className="m-0 text-meta text-green"
          >{`Answered ${view.who.name}.`}</p>
        ) : null}
        <button
          type="button"
          aria-busy={busy || undefined}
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
  const cover = useCover("textarea, input, button", onClose);
  return createPortal(
    <ModalLayer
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
    </ModalLayer>,
    document.body,
  );
}

const PANEL_FOCUS =
  "[data-question-panel] textarea, [data-question-panel] input, [data-question-panel] button";

function Beside({
  list,
  children,
  onClose,
}: {
  readonly list: ReactNode;
  readonly children: ReactNode;
  readonly onClose: () => void;
}) {
  const cover = useCover(PANEL_FOCUS, onClose);
  useSheetBack(onClose);
  return createPortal(
    <div
      ref={cover.ref}
      role="dialog"
      aria-modal="true"
      aria-label={SHARED_CALLS.title}
      data-question-layer=""
      onKeyDown={cover.onKeyDown}
      className="fixed inset-x-0 top-0 z-[var(--z-dialog)] grid h-[var(--screen-height,100dvh)] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] bg-surface pt-[var(--safe-area-inset-top,0px)] pr-[var(--safe-area-inset-right,0px)] pl-[var(--safe-area-inset-left,0px)] text-ink"
    >
      <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-r border-line p-4 pb-[max(var(--safe-area-inset-bottom,0px),16px)]">
        {list}
      </div>
      <aside
        data-question-panel=""
        className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)] bg-card"
      >
        {children}
      </aside>
    </div>,
    document.body,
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

type Opened = { readonly key: string; readonly ask: string };

export type QuestionSheeting = {
  readonly opened: Opened | null;
  readonly locked: boolean;
  readonly beside: boolean;
  readonly drafts: Drafts;
  readonly show: (view: AskView) => void;
  readonly close: () => void;
  readonly hold: (held: boolean) => void;
  readonly claim: (beside: boolean) => void;
};

export const useQuestionSheeting = (): QuestionSheeting => {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [locked, setLocked] = useState(false);
  const [beside, setBeside] = useState(false);
  const drafts = useRef<Drafts>(new Map());
  return {
    opened,
    locked,
    beside,
    drafts: drafts.current,
    show: (view) => setOpened({ key: draftKey(view), ask: view.key }),
    close: () => setOpened(null),
    hold: setLocked,
    claim: setBeside,
  };
};

type Sheeted = {
  readonly sheeting: QuestionSheeting;
  readonly answer: ReactNode;
};

const SheetedContext = createContext<Sheeted | null>(null);

const useSheeted = (): Sheeted => {
  const sheeted = useContext(SheetedContext);
  if (sheeted === null)
    throw new Error("Questions are answered under a QuestionSheet.");
  return sheeted;
};

export const useWide = (): boolean =>
  useSyncExternalStore(watchTablet, wideNow);

export function QuestionSheet({
  sheeting,
  moment,
  act,
  children,
}: {
  readonly sheeting: QuestionSheeting;
  readonly moment: Pick<Moment, "data" | "now">;
  readonly act: Live["act"];
  readonly children: ReactNode;
}) {
  const wide = useWide();
  const { opened, drafts, close } = sheeting;
  const view = opened === null ? null : askIn(moment, opened.ask);
  const shown = view !== null && draftKey(view) === opened?.key ? view : null;
  useEffect(() => {
    if (opened !== null && shown === null) close();
  }, [opened, shown]);
  const order = moment.data.asks.map((one) => one.id);
  const at = shown === null ? -1 : order.indexOf(shown.ask);
  const after =
    shown === null
      ? null
      : ([...order.slice(at + 1), ...order.slice(0, at)]
          .map((id) => askIn(moment, id))
          .find((one) => one !== null) ?? null);
  const answer =
    shown === null ? null : (
      <Answer
        onNext={after === null ? null : () => void act(after.open)}
        key={draftKey(shown)}
        view={shown}
        act={act}
        start={drafts.get(draftKey(shown)) ?? null}
        keep={(draft) => {
          if (draft === null) drafts.delete(draftKey(shown));
          else drafts.set(draftKey(shown), draft);
        }}
        onHeld={sheeting.hold}
        onClose={close}
      />
    );
  return (
    <SheetedContext.Provider value={{ sheeting, answer }}>
      {children}
      {answer !== null && !(wide && sheeting.beside) ? (
        <Sheet onClose={close}>{answer}</Sheet>
      ) : null}
    </SheetedContext.Provider>
  );
}

export function QuestionsFirst({
  live,
  grown,
  roster,
}: {
  readonly live: Live;
  readonly grown: readonly Grown[];
  readonly roster: ReactNode;
}) {
  const asks = waitingIn(live, grown);
  const [shows, setShows] = useState<Shows>(() =>
    asks.length === 0 ? "tendies" : "questions",
  );
  const { sheeting, answer } = useSheeted();
  const { opened, locked, drafts, close } = sheeting;
  const open = opened?.key ?? null;
  const wide = useWide();
  const board = useRef<HTMLDivElement | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (open !== null || last.current === null) return;
    const rows = [
      ...(board.current?.querySelectorAll<HTMLButtonElement>("[data-asked]") ??
        []),
    ];
    const back =
      rows.find((row) => row.getAttribute("data-asked") === last.current) ??
      rows[0];
    back?.focus();
  }, [open]);
  if (asks.length === 0 && shows === "questions") setShows("tendies");
  const openOf = (view: AskView) => () => {
    last.current = view.key;
    if (answersHere(live.data, view)) return sheeting.show(view);
    close();
    void live.act({
      kind: "open",
      subject: { kind: "tendy", tendy: view.open.tendy },
    });
  };
  const lookOf = (view: AskView) => (act: Act) => {
    last.current = view.key;
    close();
    return live.act(act);
  };
  const listed = (
    <ul
      aria-label={SHARED_CALLS.title}
      className="m-0 flex min-w-0 list-none flex-col gap-2 p-0"
    >
      {asks.map((view) =>
        view.wants.kind === "look" ? (
          <li
            key={draftKey(view)}
            className="min-w-0 rounded-card border border-line bg-card px-3 py-2"
          >
            <CallCard
              call={view}
              onAct={lookOf(view)}
              opens={view.who.id !== live.here}
              rows={null}
            />
          </li>
        ) : (
          <Asked
            key={draftKey(view)}
            view={view}
            under={
              grown.some((one) => one.tendy.id === view.who.id)
                ? null
                : view.who.garden
            }
            draft={drafted(drafts.get(draftKey(view)))}
            current={draftKey(view) === open}
            locked={locked && answer !== null}
            onOpen={openOf(view)}
          />
        ),
      )}
    </ul>
  );
  const beside = shows === "questions" && wide && answer !== null;
  const { claim } = sheeting;
  useEffect(() => {
    claim(beside);
    return () => claim(false);
  }, [beside]);
  return (
    <div
      ref={board}
      data-questions-first={shows}
      className="flex min-w-0 flex-col gap-3"
    >
      {asks.length > 0 ? (
        <Segmented
          label={WORDS.show}
          value={shows}
          options={[
            {
              value: "questions",
              label: countedCalls(asks.map(tallyOf)).join(" · "),
            },
            { value: "tendies", label: `${WORDS.tendies} ${grown.length}` },
          ]}
          onChange={setShows}
        />
      ) : null}
      {shows === "tendies" ? roster : null}
      {shows === "questions" && !beside ? listed : null}
      {beside ? (
        <Beside list={listed} onClose={close}>
          {answer}
        </Beside>
      ) : null}
    </div>
  );
}
