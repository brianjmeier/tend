import { useLayoutEffect, useRef } from "react";

import { wordsUnder, type Chosen } from "../../../../packages/view/src/asks";
import type { AskQuestionView } from "../../../../packages/view/src/index";
import type { Answering, Taken } from "./answering";
import { focusKept } from "../kit/use-overlay-focus";
import { FIELD } from "../kit/field";
import { cx, Icon, type IconName } from "../kit/icons";
import { choiceClass, labelledPress } from "../kit/primitives";
import { KeyHint } from "../shell/key-hint";
import { linksByName } from "../../../../packages/protocol/src/index";

const WORDS_UNDER = "Your words";

type WordsProps = {
  readonly at: number;
  readonly question: AskQuestionView;
  readonly chosen: Chosen;
  readonly held: boolean;
  readonly answering: Pick<Answering, "write" | "writeUnder">;
};

export function OptionWords({
  at,
  question,
  chosen,
  held,
  label,
  shortcut,
  answering,
}: WordsProps & { readonly label: string; readonly shortcut: string | null }) {
  if (question.ownWords !== "each option") return null;
  return (
    <textarea
      rows={1}
      data-option-words={label}
      aria-keyshortcuts={shortcut === null ? undefined : `Shift+${shortcut}`}
      title={
        shortcut === null ? undefined : `Add words to ${label} (⇧${shortcut})`
      }
      aria-label={`${WORDS_UNDER} on ${label}`}
      autoComplete="off"
      placeholder={WORDS_UNDER}
      disabled={held}
      className={cx(
        FIELD,
        "h-auto min-h-7 w-full resize-none py-1 field-sizing-content touch:px-3 touch:py-2.5 touch:placeholder:text-faint touch:[[data-question]_&]:rounded-t-none touch:[[data-question]_&]:border-0",
      )}
      value={wordsUnder(chosen, label)}
      onChange={(event) =>
        answering.writeUnder(at, label, event.currentTarget.value)
      }
    />
  );
}

export function QuestionWords({
  at,
  question,
  chosen,
  held,
  className,
  answering,
}: WordsProps & { readonly className: string }) {
  if (question.ownWords === "none" || question.ownWords === "each option")
    return null;
  const masked = question.ownWords === "masked";
  const own = masked ? "Your answer, hidden as you type" : "Your own words";
  return (
    <input
      type={masked ? "password" : "text"}
      aria-label={`${own}: ${linksByName(question.words)}`}
      autoComplete="off"
      spellCheck={masked ? false : undefined}
      data-question-words=""
      placeholder={own}
      aria-keyshortcuts="W"
      disabled={held}
      className={cx(FIELD, className)}
      value={chosen.words}
      onChange={(event) => answering.write(at, event.currentTarget.value)}
    />
  );
}

export const OWN_ANSWER = "My own answer";

export const LEAVE_OUT = "Leave this one out";

type AsideProps = {
  readonly at: number;
  readonly alone: boolean;
  readonly question: AskQuestionView;
  readonly chosen: Chosen;
  readonly held: boolean;
  readonly className: string;
  readonly answering: Pick<Answering, "chooseAside" | "elsewhere" | "writeOwn">;
};

function AsideChoice({
  taken,
  on,
  held,
  glyph,
  word,
  answer,
  shortcut,
  onChoose,
}: {
  readonly taken: Taken;
  readonly on: boolean;
  readonly held: boolean;
  readonly glyph: IconName;
  readonly word: string;
  readonly answer: string;
  readonly shortcut: string | null;
  readonly onChoose: () => void;
}) {
  const shared = useRef<HTMLSpanElement>(null);
  return (
    <button
      type="button"
      role="radio"
      data-aside={taken}
      aria-keyshortcuts={shortcut ?? undefined}
      aria-checked={on}
      disabled={held}
      aria-label={answer === "" ? word : `${word}: ${answer}`}
      title={answer || undefined}
      className={cx(
        on ? cx(choiceClass(true), "press-label") : labelledPress("ghost"),
        answer !== "" && "grow",
      )}
      onClick={onChoose}
      onKeyDown={(event) => {
        const words = shared.current;
        if (!words) return;
        const distance =
          event.key === "ArrowDown"
            ? 24
            : event.key === "ArrowUp"
              ? -24
              : event.key === "PageDown"
                ? words.clientHeight
                : event.key === "PageUp"
                  ? -words.clientHeight
                  : event.key === "End"
                    ? words.scrollHeight
                    : event.key === "Home"
                      ? -words.scrollHeight
                      : 0;
        if (distance === 0) return;
        event.preventDefault();
        event.stopPropagation();
        words.scrollTop += distance;
      }}
    >
      <Icon name={glyph} size={14} />
      {answer === "" ? (
        word
      ) : (
        <span className="relative grow text-left">
          <span className="invisible">{word}</span>
          <span
            ref={shared}
            data-shared-answer=""
            className="absolute inset-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {answer}
          </span>
        </span>
      )}
      {shortcut === null ? null : <KeyHint keys={shortcut} />}
    </button>
  );
}

export const useAnswerField = () => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const requested = useRef(false);
  useLayoutEffect(() => {
    if (requested.current) focusKept(ref.current);
    requested.current = false;
  });
  const request = () => {
    if (ref.current) focusKept(ref.current);
    else requested.current = true;
  };
  return { ref, request };
};

export function AsideChoices({
  at,
  alone,
  question,
  chosen,
  held,
  className,
  answering,
}: AsideProps) {
  const field = useAnswerField();
  if (question.asides === "none") return null;
  const taken = chosen.aside;
  const elsewhere = answering.elsewhere[at];
  return (
    <div
      data-asides={at}
      className={cx("flex min-w-0 flex-col gap-1.5", className)}
    >
      <div
        role="radiogroup"
        aria-label={`Instead of an option: ${linksByName(question.words)}`}
        className="flex min-w-0 flex-wrap gap-1.5"
      >
        <AsideChoice
          taken="own"
          on={taken === "own"}
          held={held}
          glyph="pencil"
          word={OWN_ANSWER}
          answer={taken === "own" && elsewhere ? chosen.words : ""}
          shortcut="W"
          onChoose={() => {
            field.request();
            answering.chooseAside(at, "own");
          }}
        />
        {alone ? null : (
          <AsideChoice
            taken="out"
            on={taken === "out"}
            held={held}
            glyph="minus"
            word={LEAVE_OUT}
            answer=""
            shortcut={null}
            onChoose={() => answering.chooseAside(at, "out")}
          />
        )}
      </div>
      {taken === "own" && !elsewhere ? (
        <textarea
          rows={1}
          data-aside-words="own"
          aria-keyshortcuts="W"
          aria-label={`Your answer: ${linksByName(question.words)}`}
          autoComplete="off"
          ref={field.ref}
          placeholder="Your answer"
          disabled={held}
          className={cx(
            FIELD,
            "h-auto min-h-7 w-full resize-none py-1 field-sizing-content",
          )}
          value={chosen.words}
          onChange={(event) =>
            answering.writeOwn(at, event.currentTarget.value)
          }
        />
      ) : null}
    </div>
  );
}
