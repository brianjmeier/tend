import { wordsUnder, type Chosen } from "../../../../packages/view/src/asks";
import type { AskQuestionView } from "../../../../packages/view/src/index";
import type { Answering, Taken } from "./answering";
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

export const SKIP_QUESTION = "Skip question";

const ASIDES: Readonly<
  Record<
    Taken,
    {
      readonly key: string;
      readonly word: string;
      readonly glyph: IconName;
      readonly field: string;
    }
  >
> = {
  skip: { key: "S", word: SKIP_QUESTION, glyph: "skip", field: WORDS_UNDER },
  own: {
    key: "W",
    word: "My own answer",
    glyph: "pencil",
    field: "Your answer",
  },
};

const TAKEN: readonly Taken[] = ["skip", "own"];

type AsideProps = {
  readonly at: number;
  readonly question: AskQuestionView;
  readonly chosen: Chosen;
  readonly held: boolean;
  readonly className: string;
  readonly answering: Pick<Answering, "aside" | "writeAside">;
};

export function AsideChoices({
  at,
  question,
  chosen,
  held,
  className,
  answering,
}: AsideProps) {
  if (question.asides === "none") return null;
  const taken = chosen.aside;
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
        {TAKEN.map((one) => (
          <button
            key={one}
            type="button"
            role="radio"
            data-aside={one}
            aria-keyshortcuts={ASIDES[one].key}
            aria-checked={taken === one}
            disabled={held}
            className={
              taken === one
                ? cx(choiceClass(true), "press-label")
                : labelledPress("ghost")
            }
            onClick={() => answering.aside(at, one)}
          >
            <Icon name={ASIDES[one].glyph} size={14} />
            {ASIDES[one].word}
            <KeyHint keys={ASIDES[one].key} />
          </button>
        ))}
      </div>
      {taken === "none" ? null : (
        <textarea
          key={taken}
          rows={1}
          data-aside-words={taken}
          aria-keyshortcuts={taken === "skip" ? "Shift+S" : "W"}
          aria-label={`${ASIDES[taken].field}: ${linksByName(question.words)}`}
          autoComplete="off"
          autoFocus={taken === "own"}
          placeholder={ASIDES[taken].field}
          disabled={held}
          className={cx(
            FIELD,
            "h-auto min-h-7 w-full resize-none py-1 field-sizing-content",
          )}
          value={taken === "skip" ? chosen.skipWords : chosen.words}
          onChange={(event) =>
            answering.writeAside(at, taken, event.currentTarget.value)
          }
        />
      )}
    </div>
  );
}
