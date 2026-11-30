import { useState } from "react"

import { Answered } from "../../../../../../packages/kit/src/parts/answered/answered"
import { answeredBy, type AnsweredOptionView, type AnsweredQuestionView, type AnsweredView } from "../../../../../../packages/view/src/asks"
import { cx, Icon } from "../../../kit/icons"
import { helpersOf, Reading, tendyIn, type Live } from "../../live"
import { insideOf } from "../asks/asks"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

type Reach = "own" | "inside"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const YOUR_ANSWER = "Your answer"

const answeredIn = (live: Live, reach: Reach): readonly AnsweredView[] | null => {
  const tendy = tendyIn(live.data, live.here)
  if (tendy === null) return null
  const own = [tendy.id, ...helpersOf(live.data, tendy.id)]
  return answeredBy(live.data, reach === "inside" ? [...own, ...insideOf(live.data, tendy.id, new Set(own))] : own, live.now)
}

function Marked() {
  return (
    <span className="flex items-center gap-1.5 text-meta font-semibold text-ink">
      <Icon name="check" size={13} />
      {YOUR_ANSWER}
    </span>
  )
}

function Option({ option }: { readonly option: AnsweredOptionView }) {
  return (
    <li data-answered-option={option.picked ? "picked" : "other"} className={cx("flex min-w-0 flex-col gap-1 rounded-card border px-3 py-2.5", option.picked ? "border-accent bg-accent-wash" : "border-line bg-card")}>
      {option.picked ? <Marked /> : null}
      <span className="text-ui font-semibold text-ink [overflow-wrap:anywhere]">{option.label}</span>
      {option.consequence === "" ? null : <span className="text-meta text-muted [overflow-wrap:anywhere]">{option.consequence}</span>}
    </li>
  )
}

function Asked({ view, question }: { readonly view: AnsweredView; readonly question: AnsweredQuestionView }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {view.questions.length > 1 || question.words !== view.title ? <p className="m-0 text-ui font-medium text-ink [overflow-wrap:anywhere]">{question.words}</p> : null}
      {question.options.length === 0 ? null : (
        <ul className="m-0 grid min-w-0 list-none grid-cols-1 gap-2 p-0">
          {question.options.map((option) => (
            <Option key={option.key} option={option} />
          ))}
        </ul>
      )}
      {question.reply === null ? null : (
        <div data-answered-reply="" className="flex min-w-0 flex-col gap-1 rounded-card border border-accent bg-accent-wash px-3 py-2.5">
          <Marked />
          <span className="text-ui text-ink [overflow-wrap:anywhere]">{question.reply}</span>
        </div>
      )}
    </div>
  )
}

function Line({ view, own }: { readonly view: AnsweredView; readonly own: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <li data-answered-line={view.title} className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-card px-3 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-ui font-semibold text-ink [overflow-wrap:anywhere]">{view.title}</span>
          {open ? null : <span className="text-ui text-ink [overflow-wrap:anywhere]">You answered: {view.answer}</span>}
          <span className="flex min-w-0 flex-wrap gap-x-2 text-meta text-muted">
            {own ? null : <span>{view.who.name} asked</span>}
            <span>{view.at}</span>
          </span>
        </span>
        <PressButton look="plain" glyph={open ? "x" : "chevron_d"} word={open ? "Close" : "Open"} onPress={() => setOpen(!open)} />
      </div>
      {open ? (
        <div className="flex min-w-0 flex-col gap-3">
          {view.why === null ? null : <p className="m-0 max-w-[72ch] text-ui text-muted [overflow-wrap:anywhere]">{view.why}</p>}
          {view.questions.map((question) => (
            <Asked key={question.key} view={view} question={question} />
          ))}
        </div>
      ) : null}
    </li>
  )
}

function Answers({ answered, live }: { readonly answered: readonly AnsweredView[]; readonly live: Live }) {
  if (answered.length === 0) return null
  return (
    <ul data-answered="" className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
      {answered.map((view) => (
        <Line key={view.key} view={view} own={view.who.id === live.here} />
      ))}
    </ul>
  )
}

export const DrawnAnswered = drawn(Answered, ({ props }) => (
  <Reading find={(live) => answeredIn(live, props.reach)} missing={NOT_HERE}>
    {(answered, live) => <Answers answered={answered} live={live} />}
  </Reading>
))
