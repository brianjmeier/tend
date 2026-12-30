import { useId } from "react";

import { gardenProposal } from "../../../../packages/protocol/src/index";
import {
  heldWords,
  NOTHING_CHOSEN,
  type Chosen,
} from "../../../../packages/view/src/asks";
import type {
  Act,
  AskOptionView,
  AskQuestionView,
  AskView,
} from "../../../../packages/view/src/index";
import {
  glyphOf,
  useAnswering,
  type Answering,
  type HeldDrawing,
} from "./answering";
import { QUESTION_FOCUS, useAskKeys } from "./keys";
import {
  AnswerPress,
  CallFoot,
  ForAllPresses,
  OpenPress,
  WaitsForLink,
} from "./call-parts";
import { CallRow } from "./call-row";
import { ClearPress } from "./clear-all";
import { AsideChoices, OptionWords, QuestionWords } from "./question-words";
import { QuestionDetails } from "./question-details";
import { Opens, Questions } from "./question-map";
import { SkipPress } from "./skip";
import { AskStanding } from "./standing";
import { cx, Icon } from "../kit/icons";
import { Loader } from "../kit/loader";
import { choiceClass } from "../kit/primitives";
import { KeyHint } from "../shell/key-hint";
import { Drawn, namedAs } from "../transcript/markdown";
import { linksByName } from "../../../../packages/protocol/src/index";

export type QuestionProps = {
  readonly view: AskView;
  readonly question: AskQuestionView;
  readonly at: number;
  readonly held: boolean;
  readonly answering: Answering;
};

type Marks = Readonly<Record<`data-${string}`, string | undefined>>;

export type OptionPress = {
  readonly sending: boolean;
  readonly disabled: boolean;
  readonly press: Marks;
  readonly holder: Marks;
};

const OPTIONS_IN_A_ROW = "flex min-w-0 flex-wrap gap-1.5";

const OPTIONS_WITH_WORDS =
  "grid min-w-0 grid-cols-1 gap-2 @min-[520px]/choices:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]";

const isDetailed = (question: AskQuestionView): boolean =>
  question.ownWords === "each option" ||
  question.options.some((option) => option.consequence !== "" || option.lean);

const leanWords = (asker: string): string => `${asker} would take this one.`;

type ChoiceProps = QuestionProps & {
  readonly chosen: Chosen;
  readonly option: AskOptionView;
  readonly detailed: boolean;
  readonly shown: OptionPress;
};

function Choice({
  at,
  question,
  option,
  view,
  detailed,
  shown,
  held,
  chosen,
  answering,
}: ChoiceProps) {
  const id = useId();
  const on = chosen.picked.includes(option.label);
  const shortcut = option.key.length === 1 ? option.key : null;
  const told = [
    option.consequence === "" ? null : `${id}-leads`,
    option.lean ? `${id}-lean` : null,
    option.opens === undefined ? null : `${id}-opens`,
  ].filter((one) => one !== null);
  return (
    <div
      {...shown.holder}
      className="flex min-w-0 flex-col gap-1 touch:gap-0 touch:has-[textarea]:rounded-press touch:has-[textarea]:border touch:has-[textarea]:border-line-strong"
    >
      <button
        {...shown.press}
        type="button"
        data-option={option.key}
        role={question.several ? "checkbox" : "radio"}
        aria-checked={on || shown.sending}
        aria-busy={shown.sending || undefined}
        aria-keyshortcuts={shortcut ?? undefined}
        aria-labelledby={`${id}-name`}
        aria-describedby={told.length === 0 ? undefined : told.join(" ")}
        disabled={shown.disabled}
        className={cx(
          choiceClass(on || shown.sending),
          "touch:has-[+textarea]:rounded-b-none",
          detailed && "flex-1 flex-col items-start justify-center gap-1 py-2",
        )}
        onClick={() => answering.pick(at, option.label)}
      >
        <span className="flex w-full min-w-0 items-center gap-1.5 text-ui font-medium [overflow-wrap:anywhere]">
          {shown.sending ? (
            <Loader />
          ) : (
            <Icon
              name={glyphOf(on, question.several, view.sendsOnPick)}
              size={14}
            />
          )}
          <span id={`${id}-name`} className="min-w-0 flex-1">
            {option.label}
          </span>
          {shortcut === null ? null : <KeyHint keys={shortcut} />}
        </span>
        {option.consequence === "" ? null : (
          <span id={`${id}-leads`} className="text-meta text-muted">
            {linksByName(option.consequence)}
          </span>
        )}
        {option.lean ? (
          <span id={`${id}-lean`} data-lean="" className="text-meta text-faint">
            {leanWords(question.author ?? view.who.name)}
          </span>
        ) : null}
        {option.opens === undefined ? null : (
          <Opens id={`${id}-opens`} words={option.opens} />
        )}
      </button>
      <OptionWords
        at={at}
        question={question}
        chosen={chosen}
        held={held}
        label={option.label}
        shortcut={shortcut}
        answering={answering}
      />
    </div>
  );
}

const UNMARKED: Marks = {};

export function QuestionInputs({
  view,
  question,
  at,
  held,
  answering,
  rows: Rows,
  pressOf,
  hint,
}: QuestionProps & {
  readonly rows: HeldDrawing | null;
  readonly pressOf: (option: AskOptionView, index: number) => OptionPress;
  readonly hint: string | null;
}) {
  const chosen = answering.chosen[at] ?? NOTHING_CHOSEN;
  const proposed = gardenProposal(question.settings);
  const detailed = isDetailed(question);
  const fields = { at, question, chosen, held, answering };
  return (
    <>
      {proposed === null || Rows === null ? null : (
        <Rows
          settings={proposed}
          chosen={chosen}
          onHold={(row, value) => answering.hold(at, row, value)}
          frame="boxed"
        />
      )}
      {hint === null ? null : (
        <p className="m-0 text-meta text-muted">{hint}</p>
      )}
      {question.options.length === 0 ? null : (
        <div className="@container/choices min-w-0">
          <div
            role={question.several ? "group" : "radiogroup"}
            aria-label={namedAs(question.words, view.wordsDrawn)}
            className={detailed ? OPTIONS_WITH_WORDS : OPTIONS_IN_A_ROW}
          >
            {question.options.map((option, index) => (
              <Choice
                key={option.key}
                {...fields}
                view={view}
                option={option}
                detailed={detailed}
                shown={pressOf(option, index)}
              />
            ))}
          </div>
        </div>
      )}
      <AsideChoices
        {...fields}
        alone={view.questions.length === 1}
        held={held || (view.sendsOnPick && answering.pressed !== null)}
        className=""
      />
      <QuestionWords {...fields} className="w-full" />
    </>
  );
}

function QuestionBlock(
  props: QuestionProps & { readonly rows: HeldDrawing | null },
) {
  const {
    view: ask,
    question,
    at,
    held,
    rows: Rows,
    answering: { pressed },
  } = props;
  const [first = "", ...rest] = (
    Rows === null ? question.words : heldWords(question)
  ).split("\n");
  const head = first === ask.title || first === "" ? null : first;
  const under = rest.join("\n").trim();
  const details = ask.raisedBy === "tend" && under.includes("\t");
  const pressOf = (option: AskOptionView): OptionPress => ({
    sending: ask.sendsOnPick && pressed === option.key && !held,
    disabled:
      held || (ask.sendsOnPick && pressed !== null && pressed !== option.key),
    press: UNMARKED,
    holder: UNMARKED,
  });
  return (
    <div
      data-ask-question={question.key}
      data-question={at}
      tabIndex={-1}
      className={cx(
        "flex min-w-0 flex-col gap-1.5 py-2 first:pt-1 last:pb-0",
        ask.questions.length > 1 && QUESTION_FOCUS,
      )}
    >
      {head === null ? null : (
        <p className="m-0 break-words text-ui font-medium text-ink">
          <Drawn text={head} drawn={ask.wordsDrawn} />
        </p>
      )}
      {details && <QuestionDetails text={under} />}
      {!details && under !== "" && (
        <p className="m-0 whitespace-pre-wrap break-words text-meta text-muted">
          <Drawn text={under} drawn={ask.wordsDrawn} />
        </p>
      )}
      <QuestionInputs
        {...props}
        pressOf={pressOf}
        hint={question.several ? "Pick any that apply." : null}
      />
    </div>
  );
}

export function AskCard({
  ask,
  onAct,
  opens,
  rows,
}: {
  readonly ask: AskView;
  readonly onAct: (act: Act) => Promise<void> | void;
  readonly opens: boolean;
  readonly rows: HeldDrawing | null;
}) {
  const answering = useAnswering(ask, onAct);
  const { chosen, pressed, held, replies, send, clear } = answering;
  const sendable =
    (!ask.sendsOnPick && ask.questions.length > 0) ||
    chosen.some((one) => one.aside !== "none" || one.picked.length > 0);
  const left = ask.questions.length > 1 ? answering.left : 0;
  return (
    <>
      <CallRow
        view={ask}
        why={ask.why}
        act={onAct}
        framed={false}
        stop={false}
        keys={useAskKeys(ask, answering)}
      >
        {ask.shared === undefined ? <AskStanding view={ask} /> : null}
        <div className="flex min-w-0 flex-col divide-y divide-line touch:px-0.5">
          <Questions view={ask} answering={answering}>
            {(question, at) => (
              <QuestionBlock
                key={question.key}
                view={ask}
                question={question}
                at={at}
                held={held}
                answering={answering}
                rows={rows}
              />
            )}
          </Questions>
        </div>
        <WaitsForLink view={ask} />
        <CallFoot ref={null} lined>
          {sendable ? (
            <AnswerPress
              word={left === 0 ? "Send answer" : `Send answer · ${left} left`}
              ready={replies !== null}
              going={pressed === "send" && !held}
              disabled={held || pressed !== null}
              onPress={send}
            />
          ) : null}
          <ForAllPresses view={ask} keyed answering={answering} />
          <SkipPress call={ask.key} />
          <ClearPress
            clear={ask.clear}
            run={clear}
            disabled={held || pressed !== null}
          />
          {opens ? <OpenPress view={ask} onAct={onAct} /> : null}
        </CallFoot>
      </CallRow>
      {answering.asking}
    </>
  );
}
