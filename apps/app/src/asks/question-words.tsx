import type { KeyboardEvent } from "react"

import { wordsUnder, type Chosen } from "../../../../packages/view/src/asks"
import type { AskQuestionView } from "../../../../packages/view/src/index"
import type { Answering, Taken } from "./answering"
import { FIELD } from "../kit/field"
import { cx, Icon, type IconName } from "../kit/icons"
import { choiceClass } from "../kit/primitives"

const WORDS_UNDER = "Your words"

type WordsProps = {
  readonly at: number
  readonly question: AskQuestionView
  readonly chosen: Chosen
  readonly held: boolean
  readonly answering: Pick<Answering, "write" | "writeUnder" | "entered">
}

export function OptionWords({ at, question, chosen, held, label, answering }: WordsProps & { readonly label: string }) {
  if (question.ownWords !== "each option") return null
  const entered = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    answering.entered(at, label)
  }
  return (
    <textarea
      rows={1}
      data-option-words={label}
      aria-label={`${WORDS_UNDER} on ${label}`}
      autoComplete="off"
      placeholder={WORDS_UNDER}
      disabled={held}
      className={cx(FIELD, "h-auto min-h-7 w-full resize-none py-1 field-sizing-content touch:px-3 touch:py-2.5 touch:placeholder:text-faint touch:[[data-question]_&]:rounded-t-none touch:[[data-question]_&]:border-0")}
      value={wordsUnder(chosen, label)}
      onChange={(event) => answering.writeUnder(at, label, event.currentTarget.value)}
      onKeyDown={entered}
    />
  )
}

export function QuestionWords({ at, question, chosen, held, className, answering }: WordsProps & { readonly className: string }) {
  if (question.ownWords === "none" || question.ownWords === "each option") return null
  const masked = question.ownWords === "masked"
  const own = masked ? "Your answer, hidden as you type" : "Your own words"
  return (
    <input
      type={masked ? "password" : "text"}
      aria-label={`${own}: ${question.words}`}
      autoComplete="off"
      spellCheck={masked ? false : undefined}
      placeholder={own}
      disabled={held}
      className={cx(FIELD, className)}
      value={chosen.words}
      onChange={(event) => answering.write(at, event.currentTarget.value)}
    />
  )
}

const ASIDES: Readonly<Record<Taken, { readonly word: string; readonly glyph: IconName; readonly field: string }>> = {
  skip: { word: "Skip", glyph: "skip", field: WORDS_UNDER },
  own: { word: "My own answer", glyph: "pencil", field: "Your answer" },
}

const TAKEN: readonly Taken[] = ["skip", "own"]

type AsideProps = {
  readonly at: number
  readonly question: AskQuestionView
  readonly chosen: Chosen
  readonly held: boolean
  readonly className: string
  readonly answering: Pick<Answering, "aside" | "writeAside" | "send">
}

export function AsideChoices({ at, question, chosen, held, className, answering }: AsideProps) {
  if (question.asides === "none") return null
  const taken = chosen.aside
  const entered = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    answering.send()
  }
  return (
    <div data-asides={at} className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <div role="radiogroup" aria-label={`Instead of an option: ${question.words}`} className="flex min-w-0 flex-wrap gap-1.5">
        {TAKEN.map((one) => (
          <button key={one} type="button" role="radio" data-aside={one} aria-checked={taken === one} disabled={held} className={choiceClass(taken === one)} onClick={() => answering.aside(at, one)}>
            <Icon name={ASIDES[one].glyph} size={14} />
            {ASIDES[one].word}
          </button>
        ))}
      </div>
      {taken === "none" ? null : (
        <textarea
          key={taken}
          rows={1}
          data-aside-words={taken}
          aria-label={`${ASIDES[taken].field}: ${question.words}`}
          autoComplete="off"
          autoFocus={taken === "own"}
          placeholder={ASIDES[taken].field}
          disabled={held}
          className={cx(FIELD, "h-auto min-h-7 w-full resize-none py-1 field-sizing-content")}
          value={chosen.words}
          onChange={(event) => answering.writeAside(at, taken, event.currentTarget.value)}
          onKeyDown={entered}
        />
      )}
    </div>
  )
}
