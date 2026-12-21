import { useContext, useId, useLayoutEffect, useRef, useState } from "react";

import { QuestionDetails } from "../../../asks/question-details";
import { Decision } from "../../../../../../packages/kit/src/parts/decision/decision";
import {
  askPage,
  type CallReply,
} from "../../../../../../packages/protocol/src/index";
import {
  answeredBy,
  answeredWords,
  heldOf,
  heldWords,
  NOTHING_CHOSEN,
  type Chosen,
} from "../../../../../../packages/view/src/asks";
import { nameIn } from "../../../../../../packages/view/src/waiting";
import { savedChangeOf, type AskedChange } from "../../../settings/readers";
import { useAskedFirst } from "../../asked-first";
import { useSettingsReaders } from "../../settings-port";
import type {
  Act,
  AskOptionView,
  AskQuestionView,
  AskView,
  ShownPage,
} from "../../../../../../packages/view/src/index";
import { useAnswering, type Answering } from "../../../asks/answering";
import { QUESTION_FOCUS, useAskKeys } from "../../../asks/keys";
import {
  QuestionInputs,
  type QuestionProps,
  type OptionPress,
} from "../../../asks/ask-card";
import {
  useClearAll,
  useClearOne,
  type ClearingAll,
  type ClearingOne,
} from "../../../asks/clear-all";
import { AskStanding } from "../../../asks/standing";
import { useShowWords } from "../../../asks/shown-page";
import { Sprite } from "../../../face/sprite";
import { RoleChip } from "../../../kit/role-chip";
import { cx, Icon } from "../../../kit/icons";
import { ownAskIn, Reading, settledIn, useLive, type Live } from "../../live";
import { FOCUS_RING } from "../../../kit/primitives";
import { FIELD } from "../../../kit/field";
import { GlyphPress } from "../../../kit/glyph-press";
import { menuGroups, MenuButton, type MenuItem } from "../../../kit/menu";
import { KeyHint } from "../../../shell/key-hint";
import { useCardKeys } from "../../card";
import { useCanvasSeat } from "../../selection";
import { CardFace, CardTitle, useOneCardTitle } from "../card/card";
import { drawn } from "../drawing";
import { PressButton } from "../press/press";
import { HeldSettings } from "../settingrow/held";
import { noAsk, WaitsMark } from "../need/need";
import {
  DRAWN_ASK,
  InItsNote,
  useDrawnHere,
  useRevealAsk,
} from "../../asked-about";

type Asked = {
  readonly view: AskView;
  readonly why: string;
  readonly signIn: string | null;
  readonly secrets: boolean;
};

type Answered = {
  readonly heading: string;
  readonly question: string;
  readonly said: string;
};

const askedOf = (live: Live, id: string): Asked | null => {
  const view = ownAskIn(live, id);
  const ask = live.data.asks.find((one) => one.id === id);
  return view === null || ask === undefined
    ? null
    : {
        view,
        why: view.why ?? "",
        signIn: askPage(ask.wants),
        secrets: ask.wants.kind === "secret",
      };
};

function Question(props: QuestionProps) {
  const {
    view,
    question,
    at,
    held,
    answering: { pressed },
  } = props;
  const words = heldWords(question);
  const single = view.questions.length === 1;
  const body =
    single && words.startsWith(view.title + "\n")
      ? words.slice(view.title.length + 1)
      : words;
  const shown = !single || body !== view.title;
  const details = view.raisedBy === "tend" && body.includes("\t");
  const pressOf = (option: AskOptionView, index: number): OptionPress => ({
    sending: view.sendsOnPick && pressed === option.key,
    disabled: held || (view.sendsOnPick && pressed !== null),
    press: { "data-stop": "", "data-need": index === 0 ? "" : undefined },
    holder: {
      "data-comment-element": `option ${option.label} of question ${at + 1}`,
    },
  });
  return (
    <div
      data-question={at}
      tabIndex={-1}
      data-comment-element={`question ${at + 1}`}
      className={cx(
        "flex min-w-0 flex-col gap-2",
        view.questions.length > 1 && QUESTION_FOCUS,
      )}
    >
      {shown && details && <QuestionDetails text={body} />}
      {shown && !details && (
        <p className="m-0 whitespace-pre-wrap text-ui font-medium text-ink [overflow-wrap:anywhere]">
          {body}
        </p>
      )}
      <QuestionInputs
        {...props}
        rows={HeldSettings}
        pressOf={pressOf}
        hint={null}
      />
    </div>
  );
}

function Asker({ view }: { readonly view: AskView }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
      <Sprite
        palette={view.who.palette}
        size="asker"
        pose="attentive"
        ahead={null}
      />
      <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
        {view.who.name}
      </span>
      <RoleChip role={view.who.role} palette={view.who.palette} />
      <span className="min-w-0">asked {view.at} ago</span>
    </div>
  );
}

const WORDS = {
  decision: "Waits for your decision",
  answer: "Waits for your answer",
  signIn: "Sign in at",
  unpicked: "Pick one to answer",
  unwritten: "Write your answer to send it",
  send: "Answer",
} as const;

const answerable = (view: AskView, chosen: readonly Chosen[]): boolean =>
  (!view.sendsOnPick &&
    view.questions.some(
      (question) => question.options.length > 0 || question.ownWords !== "none",
    )) ||
  chosen.some((one) => one.aside !== "none" || one.picked.length > 0);

const written = (view: AskView): boolean =>
  view.questions.every((question) => question.options.length === 0);

const unreadyOf = (view: AskView, chosen: readonly Chosen[]): string =>
  written(view) ||
  chosen.some((one) => one.aside === "own" && one.words.trim() === "")
    ? WORDS.unwritten
    : WORDS.unpicked;

const answeredOf = (
  view: AskView,
  replies: readonly CallReply[],
): Answered => ({
  heading: "Answered",
  question: view.title,
  said: `You answered: ${answeredWords(view, replies)}.`,
});

const goneOf = (view: AskView, replies: readonly CallReply[]): Answered => {
  const answered = answeredOf(view, replies);
  return {
    ...answered,
    said: `${answered.said} It has gone to ${view.who.name}.`,
  };
};

const settledOf = (live: Live, ask: string): Answered | null => {
  const settled = settledIn(live, ask);
  const view =
    settled === null
      ? undefined
      : answeredBy(live.data, [settled.ask.from], live.now).find(
          (one) => one.key === ask,
        );
  return settled === null || view === undefined
    ? null
    : {
        heading: settled.closed === "answered" ? "Answered" : "Closed",
        question: view.title,
        said: `${view.said}.`,
      };
};

function ShowPress({
  shown,
  asker,
  live,
}: {
  readonly shown: ShownPage;
  readonly asker: string;
  readonly live: Live;
}) {
  const words = useShowWords(shown, asker);
  return (
    <PressButton
      look="plain"
      glyph="file"
      tells={{ ...words, act: () => void live.act(shown.show) }}
    />
  );
}

const IN_CONTEXT = {
  word: "Show in context",
  sentence:
    "Bring this question into view where it is drawn, from the explanation above it",
} as const;

export function InContext({ ask }: { readonly ask: string }) {
  const reveal = useRevealAsk();
  const inItsNote = useContext(InItsNote);
  const drawnHere = useDrawnHere(ask);
  if (inItsNote || !drawnHere) return null;
  return (
    <PressButton
      look="plain"
      glyph="read"
      tells={{ ...IN_CONTEXT, act: () => reveal(ask) }}
    />
  );
}

const proposesSettings = (view: AskView): boolean => {
  const [only] = view.questions;
  return (
    view.sendsOnPick &&
    view.questions.length === 1 &&
    only !== undefined &&
    only.settings !== null &&
    only.options.length === 2
  );
};

const bylineOf = (
  view: AskView,
  own: boolean,
  verb: "proposed" | "asked",
): string =>
  own
    ? `${verb} ${view.at} ago`
    : `${verb} by ${view.who.name} · ${view.at} ago`;

const PROPOSAL = {
  unwritten: "Nothing is written until you Save.",
  save: "Save",
  drop: "Drop",
  words: "Add words",
  field: "Your words",
  more: "More for this proposal",
  clear: "Clear without answering",
} as const;

type ProposalProps = {
  readonly view: AskView;
  readonly own: boolean;
  readonly answering: Answering;
  readonly clearingOne: ClearingOne;
  readonly clearing: ClearingAll;
  readonly live: Live;
};

function Proposal({
  view,
  own,
  answering,
  clearingOne,
  clearing,
  live,
}: ProposalProps) {
  const [words, setWords] = useState<string | null>(null);
  const question = view.questions[0]!;
  const [change, drop] = question.options;
  const { chosen, pressed, held } = answering;
  const busy = held || pressed !== null;
  const answer = (label: string) => answering.answerWith(0, label, words ?? "");
  const first = useAskedFirst("asks first");
  const readers = useSettingsReaders();
  const settings = question.settings;
  const saved = async (): Promise<AskedChange> => {
    if (settings === null) return { title: view.title, why: null };
    const { listing } = readers.store.held(settings.garden);
    const listed = listing.kind === "read" ? listing.listed : [];
    const shown = settings.rows.flatMap((row) => {
      const one = listed.find((each) => each.setting.id === row.id);
      if (row.kind !== "setting" || one === undefined) return [];
      const value = heldOf(chosen[0] ?? NOTHING_CHOSEN, row);
      return [{ listed: one, value: value === null ? one.aboveValue : value }];
    });
    return savedChangeOf(shown, nameIn(live.data, settings.garden));
  };
  const save = async (label: string): Promise<void> => {
    if (await first.asks(saved)) answer(label);
  };
  const clears: readonly MenuItem[] =
    view.clearAll === null
      ? []
      : [
          {
            kind: "glyph",
            label: view.clearAll.press,
            icon: "close_all",
            onSelect: clearing.ask,
          },
        ];
  const items = menuGroups([
    {
      kind: "glyph",
      label: PROPOSAL.clear,
      icon: "x",
      onSelect: clearingOne.press,
    },
    ...clears,
  ]);
  const argument = view.argument;
  return (
    <CardFace stop={false}>
      <section
        aria-label={view.title}
        data-ask={view.key}
        className="flex w-full min-w-0 flex-col"
      >
        <CardTitle
          words={view.title}
          byline={bylineOf(view, own, "proposed")}
        />
        <div className="pt-2 empty:hidden">
          <AskStanding view={view} />
        </div>
        <div data-question={0} className="min-w-0 self-stretch">
          {question.settings === null ? null : (
            <HeldSettings
              settings={question.settings}
              chosen={chosen[0] ?? NOTHING_CHOSEN}
              onHold={(row, value) => answering.hold(0, row, value)}
              frame="edge"
            />
          )}
        </div>
        {words === null ? null : (
          <textarea
            rows={1}
            aria-label={PROPOSAL.field}
            autoComplete="off"
            autoFocus
            placeholder={PROPOSAL.field}
            disabled={busy}
            className={cx(
              FIELD,
              "my-2.5 h-auto min-h-7 w-full resize-none py-1 field-sizing-content",
            )}
            value={words}
            onChange={(event) => setWords(event.currentTarget.value)}
          />
        )}
        {view.waitsFor === null ? null : (
          <p className="m-0 pt-2 text-meta text-muted">
            Your answer waits for the link to {view.waitsFor}.
          </p>
        )}
        <div className="-mx-3.5 -mb-3.5 flex flex-wrap items-center gap-2 self-stretch border-t border-line px-3.5 py-2">
          <p className="m-0 min-w-0 text-meta text-muted">
            {PROPOSAL.unwritten}
          </p>
          {argument === null ? null : (
            <ShowPress shown={argument} asker={view.who.name} live={live} />
          )}
          <InContext ask={view.ask} />
          <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {words === null ? (
              <GlyphPress
                glyph="pencil"
                words={PROPOSAL.words}
                keys={null}
                look="row"
                current={false}
                disabled={busy}
                onPress={() => setWords("")}
              />
            ) : null}
            <MenuButton
              items={items}
              label={PROPOSAL.more}
              width={240}
              disabled={busy}
            />
            {drop === undefined ? null : (
              <PressButton
                look="plain"
                glyph={pressed === drop.key ? "busy" : "x"}
                tells={{
                  word: PROPOSAL.drop,
                  sentence: drop.consequence,
                  act: () => answer(drop.label),
                }}
                data-stop=""
                aria-busy={pressed === drop.key || undefined}
                disabled={busy}
              />
            )}
            {change === undefined ? null : (
              <PressButton
                look="primary"
                glyph={pressed === change.key ? "busy" : "check"}
                tells={{
                  word: PROPOSAL.save,
                  sentence: change.consequence,
                  act: () => void save(change.label),
                }}
                data-stop=""
                data-need=""
                aria-busy={pressed === change.key || undefined}
                disabled={busy}
              />
            )}
          </span>
        </div>
        {clearing.confirm}
        {clearingOne.confirm}
        {first.asking}
      </section>
    </CardFace>
  );
}

const SECRETS = {
  keep: "Keep",
  field: "Paste…",
  more: "More for this ask",
} as const;

const heardWords = (who: string, count: number): string =>
  count === 1
    ? `${who} hears that you typed it, never what it is.`
    : `${who} hears that you typed them, never what they are.`;

function SecretLine({
  at,
  question,
  chosen,
  held,
  answering,
  onEnter,
}: {
  readonly at: number;
  readonly question: AskQuestionView;
  readonly chosen: Chosen;
  readonly held: boolean;
  readonly answering: Pick<Answering, "write">;
  readonly onEnter: () => void;
}) {
  const id = useId();
  return (
    <div
      data-question={at}
      className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-line px-3.5 py-2 first:border-t-0"
    >
      <label
        htmlFor={id}
        className="flex min-w-[180px] flex-1 items-start gap-1.5 break-words text-row-title font-semibold text-ink"
      >
        <span className="mt-[calc(0.5lh-6.5px)] flex flex-none">
          <Icon name="key" size={13} />
        </span>
        {question.words}
      </label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={SECRETS.field}
        disabled={held}
        className={cx(
          FIELD,
          "min-w-[200px] flex-1 font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint",
        )}
        value={chosen.words}
        onChange={(event) => answering.write(at, event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onEnter();
        }}
      />
    </div>
  );
}

function SecretsAsk({
  view,
  own,
  signIn,
  answering,
  clearingOne,
  clearing,
}: Omit<ProposalProps, "live"> & { readonly signIn: string | null }) {
  const { chosen, pressed, held, replies, send } = answering;
  const sending = pressed === "send";
  const busy = held || pressed !== null;
  const clears: readonly MenuItem[] =
    view.clearAll === null
      ? []
      : [
          {
            kind: "glyph",
            label: view.clearAll.press,
            icon: "close_all",
            onSelect: clearing.ask,
          },
        ];
  const items = menuGroups([
    {
      kind: "glyph",
      label: PROPOSAL.clear,
      icon: "x",
      onSelect: clearingOne.press,
    },
    ...clears,
  ]);
  return (
    <CardFace stop={false}>
      <section
        aria-label={view.title}
        data-ask={view.key}
        className="flex w-full min-w-0 flex-col"
      >
        <CardTitle words={view.title} byline={bylineOf(view, own, "asked")} />
        <div className="pt-2 empty:hidden">
          <AskStanding view={view} />
        </div>
        <div className="-mx-3.5 self-stretch">
          {view.questions.map((question, at) => (
            <SecretLine
              key={question.key}
              at={at}
              question={question}
              chosen={chosen[at] ?? NOTHING_CHOSEN}
              held={busy}
              answering={answering}
              onEnter={send}
            />
          ))}
        </div>
        {signIn === null ? null : (
          <p className="m-0 pb-2 text-ui text-ink">
            {WORDS.signIn}{" "}
            <span className="font-mono text-fact [overflow-wrap:anywhere]">
              {signIn}
            </span>
          </p>
        )}
        {view.waitsFor === null ? null : (
          <p className="m-0 pb-2 text-meta text-muted">
            Your answer waits for the link to {view.waitsFor}.
          </p>
        )}
        <div className="-mx-3.5 -mb-3.5 flex flex-wrap items-center gap-2 self-stretch border-t border-line px-3.5 py-2">
          <p className="m-0 min-w-0 flex-1 text-meta text-muted">
            {heardWords(view.who.name, view.questions.length)}
          </p>
          <InContext ask={view.ask} />
          <span className="ml-auto flex flex-none items-center gap-2">
            <MenuButton
              items={items}
              label={SECRETS.more}
              width={240}
              disabled={busy}
            />
            <PressButton
              look="primary"
              glyph={sending ? "busy" : "check"}
              word={SECRETS.keep}
              data-stop=""
              data-need=""
              aria-busy={sending || undefined}
              disabled={replies === null || busy}
              onPress={send}
            />
          </span>
        </div>
        {clearing.confirm}
        {clearingOne.confirm}
      </section>
    </CardFace>
  );
}

export function ProposalDecision({
  view,
  live,
}: {
  readonly view: AskView;
  readonly live: Live;
}) {
  return (
    <Deciding
      asked={{ view, why: view.why ?? "", signIn: null, secrets: false }}
      live={live}
    />
  );
}

function Deciding({
  asked,
  live,
  onAnswered,
}: {
  readonly asked: Asked;
  readonly live: Live;
  readonly onAnswered?: (answered: Answered) => void;
}) {
  const { view } = asked;
  const heading = useId();
  const oneCard = useOneCardTitle();
  const telling = (act: Act) =>
    Promise.resolve(live.act(act)).then(() =>
      act.kind === "answer"
        ? onAnswered?.(goneOf(view, act.replies))
        : undefined,
    );
  const answering = useAnswering(view, telling);
  const { chosen, pressed, held, replies, sent, send, clear } = answering;
  const seat = useCanvasSeat();
  const keys = useCardKeys(useAskKeys(view, answering));
  const foot = useRef<HTMLDivElement>(null);
  const ready = !view.sendsOnPick && replies !== null;
  const wasReady = useRef(false);
  useLayoutEffect(() => {
    const completed = ready && !wasReady.current;
    wasReady.current = ready;
    const row = foot.current;
    if (seat === null || row === null) return;
    const active = row.ownerDocument.activeElement;
    const focus =
      active instanceof HTMLElement &&
      keys.ref.current?.contains(active) &&
      active.closest("[data-question]")
        ? active
        : undefined;
    // A text reply can keep growing after the first keystroke enables Answer.
    if (focus?.matches("textarea")) {
      if (ready) seat.bring(row, focus);
      else seat.bring(focus);
    } else if (completed) seat.bring(row, focus);
  }, [ready, chosen]);
  const clearing = useClearAll(view.clearAll, "press", telling);
  const clearingOne = useClearOne(view.clear, clear);
  const sending = pressed === "send";
  const argument = view.argument;
  if (sent !== null && !held) return <Done answered={answeredOf(view, sent)} />;
  if (asked.secrets)
    return (
      <SecretsAsk
        view={view}
        own={view.who.id === live.here}
        signIn={asked.signIn}
        answering={answering}
        clearingOne={clearingOne}
        clearing={clearing}
      />
    );
  if (proposesSettings(view))
    return (
      <Proposal
        view={view}
        own={view.who.id === live.here}
        answering={answering}
        clearingOne={clearingOne}
        clearing={clearing}
        live={live}
      />
    );
  return (
    <CardFace stop={false}>
      <section
        aria-labelledby={heading}
        data-ask={view.key}
        data-stop={written(view) ? "" : undefined}
        data-need={written(view) ? "" : undefined}
        tabIndex={-1}
        className={cx("flex w-full min-w-0 flex-col gap-3", FOCUS_RING)}
        {...keys}
      >
        {view.who.id === live.here ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <WaitsMark words={written(view) ? WORDS.answer : WORDS.decision} />
            <span className="text-meta text-muted">asked {view.at} ago</span>
          </div>
        ) : (
          <>
            <Asker view={view} />
            <WaitsMark words={written(view) ? WORDS.answer : WORDS.decision} />
          </>
        )}
        <h3
          id={heading}
          className="m-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]"
        >
          {view.title}
        </h3>
        {asked.why === "" ||
        asked.why === view.title ||
        asked.why === oneCard ? null : (
          <p className="m-0 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]">
            {asked.why}
          </p>
        )}
        <AskStanding view={view} />
        {view.questions.map((question, at) => (
          <Question
            key={question.key}
            at={at}
            view={view}
            question={question}
            held={held || sending}
            answering={answering}
          />
        ))}
        {asked.signIn === null ? null : (
          <p className="m-0 text-ui text-ink">
            {WORDS.signIn}{" "}
            <span className="font-mono text-fact [overflow-wrap:anywhere]">
              {asked.signIn}
            </span>
          </p>
        )}
        {view.waitsFor === null ? null : (
          <p className="m-0 text-meta text-muted">
            Your answer waits for the link to {view.waitsFor}.
          </p>
        )}
        <div
          ref={foot}
          className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5"
        >
          {answerable(view, chosen) ? (
            <PressButton
              look="primary"
              glyph={sending ? "busy" : "send"}
              word={replies === null ? unreadyOf(view, chosen) : WORDS.send}
              aria-keyshortcuts="Enter"
              aria-busy={sending || undefined}
              disabled={replies === null || sending || held}
              onPress={send}
            >
              {replies === null ? null : <KeyHint keys="↵" />}
            </PressButton>
          ) : null}
          <PressButton
            look="ghost"
            glyph="x"
            word="Clear"
            title={view.clear.says}
            aria-label={view.clear.says}
            disabled={sending || held || pressed !== null}
            onPress={clearingOne.press}
          />
          {view.clearAll === null ? null : (
            <PressButton
              look="ghost"
              glyph="close_all"
              word={view.clearAll.press}
              disabled={sending || held || pressed !== null}
              onPress={clearing.ask}
            />
          )}
          {clearing.confirm}
          {clearingOne.confirm}
          {argument === null ? null : (
            <ShowPress shown={argument} asker={view.who.name} live={live} />
          )}
          <InContext ask={view.ask} />
        </div>
      </section>
    </CardFace>
  );
}

function Done({ answered }: { readonly answered: Answered }) {
  const heading = useId();
  return (
    <CardFace stop={false}>
      <section
        aria-labelledby={heading}
        className="flex w-full min-w-0 flex-col gap-2"
      >
        <p className="m-0 flex items-center gap-2 text-meta font-semibold text-green">
          <Icon name="check" size={14} />
          {answered.heading}
        </p>
        <h3
          id={heading}
          className="m-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]"
        >
          {answered.question}
        </h3>
        <p className="m-0 text-ui text-muted">{answered.said}</p>
      </section>
    </CardFace>
  );
}

type Seen =
  | { readonly kind: "asked"; readonly asked: Asked }
  | { readonly kind: "answered"; readonly answered: Answered };

const seenOf = (
  live: Live,
  ask: string,
  answered: Answered | null,
): Seen | null => {
  const asked = askedOf(live, ask);
  if (asked !== null) return { kind: "asked", asked };
  const settled = answered ?? settledOf(live, ask);
  return settled === null ? null : { kind: "answered", answered: settled };
};

export function Decided({ ask }: { readonly ask: string }) {
  const [answered, setAnswered] = useState<Answered | null>(null);
  return (
    <Reading
      find={(live) => seenOf(live, ask, answered)}
      missing={noAsk(useLive(), ask)}
    >
      {(seen, live) => {
        if (seen.kind === "answered") return <Done answered={seen.answered} />;
        return (
          <Deciding asked={seen.asked} live={live} onAnswered={setAnswered} />
        );
      }}
    </Reading>
  );
}

export const DrawnDecision = drawn(Decision, ({ props }) => (
  <div
    {...{ [DRAWN_ASK]: props.ask }}
    tabIndex={-1}
    className="min-w-0 outline-none"
  >
    <InItsNote.Provider value={true}>
      <Decided key={props.ask} ask={props.ask} />
    </InItsNote.Provider>
  </div>
));
