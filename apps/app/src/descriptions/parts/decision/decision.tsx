import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";

import { QuestionDetails } from "../../../asks/question-details";
import { Questions } from "../../../asks/question-map";
import { Decision } from "../../../../../../packages/kit/src/parts/decision/decision";
import {
  askPage,
  gardenProposal,
  SETTINGS_SAVE,
  type CallReply,
} from "../../../../../../packages/protocol/src/index";
import {
  answeredBy,
  answeredWords,
  heldWords,
  isLook,
  NOTHING_CHOSEN,
  type Chosen,
} from "../../../../../../packages/view/src/asks";
import type {
  Act,
  AskOptionView,
  AskQuestionView,
  AskView,
  WordsDrawn,
} from "../../../../../../packages/view/src/index";
import { useAnswering, type Answering } from "../../../asks/answering";
import { useHeldHeight } from "../../../asks/held-height";
import { revisionOf } from "../../../asks/selections";
import {
  entersAt,
  QUESTION_FOCUS,
  useAskKeys,
  writesAt,
} from "../../../asks/keys";
import { KeyHint } from "../../../shell/key-hint";
import {
  MaskedField,
  SIGN_IN_AT,
  SignInPart,
  type FieldStop,
} from "../../../asks/sign-in-part";
import { WRITE_KEY } from "../../../shell/keys";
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
import {
  AnswerPress,
  CallFoot,
  callMarks,
  ForAllPresses,
  WaitsForLink,
  ShowPress,
} from "../../../asks/call-parts";
import { SkipPress } from "../../../asks/skip";
import { AskStanding } from "../../../asks/standing";
import { cx, Icon } from "../../../kit/icons";
import { ownAskIn, Reading, settledIn, useLive, type Live } from "../../live";
import { FOCUS_RING, RING_ROUND } from "../../../kit/primitives";
import { FIELD } from "../../../kit/field";
import { GlyphPress } from "../../../kit/glyph-press";
import { menuGroups, MenuButton, type MenuItem } from "../../../kit/menu";
import { useCardKeys, useOneCardTitle } from "../../card";
import { useCanvasSeat } from "../../selection";
import { CardFace, CardTitle } from "../card/card";
import { drawn } from "../drawing";
import { CallHeader, CallSection } from "./call-section";
import { DrawnLook } from "./look";
import { PressButton } from "../../../kit/press-button";
import { HeldSettings } from "../settingrow/held";
import { noAsk } from "../need/need";
import {
  DRAWN_ASK,
  InItsNote,
  useDrawnHere,
  useRevealAsk,
} from "../../asked-about";
import { Drawn, Linked, namedAs } from "../../../transcript/markdown";
import { linksByName } from "../../../../../../packages/protocol/src/index";

type Asked = {
  readonly view: AskView;
  readonly why: string;
  readonly signIn: string | null;
  readonly secrets: boolean;
};

type Answered = {
  readonly version: number;
  readonly heading: string;
  readonly question: string;
  readonly wordsDrawn: WordsDrawn;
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

const questionStop = (
  view: AskView,
  taken: boolean,
  what: string,
  words: string,
) => ({
  role: "group",
  "aria-label": `${what}: ${namedAs(words, view.wordsDrawn)}`,
  "data-need": taken ? undefined : "",
  "data-need-from": view.who.id,
  tabIndex: -1,
});

function Question(props: QuestionProps) {
  const {
    view,
    question,
    at,
    held,
    answering: { pressed },
  } = props;
  const taken = held || (view.sendsOnPick && pressed !== null);
  const words = heldWords(question);
  const single = view.questions.length === 1;
  const body =
    single && words.startsWith(view.title + "\n")
      ? words.slice(view.title.length + 1)
      : words;
  const shown = !single || body !== view.title;
  const details = view.raisedBy === "tend" && body.includes("\t");
  const pressOf = (option: AskOptionView): OptionPress => ({
    sending: view.sendsOnPick && pressed === option.key,
    disabled: taken,
    press: { "data-stop": "" },
    holder: {
      "data-comment-element": `option ${option.label} of question ${at + 1}`,
    },
  });
  return (
    <div
      {...questionStop(
        view,
        taken,
        view.questions.length === 1
          ? "Question"
          : `Question ${at + 1} of ${view.questions.length}`,
        question.words,
      )}
      data-question={at}
      data-stop={question.options.length === 0 ? "" : undefined}
      data-comment-element={`question ${at + 1}`}
      className={cx(
        "flex min-w-0 flex-col gap-2",
        view.questions.length > 1 && QUESTION_FOCUS,
        RING_ROUND,
      )}
    >
      {shown && details && <QuestionDetails text={body} />}
      {shown && !details && (
        <p className="m-0 whitespace-pre-wrap text-ui font-medium text-ink [overflow-wrap:anywhere]">
          <Drawn text={body} drawn={view.wordsDrawn} />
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

const WORDS = {
  decision: "Waits for your decision",
  answer: "Waits for your answer",
  unpicked: "Pick one to answer",
  unwritten: "Write your answer to send it",
  send: "Answer",
} as const;

const answerable = (view: AskView, { chosen, elsewhere }: Answering): boolean =>
  (!view.sendsOnPick &&
    view.questions.some(
      (question) => question.options.length > 0 || question.ownWords !== "none",
    )) ||
  chosen.some(
    (one, at) =>
      !elsewhere[at] && (one.aside !== "none" || one.picked.length > 0),
  );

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
  version: view.version,
  heading: "Answered",
  question: view.title,
  wordsDrawn: view.wordsDrawn,
  said: `You answered: ${answeredWords(view, replies)}.`,
});

const goneOf = (view: AskView, replies: readonly CallReply[]): Answered => {
  const answered = answeredOf(view, replies);
  return {
    ...answered,
    said:
      view.shared === undefined
        ? `${answered.said} It has gone to ${view.who.name}.`
        : answered.said,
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
        version: settled.ask.version,
        heading: settled.closed === "answered" ? "Answered" : "Closed",
        question: view.title,
        wordsDrawn: view.wordsDrawn,
        said: `${view.said}.`,
      };
};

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
    gardenProposal(only.settings) !== null &&
    only.options.length <= 2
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
  written: "Change your words",
  field: "Your words",
  more: "More for this proposal",
  clear: "Clear without answering",
} as const;

const toItsPresses = entersAt((question) =>
  question
    .closest("[data-call]")
    ?.querySelector<HTMLElement>("[data-first-press]:not(:disabled)"),
);

type ProposalProps = {
  readonly card: Ref<HTMLElement>;
  readonly view: AskView;
  readonly own: boolean;
  readonly answering: Answering;
  readonly clearingOne: ClearingOne;
  readonly clearing: ClearingAll;
  readonly live: Live;
};

function Proposal({
  card,
  view,
  own,
  answering,
  clearingOne,
  clearing,
  live,
}: ProposalProps) {
  const [writing, setWriting] = useState(false);
  const question = view.questions[0]!;
  const proposed = gardenProposal(question.settings);
  const change = question.options.find((one) => one.label === SETTINGS_SAVE);
  const drop = question.options.find((one) => one !== change);
  const { chosen, pressed, held } = answering;
  const busy = held || pressed !== null;
  const written = chosen[0]?.words ?? "";
  const words =
    (writing || written !== "") && !answering.elsewhere[0] ? written : null;
  const shared = words === null && written !== "";
  const answer = (label: string) => answering.answerWith(0, label, written);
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
    <CardFace ref={card} stop={false}>
      <section
        aria-label={linksByName(view.title)}
        {...callMarks(view)}
        tabIndex={-1}
        className={cx("flex w-full min-w-0 flex-col", FOCUS_RING)}
      >
        <CardTitle
          words={view.title}
          wordsDrawn={view.wordsDrawn}
          byline={bylineOf(view, own, "proposed")}
        />
        <div className="pt-2 empty:hidden">
          <AskStanding view={view} />
        </div>
        <div
          {...questionStop(view, busy, "Proposed", view.title)}
          data-question={0}
          data-stop=""
          className={cx("my-2.5 min-w-0 self-stretch", RING_ROUND)}
          onKeyDown={toItsPresses}
        >
          {proposed === null ? null : (
            <HeldSettings
              settings={proposed}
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
            autoFocus={writing}
            placeholder={PROPOSAL.field}
            disabled={busy}
            className={cx(
              FIELD,
              "my-2.5 h-auto min-h-7 w-full resize-none py-1 field-sizing-content",
            )}
            value={words}
            onChange={(event) => {
              setWriting(true);
              answering.write(0, event.currentTarget.value);
            }}
          />
        )}
        <div className="pt-2 empty:hidden">
          <WaitsForLink view={view} />
        </div>
        <div className="-mx-3.5 -mb-3.5 flex flex-wrap items-center gap-2 self-stretch border-t border-line px-3.5 py-2">
          <div className="relative min-h-5 min-w-0 grow text-meta text-muted">
            <p className={cx("m-0", shared && "invisible")}>
              {change === undefined ? drop?.consequence : PROPOSAL.unwritten}
            </p>
            {shared ? (
              <span
                tabIndex={0}
                data-shared-answer=""
                title={written}
                className="absolute inset-0 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-ink"
              >
                {change === undefined ? `${drop?.consequence ?? ""}\n` : ""}
                {written}
              </span>
            ) : null}
          </div>
          {argument === null ? null : (
            <ShowPress
              shown={argument}
              asker={view.who.name}
              hint={null}
              onAct={live.act}
            />
          )}
          <InContext ask={view.ask} />
          <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {words === null ? (
              <GlyphPress
                glyph="pencil"
                words={written === "" ? PROPOSAL.words : PROPOSAL.written}
                keys={null}
                look="row"
                current={false}
                disabled={busy}
                onPress={() => {
                  setWriting(true);
                  answering.write(0, written);
                }}
              />
            ) : null}
            <MenuButton
              items={items}
              label={PROPOSAL.more}
              width={240}
              disabled={busy}
            />
            <SkipPress call={view.key} />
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
                data-first-press={change === undefined ? "" : undefined}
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
                  act: () => answer(change.label),
                }}
                data-stop=""
                data-first-press=""
                aria-busy={pressed === change.key || undefined}
                disabled={busy}
              />
            )}
          </span>
        </div>
        {clearing.confirm}
        {clearingOne.confirm}
        {answering.asking}
      </section>
    </CardFace>
  );
}

const SECRETS = {
  keep: "Keep",
  more: "More for this ask",
} as const;

const heardWords = (who: string, count: number): string =>
  count === 1
    ? `${who} hears that you typed it, never what it is.`
    : `${who} hears that you typed them, never what they are.`;

const secretStop = (
  view: AskView,
  at: number,
  question: AskQuestionView,
  held: boolean,
): FieldStop => ({
  marks: {
    ...questionStop(view, held, "Secret", question.words),
    "data-question": at,
    "data-stop": "",
    onKeyDown: writesAt,
  },
  hint: <KeyHint keys={WRITE_KEY} />,
  shortcut: WRITE_KEY,
});

function SecretLine({
  view,
  at,
  question,
  chosen,
  held,
  answering,
  onEnter,
  signIn,
}: {
  readonly view: AskView;
  readonly at: number;
  readonly question: AskQuestionView;
  readonly chosen: Chosen;
  readonly held: boolean;
  readonly answering: Pick<Answering, "write">;
  readonly onEnter: () => void;
  readonly signIn: string | null;
}) {
  const field = {
    label: question.words,
    value: chosen.words,
    onChange: (words: string) => answering.write(at, words),
    onEnter,
    held,
    stop: secretStop(view, at, question, held),
  };
  return (
    <div className="border-t border-line px-3.5 py-2.5 first:border-t-0">
      {signIn === null ? (
        <MaskedField {...field} />
      ) : (
        <SignInPart {...field} url={signIn} />
      )}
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
}: Omit<ProposalProps, "card" | "live"> & { readonly signIn: string | null }) {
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
  return (
    <CardFace stop={false}>
      <section
        aria-label={linksByName(view.title)}
        {...callMarks(view)}
        tabIndex={-1}
        className={cx("flex w-full min-w-0 flex-col", FOCUS_RING)}
      >
        <CardTitle
          words={view.title}
          wordsDrawn={view.wordsDrawn}
          byline={bylineOf(view, own, "asked")}
        />
        <div className="pt-2 empty:hidden">
          <AskStanding view={view} />
        </div>
        <div className="-mx-3.5 self-stretch">
          {view.questions.map((question, at) => (
            <SecretLine
              key={question.key}
              view={view}
              at={at}
              question={question}
              chosen={chosen[at] ?? NOTHING_CHOSEN}
              held={busy}
              answering={answering}
              onEnter={send}
              signIn={signIn}
            />
          ))}
        </div>
        <div className="pb-2 empty:hidden">
          <WaitsForLink view={view} />
        </div>
        <div className="-mx-3.5 -mb-3.5 flex flex-wrap items-center gap-2 self-stretch border-t border-line px-3.5 py-2">
          <p className="m-0 min-w-0 flex-1 text-meta text-muted">
            {heardWords(view.who.name, view.questions.length)}
          </p>
          <InContext ask={view.ask} />
          <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {clears.length === 0 ? null : (
              <MenuButton
                items={clears}
                label={SECRETS.more}
                width={240}
                disabled={busy}
              />
            )}
            <SkipPress call={view.key} />
            <PressButton
              look="ghost"
              glyph="x"
              word="Clear"
              title={view.clear.says}
              aria-label={view.clear.says}
              disabled={busy}
              onPress={clearingOne.press}
            />
            <PressButton
              look="primary"
              glyph={sending ? "busy" : "check"}
              word={SECRETS.keep}
              data-stop=""
              aria-busy={sending || undefined}
              disabled={replies === null || busy}
              onPress={send}
            />
          </span>
        </div>
        {clearing.confirm}
        {clearingOne.confirm}
        {answering.asking}
      </section>
    </CardFace>
  );
}

export function AnswerDecision({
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
  const oneCard = useOneCardTitle();
  const telling = (act: Act) =>
    Promise.resolve(live.act(act)).then(() =>
      act.kind === "answer"
        ? onAnswered?.(goneOf(view, act.replies))
        : undefined,
    );
  const answering = useAnswering(view, telling);
  const { chosen, chosenHere, pressed, held, replies, sent, send, clear } =
    answering;
  const seat = useCanvasSeat();
  const keys = useCardKeys(useAskKeys(view, answering));
  const card = useHeldHeight(answering.acts, revisionOf(view));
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
    if (focus?.matches("textarea")) {
      if (ready) seat.bring(row, focus);
      else seat.bring(focus);
    } else if (completed && chosenHere) seat.bring(row, focus);
  }, [ready, chosen]);
  const clearing = useClearAll(view.clearAll, "press", telling);
  const clearingOne = useClearOne(view.clear, clear);
  const sending = pressed === "send";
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
        card={card}
        view={view}
        own={view.who.id === live.here}
        answering={answering}
        clearingOne={clearingOne}
        clearing={clearing}
        live={live}
      />
    );
  return (
    <CardFace ref={card} stop={false}>
      <CallSection
        view={view}
        name={linksByName(view.title)}
        act={live.act}
        header={
          <CallHeader
            view={view}
            own={view.who.id === live.here}
            waits={written(view) ? WORDS.answer : WORDS.decision}
            when={`asked ${view.at} ago`}
          />
        }
        why={
          asked.why === "" || asked.why === view.title || asked.why === oneCard
            ? null
            : asked.why
        }
        stop={view.questions.length === 0}
        ring={FOCUS_RING}
        keys={keys}
      >
        {view.shared === undefined ? <AskStanding view={view} /> : null}
        <Questions view={view} answering={answering}>
          {(question, at) => (
            <Question
              key={question.key}
              at={at}
              view={view}
              question={question}
              held={held || sending}
              answering={answering}
            />
          )}
        </Questions>
        {asked.signIn === null ? null : (
          <p className="m-0 text-ui text-ink">
            {SIGN_IN_AT}{" "}
            <span className="font-mono text-fact [overflow-wrap:anywhere]">
              <Linked text={asked.signIn} />
            </span>
          </p>
        )}
        <WaitsForLink view={view} />
        <CallFoot ref={foot} lined>
          {answerable(view, answering) ? (
            <AnswerPress
              word={
                replies !== null
                  ? WORDS.send
                  : answering.branches === null
                    ? unreadyOf(view, chosen)
                    : `Answer · ${answering.left} left`
              }
              ready={replies !== null}
              going={sending}
              disabled={sending || held}
              onPress={send}
            />
          ) : null}
          <ForAllPresses view={view} keyed answering={answering} />
          <SkipPress call={view.key} />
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
          {answering.asking}
          <InContext ask={view.ask} />
        </CallFoot>
      </CallSection>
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
          <Drawn text={answered.question} drawn={answered.wordsDrawn} />
        </h3>
        <p className="m-0 text-ui text-muted">
          <Linked text={answered.said} />
        </p>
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
  seenLast: number | null,
): Seen | null => {
  const asked = askedOf(live, ask);
  if (asked !== null) return { kind: "asked", asked };
  const settled =
    answered?.version === seenLast ? answered : settledOf(live, ask);
  return settled === null ? null : { kind: "answered", answered: settled };
};

export function Decided({ ask }: { readonly ask: string }) {
  const [answered, setAnswered] = useState<Answered | null>(null);
  const seenLast = useRef<number | null>(null);
  return (
    <Reading
      find={(live) => seenOf(live, ask, answered, seenLast.current)}
      missing={noAsk(useLive(), ask)}
    >
      {(seen, live) => {
        if (seen.kind === "answered") return <Done answered={seen.answered} />;
        const { view } = seen.asked;
        seenLast.current = view.version;
        if (isLook(view)) return <DrawnLook look={view} live={live} />;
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
