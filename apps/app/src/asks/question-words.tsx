import type { KeyboardEvent } from "react"

import { wordsUnder, type Chosen } from "../../../../packages/view/src/asks"
import type { AskQuestionView } from "../../../../packages/view/src/index"
import type { Answering } from "./answering"
import { FIELD } from "../kit/field"
import { cx } from "../kit/icons"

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
