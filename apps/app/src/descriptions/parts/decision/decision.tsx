import { useId, useState, type KeyboardEvent } from "react"

import { Decision } from "../../../../../../packages/kit/src/parts/decision/decision"
import type { AskReply } from "../../../../../../packages/protocol/src/index"
import { NOTHING_CHOSEN, type Chosen } from "../../../../../../packages/view/src/asks"
import type { Act, AskQuestionView, AskView } from "../../../../../../packages/view/src/index"
import { useAnswering } from "../../../asks/answering"
import { Sprite } from "../../../face/sprite"
import { RoleChip } from "../../../regions/role-chip"
import { cx, Icon } from "../../../kit/icons"
import { askIn, Reading, type Live } from "../../live"
import { FOCUS_RING } from "../../../kit/primitives"
import { CardFace } from "../card/card"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { NeedBox, noAsk, WaitsMark } from "../need/need"

type Asked = { readonly view: AskView; readonly why: string; readonly choice: boolean }

type Answered = { readonly question: string; readonly words: string; readonly to: string }

const askedOf = (live: Live, id: string): Asked | null => {
  const view = askIn(live, id)
  const ask = live.data.asks.find((one) => one.id === id)
  return view === null || ask === undefined ? null : { view, why: ask.context, choice: ask.field.kind === "choice" }
}

const replyWords = (reply: AskReply, question: AskQuestionView): string => {
  if (reply.kind === "picked") return reply.labels.join(", ")
  return question.ownWords === "masked" ? "your own words, kept hidden" : reply.words
}

const answeredWords = (view: AskView, replies: readonly AskReply[]): string => replies.map((reply, at) => replyWords(reply, view.questions[at]!)).join("; ")

const glyphOf = (on: boolean, several: boolean): "check" | "square" | "circle" => {
  if (on) return "check"
  return several ? "square" : "circle"
}

const tagOf = (target: EventTarget): string => (target instanceof HTMLElement ? target.tagName : "")

function Choices({ view, question, chosen, held, onPick, onWords }: { readonly view: AskView; readonly question: AskQuestionView; readonly chosen: Chosen; readonly held: boolean; readonly onPick: (label: string) => void; readonly onWords: (words: string) => void }) {
  const shown = view.questions.length > 1 || question.words !== view.title
  const own = question.ownWords === "masked" ? "Your answer, hidden as you type" : "Your own words"
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {shown ? <p className="m-0 text-ui font-medium text-ink">{question.words}</p> : null}
      {question.options.length === 0 ? null : (
        <div role={question.several ? "group" : "radiogroup"} aria-label={question.words} className="grid min-w-0 grid-cols-1 gap-2 @min-[520px]/decision:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
          {question.options.map((option) => {
            const on = chosen.picked.includes(option.label)
            return (
              <button
                key={option.key}
                type="button"
                role={question.several ? "checkbox" : "radio"}
                aria-checked={on}
                disabled={held}
                className={cx("flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-card border bg-card px-3 py-2.5 text-left disabled:cursor-default disabled:opacity-60", on ? "border-accent bg-accent-wash ring-1 ring-accent" : "border-line enabled:hover:border-line-strong", FOCUS_RING)}
                onClick={() => onPick(option.label)}
              >
                <span className="flex items-center gap-2 text-ui font-semibold text-ink">
                  <Icon name={glyphOf(on, question.several)} size={14} />
                  {option.label}
                </span>
                {option.consequence === "" ? null : <span className="text-meta text-muted">{option.consequence}</span>}
                {option.lean ? <span className="text-meta text-faint">{view.who.name} would take this one.</span> : null}
              </button>
            )
          })}
        </div>
      )}
      {question.ownWords === "none" ? null : (
        <input
          type={question.ownWords === "masked" ? "password" : "text"}
          aria-label={`${own}: ${question.words}`}
          autoComplete="off"
          placeholder={own}
          disabled={held}
          value={chosen.words}
          className={cx("h-7 w-full min-w-0 rounded-press border border-line-strong bg-card px-2 text-ui text-ink outline-none touch:min-h-11", FOCUS_RING)}
          onChange={(event) => onWords(event.currentTarget.value)}
        />
      )}
    </div>
  )
}

function Asker({ view }: { readonly view: AskView }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 text-meta text-muted">
      <Sprite palette={view.who.palette} size="asker" pose="attentive" ahead={null} />
      <span className="truncate font-medium text-ink">{view.who.name}</span>
      <RoleChip role={view.who.role} palette={view.who.palette} />
      <span className="min-w-0 truncate">asked {view.at} ago</span>
    </div>
  )
}

const answeredOf = (view: AskView, replies: readonly AskReply[]): Answered => ({ question: view.title, words: answeredWords(view, replies), to: view.who.name })

function Deciding({ asked, live, onAnswered }: { readonly asked: Asked; readonly live: Live; readonly onAnswered: (answered: Answered) => void }) {
  const { view } = asked
  const heading = useId()
  const telling = (act: Act) => Promise.resolve(live.act(act)).then(() => (act.kind === "answer" ? onAnswered(answeredOf(view, act.replies)) : undefined))
  const { chosen, pressed, held, replies, sent, choose, write, send, dismiss } = useAnswering(view, telling)
  const sending = pressed === "send"
  if (sent !== null && !held) return <Done answered={answeredOf(view, sent)} />
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey || tagOf(event.target) === "TEXTAREA") return
    event.preventDefault()
    send()
  }
  return (
    <CardFace>
      <section aria-labelledby={heading} className="@container/decision flex w-full min-w-0 flex-col gap-3" onKeyDown={onKeyDown}>
        <Asker view={view} />
        <WaitsMark words="Waits for your decision" />
        <h3 id={heading} className="m-0 text-page-heading font-semibold text-ink">
          {view.title}
        </h3>
        {asked.why === "" || asked.why === view.title ? null : <p className="m-0 max-w-[72ch] text-ui text-muted">{asked.why}</p>}
        {view.questions.map((question, at) => (
          <Choices
            key={question.key}
            view={view}
            question={question}
            chosen={chosen[at] ?? NOTHING_CHOSEN}
            held={held || sending}
            onPick={(label) => choose(at, label)}
            onWords={(words) => write(at, words)}
          />
        ))}
        {view.waitsFor === null ? null : <p className="m-0 text-meta text-muted">Your answer waits for the link to {view.waitsFor}.</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <PressButton look="primary" glyph={sending ? "busy" : "check"} word={replies === null ? "Pick one to answer" : "Answer"} aria-busy={sending || undefined} disabled={replies === null || sending || held} onPress={send} />
          {dismiss === null ? null : <PressButton look="plain" glyph="x" word="Dismiss" disabled={sending || held} onPress={dismiss} />}
          <span className="text-meta text-muted">{replies === null ? "Nothing is picked for you." : "Enter answers with what you picked."}</span>
        </div>
      </section>
    </CardFace>
  )
}

function Done({ answered }: { readonly answered: Answered }) {
  const heading = useId()
  return (
    <CardFace>
      <section aria-labelledby={heading} className="flex w-full min-w-0 flex-col gap-2">
        <p className="m-0 flex items-center gap-2 text-meta font-semibold text-green">
          <Icon name="check" size={14} />
          Answered
        </p>
        <h3 id={heading} className="m-0 text-page-heading font-semibold text-ink">
          {answered.question}
        </h3>
        <p className="m-0 text-ui text-muted">
          {`You answered: ${answered.words}.`} <span>It has gone to {answered.to}.</span>
        </p>
      </section>
    </CardFace>
  )
}

type Seen = { readonly kind: "asked"; readonly asked: Asked } | { readonly kind: "answered"; readonly answered: Answered }

const seenOf = (live: Live, ask: string, answered: Answered | null): Seen | null => {
  const asked = askedOf(live, ask)
  if (asked !== null) return { kind: "asked", asked }
  return answered === null ? null : { kind: "answered", answered }
}

function Decided({ ask }: { readonly ask: string }) {
  const [answered, setAnswered] = useState<Answered | null>(null)
  return (
    <Reading find={(live) => seenOf(live, ask, answered)} missing={noAsk(ask)}>
      {(seen, live) => {
        if (seen.kind === "answered") return <Done answered={seen.answered} />
        return seen.asked.choice ? <Deciding asked={seen.asked} live={live} onAnswered={setAnswered} /> : <NeedBox ask={seen.asked.view} live={live} />
      }}
    </Reading>
  )
}

export const DrawnDecision = drawn(Decision, ({ props }) => <Decided ask={props.ask} />)
