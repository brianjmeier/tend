import { useId, useState, type KeyboardEvent } from "react"

import { Decision } from "../../../../../../packages/kit/src/parts/decision/decision"
import { askPage, type AskReply } from "../../../../../../packages/protocol/src/index"
import { NOTHING_CHOSEN, wordsUnder, type Chosen } from "../../../../../../packages/view/src/asks"
import type { Act, AskQuestionView, AskView, ShownPage } from "../../../../../../packages/view/src/index"
import { glyphOf, ownWordsLabel, tagOf, useAnswering } from "../../../asks/answering"
import { useClearAll, useClearOne } from "../../../asks/clear-all"
import { OptionWords } from "../../../asks/option-words"
import { AskStanding } from "../../../asks/standing"
import { useShowWords } from "../../../asks/shown-page"
import { Sprite } from "../../../face/sprite"
import { FIELD } from "../../../kit/field"
import { Loader } from "../../../kit/loader"
import { RoleChip } from "../../../kit/role-chip"
import { cx, Icon } from "../../../kit/icons"
import { ownAskIn, Reading, useLive, type Live } from "../../live"
import { FOCUS_RING } from "../../../kit/primitives"
import { CardFace } from "../card/card"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { noAsk, WaitsMark } from "../need/need"

type Asked = { readonly view: AskView; readonly why: string; readonly signIn: string | null }

type Answered = { readonly question: string; readonly words: string; readonly to: string }

const askedOf = (live: Live, id: string): Asked | null => {
  const view = ownAskIn(live, id)
  const ask = live.data.asks.find((one) => one.id === id)
  return view === null || ask === undefined ? null : { view, why: view.why ?? "", signIn: askPage(ask.field) }
}

const replyWords = (reply: AskReply, question: AskQuestionView): string => {
  if (reply.kind === "picked") return reply.labels.join(", ")
  if (reply.kind === "chosen") return reply.words.trim() === "" ? reply.label : `${reply.label}, “${reply.words.trim()}”`
  return question.ownWords === "masked" ? "your own words, kept hidden" : reply.words
}

const answeredWords = (view: AskView, replies: readonly AskReply[]): string => replies.map((reply, at) => replyWords(reply, view.questions[at]!)).join("; ")

type ChoicesProps = {
  readonly at: number
  readonly view: AskView
  readonly question: AskQuestionView
  readonly chosen: Chosen
  readonly held: boolean
  readonly pressed: string | null
  readonly onPick: (label: string) => void
  readonly onWords: (words: string) => void
  readonly onWordsUnder: (label: string, words: string) => void
  readonly onSend: () => void
}

function Choices({ at, view, question, chosen, held, pressed, onPick, onWords, onWordsUnder, onSend }: ChoicesProps) {
  const eachOption = question.ownWords === "each option"
  const shown = view.questions.length > 1 || question.words !== view.title
  const own = ownWordsLabel(question)
  return (
    <div data-question={at} className="flex min-w-0 flex-col gap-2">
      {shown ? <p className="m-0 text-ui font-medium text-ink">{question.words}</p> : null}
      {question.options.length === 0 ? null : (
        <div role={question.several ? "group" : "radiogroup"} aria-label={question.words} className="grid min-w-0 grid-cols-1 gap-2 @min-[520px]/decision:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
          {question.options.map((option) => {
            const on = chosen.picked.includes(option.label)
            const sending = view.sendsOnPick && pressed === option.key
            return (
              <div key={option.key} className="flex min-w-0 flex-col gap-1">
                <button
                  type="button"
                  data-stop=""
                  data-need={option === question.options[0] ? "" : undefined}
                  role={question.several ? "checkbox" : "radio"}
                  aria-checked={on || sending}
                  aria-busy={sending || undefined}
                  aria-keyshortcuts={option.key}
                  disabled={held || (view.sendsOnPick && pressed !== null)}
                  className={cx("flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-card border bg-card px-3 py-2.5 text-left disabled:cursor-default disabled:opacity-60", on ? "border-accent bg-accent-wash ring-1 ring-accent" : "border-line enabled:hover:border-line-strong", FOCUS_RING)}
                  onClick={() => onPick(option.label)}
                >
                  <span className="flex items-center gap-2 text-ui font-semibold text-ink">
                    {sending ? <Loader /> : <Icon name={glyphOf(on, question.several)} size={14} />}
                    <span className="font-mono text-fact text-muted">{option.key}</span>
                    {option.label}
                  </span>
                  {option.consequence === "" ? null : <span className="text-meta text-muted">{option.consequence}</span>}
                  {option.lean ? <span className="text-meta text-faint">{view.who.name} would take this one.</span> : null}
                </button>
                {eachOption ? <OptionWords label={option.label} words={wordsUnder(chosen, option.label)} disabled={held} onWords={(said) => onWordsUnder(option.label, said)} onEnter={() => (view.sendsOnPick ? onPick(option.label) : onSend())} /> : null}
              </div>
            )
          })}
        </div>
      )}
      {question.ownWords === "none" || eachOption ? null : (
        <input
          type={question.ownWords === "masked" ? "password" : "text"}
          aria-label={`${own}: ${question.words}`}
          autoComplete="off"
          placeholder={own}
          disabled={held}
          value={chosen.words}
          className={cx(FIELD, "w-full")}
          onChange={(event) => onWords(event.currentTarget.value)}
        />
      )}
    </div>
  )
}

function Asker({ view }: { readonly view: AskView }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
      <Sprite palette={view.who.palette} size="asker" pose="attentive" ahead={null} />
      <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{view.who.name}</span>
      <RoleChip role={view.who.role} palette={view.who.palette} />
      <span className="min-w-0">asked {view.at} ago</span>
    </div>
  )
}

const WORDS = {
  decision: "Waits for your decision",
  answer: "Waits for your answer",
  signIn: "Sign in at",
  unpicked: "Pick one to answer",
  unwritten: "Write your answer to send it",
  send: "Answer",
} as const

const OPTIONS = '[role="radio"]:not([disabled]), [role="checkbox"]:not([disabled])'

const STEPPED: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

const nextOption = (at: number, by: 1 | -1, count: number): number => {
  if (at !== -1) return (at + by + count) % count
  return by === 1 ? 0 : count - 1
}

const stepped = (section: HTMLElement, target: EventTarget, by: 1 | -1): boolean => {
  const options = [...section.querySelectorAll<HTMLElement>(OPTIONS)]
  if (options.length === 0) return false
  const at = target instanceof HTMLElement ? options.indexOf(target) : -1
  options[nextOption(at, by, options.length)]?.focus()
  return true
}

const questionAt = (target: EventTarget): number => {
  const held = target instanceof HTMLElement ? target.closest<HTMLElement>("[data-question]") : null
  return held === null ? 0 : Number(held.dataset.question)
}

const answerable = (view: AskView): boolean => !view.sendsOnPick && view.questions.some((question) => question.options.length > 0 || question.ownWords !== "none")

const written = (view: AskView): boolean => view.questions.every((question) => question.options.length === 0)

const unreadyOf = (view: AskView): string => (written(view) ? WORDS.unwritten : WORDS.unpicked)

const answeredOf = (view: AskView, replies: readonly AskReply[]): Answered => ({ question: view.title, words: answeredWords(view, replies), to: view.who.name })

function ShowPress({ shown, asker, live }: { readonly shown: ShownPage; readonly asker: string; readonly live: Live }) {
  const words = useShowWords(shown, asker)
  return <PressButton look="plain" glyph="file" tells={{ ...words, act: () => void live.act(shown.show) }} />
}

function Deciding({ asked, live, onAnswered }: { readonly asked: Asked; readonly live: Live; readonly onAnswered: (answered: Answered) => void }) {
  const { view } = asked
  const heading = useId()
  const telling = (act: Act) => Promise.resolve(live.act(act)).then(() => (act.kind === "answer" ? onAnswered(answeredOf(view, act.replies)) : undefined))
  const { chosen, pressed, held, replies, sent, pick, write, writeUnder, send, clear } = useAnswering(view, telling)
  const clearing = useClearAll(view.clearAll, "press", telling)
  const clearingOne = useClearOne(view.clear, clear)
  const sending = pressed === "send"
  const argument = view.argument
  if (sent !== null && !held) return <Done answered={answeredOf(view, sent)} gone={false} />
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const tag = tagOf(event.target)
    if (event.key === "Enter" && tag !== "TEXTAREA" && tag !== "BUTTON" && !view.sendsOnPick) {
      event.preventDefault()
      return send()
    }
    if (tag === "INPUT" || tag === "TEXTAREA") return
    const by = STEPPED[event.key]
    if (by !== undefined) {
      if (stepped(event.currentTarget, event.target, by)) event.preventDefault()
      return
    }
    const at = questionAt(event.target)
    const lettered = event.key.length !== 1 ? undefined : view.questions[at]?.options.find((option) => option.key === event.key.toUpperCase())
    if (lettered === undefined) return
    event.preventDefault()
    pick(at, lettered.label)
  }
  return (
    <CardFace stop={false}>
      <section aria-labelledby={heading} data-ask={view.key} data-stop={written(view) ? "" : undefined} data-need={written(view) ? "" : undefined} tabIndex={written(view) ? -1 : undefined} className={cx("@container/decision flex w-full min-w-0 flex-col gap-3", written(view) ? FOCUS_RING : "")} onKeyDown={onKeyDown}>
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
        <h3 id={heading} className="m-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">
          {view.title}
        </h3>
        {asked.why === "" || asked.why === view.title ? null : <p className="m-0 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]">{asked.why}</p>}
        <AskStanding view={view} />
        {view.questions.map((question, at) => (
          <Choices
            key={question.key}
            at={at}
            view={view}
            question={question}
            chosen={chosen[at] ?? NOTHING_CHOSEN}
            held={held || sending}
            pressed={pressed}
            onPick={(label) => pick(at, label)}
            onWords={(words) => write(at, words)}
            onWordsUnder={(label, words) => writeUnder(at, label, words)}
            onSend={send}
          />
        ))}
        {asked.signIn === null ? null : (
          <p className="m-0 text-ui text-ink">
            {WORDS.signIn} <span className="font-mono text-fact [overflow-wrap:anywhere]">{asked.signIn}</span>
          </p>
        )}
        {view.waitsFor === null ? null : <p className="m-0 text-meta text-muted">Your answer waits for the link to {view.waitsFor}.</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {answerable(view) ? <PressButton look="primary" glyph={sending ? "busy" : "check"} word={replies === null ? unreadyOf(view) : WORDS.send} aria-busy={sending || undefined} disabled={replies === null || sending || held} onPress={send} /> : null}
          <PressButton look="plain" glyph="x" word="Clear" title={view.clear.says} aria-label={view.clear.says} disabled={sending || held || pressed !== null} onPress={clearingOne.press} />
          {view.clearAll === null ? null : <PressButton look="plain" glyph="close_all" word={view.clearAll.press} disabled={sending || held || pressed !== null} onPress={clearing.ask} />}
          {clearing.confirm}
          {clearingOne.confirm}
          {argument === null ? null : <ShowPress shown={argument} asker={view.who.name} live={live} />}
        </div>
      </section>
    </CardFace>
  )
}

function Done({ answered, gone }: { readonly answered: Answered; readonly gone: boolean }) {
  const heading = useId()
  return (
    <CardFace stop={false}>
      <section aria-labelledby={heading} className="flex w-full min-w-0 flex-col gap-2">
        <p className="m-0 flex items-center gap-2 text-meta font-semibold text-green">
          <Icon name="check" size={14} />
          Answered
        </p>
        <h3 id={heading} className="m-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">
          {answered.question}
        </h3>
        <p className="m-0 text-ui text-muted">
          {`You answered: ${answered.words}.`}
          {gone ? <span> It has gone to {answered.to}.</span> : null}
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

export function Decided({ ask }: { readonly ask: string }) {
  const [answered, setAnswered] = useState<Answered | null>(null)
  return (
    <Reading find={(live) => seenOf(live, ask, answered)} missing={noAsk(useLive(), ask)}>
      {(seen, live) => {
        if (seen.kind === "answered") return <Done answered={seen.answered} gone={true} />
        return <Deciding asked={seen.asked} live={live} onAnswered={setAnswered} />
      }}
    </Reading>
  )
}

export const DrawnDecision = drawn(Decision, ({ props }) => <Decided key={props.ask} ask={props.ask} />)
