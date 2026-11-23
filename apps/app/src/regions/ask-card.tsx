import { useId, useRef, useState, type KeyboardEvent } from "react"

import { chose, NOTHING_CHOSEN, repliesOf, type Chosen } from "../../../../packages/view/src/asks"
import type { Act, AskQuestionView, AskView } from "../../../../packages/view/src/index"
import { Sprite } from "../face/sprite"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { FOCUS_RING, pressClass } from "../kit/primitives"
import { RoleChip } from "./role-chip"
import { useWaitEnds } from "./wait-ends"

const FACT = "font-mono text-fact text-muted"

const FIELD = cx("h-7 touch:min-h-11 w-full min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

const CHOICE_ON_TOUCH = "touch:h-auto touch:w-full touch:items-start touch:whitespace-normal touch:py-[10px] touch:text-left"

type Cursor = { readonly question: number; readonly option: number }

type Spot = { readonly question: number; readonly option: number; readonly label: string; readonly key: string }

const spotsOf = (ask: AskView): readonly Spot[] => ask.questions.flatMap((question, at) => question.options.map((option, index) => ({ question: at, option: index, label: option.label, key: option.key })))

const tagOf = (target: EventTarget): string => (target instanceof HTMLElement ? target.tagName : "")

const typing = (target: EventTarget): boolean => tagOf(target) === "INPUT" || tagOf(target) === "TEXTAREA"

const glyphOf = (on: boolean, several: boolean): "check" | "square" | "circle" => {
  if (on) return "check"
  return several ? "square" : "circle"
}

type QuestionProps = {
  readonly ask: AskView
  readonly question: AskQuestionView
  readonly at: number
  readonly chosen: Chosen
  readonly cursor: Cursor | null
  readonly held: boolean
  readonly pressed: string | null
  readonly onPick: (at: number, label: string) => void
  readonly onWords: (at: number, words: string) => void
}

function QuestionBlock({ ask, question, at, chosen, cursor, held, pressed, onPick, onWords }: QuestionProps) {
  const shown = ask.questions.length > 1 || question.words !== ask.title
  const words = question.ownWords === "masked" ? "Your answer, hidden as you type" : "Your own words"
  const drawn = useId()
  return (
    <div data-ask-question={question.key} className="mt-2 first:mt-1">
      {shown ? <p className="m-0 whitespace-pre-wrap break-words text-ui text-ink">{question.words}</p> : null}
      {question.several ? <p className="m-0 mt-[2px] text-meta text-muted">Pick any that apply.</p> : null}
      {question.options.length === 0 ? null : (
        <div role={question.several ? "group" : "radiogroup"} aria-label={question.words} className="mt-1 flex flex-wrap items-center gap-1 touch:flex-col touch:items-stretch">
          {question.options.map((option, index) => {
            const on = chosen.picked.includes(option.label)
            const sending = ask.sendsOnPick && pressed === option.key && !held
            const here = cursor !== null && cursor.question === at && cursor.option === index
            const leadsTo = `${drawn}-${option.key}`
            const leads = option.consequence !== ""
            return (
              <div key={option.key} className="contents touch:flex touch:flex-col touch:gap-[2px]">
                <button
                  type="button"
                  data-option={option.key}
                  aria-pressed={ask.sendsOnPick ? undefined : on}
                  aria-busy={sending || undefined}
                  aria-describedby={leads ? leadsTo : undefined}
                  title={leads ? option.consequence : undefined}
                  disabled={held || (ask.sendsOnPick && pressed !== null && pressed !== option.key)}
                  className={cx(pressClass(on ? "primary" : "quiet"), CHOICE_ON_TOUCH, here ? "outline-2 outline-accent" : "")}
                  onClick={() => onPick(at, option.label)}
                >
                  {sending ? (
                    <span className="-mx-[3px] inline-flex">
                      <Loader />
                    </span>
                  ) : (
                    <Icon name={glyphOf(on || ask.sendsOnPick, question.several)} size={14} />
                  )}
                  {option.key} · {option.label}
                </button>
                {leads ? (
                  <p id={leadsTo} className="m-0 hidden px-3 text-meta text-muted touch:block">
                    {option.consequence}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
      {question.ownWords === "none" ? null : (
        <input
          type={question.ownWords === "masked" ? "password" : "text"}
          aria-label={`${words}: ${question.words}`}
          autoComplete="off"
          spellCheck={question.ownWords === "masked" ? false : undefined}
          placeholder={words}
          disabled={held}
          className={cx(FIELD, "mt-1")}
          value={chosen.words}
          onChange={(event) => onWords(at, event.currentTarget.value)}
        />
      )}
    </div>
  )
}

export function AskCard({ ask, onAct, opens }: { readonly ask: AskView; readonly onAct: (act: Act) => Promise<void> | void; readonly opens: boolean }) {
  const latch = useRef<string | null>(null)
  const [pressed, setPressed] = useState<string | null>(null)
  const [chosen, setChosen] = useState<readonly Chosen[]>(() => ask.questions.map(() => NOTHING_CHOSEN))
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const who = ask.who
  const free = () => {
    latch.current = null
    setPressed(null)
  }
  useWaitEnds(ask.waitsFor, free)
  const held = ask.waitsFor !== null
  const replies = repliesOf(ask, chosen)
  const spots = spotsOf(ask)

  const acting = (key: string, act: Act) => {
    if (latch.current !== null || held) return
    latch.current = key
    setPressed(key)
    Promise.resolve(onAct(act)).catch(free)
  }

  const send = () => {
    if (replies !== null) acting("send", { kind: "answer", ask: ask.ask, replies })
  }

  const pick = (at: number, label: string) => {
    const question = ask.questions[at]
    if (question === undefined) return
    if (ask.sendsOnPick) {
      const key = question.options.find((option) => option.label === label)?.key ?? label
      return acting(key, { kind: "answer", ask: ask.ask, replies: [{ kind: "picked", labels: [label] }] })
    }
    setChosen((was) => was.map((one, index) => (index === at ? chose(question, one, label) : one)))
  }

  const wrote = (at: number, words: string) => setChosen((was) => was.map((one, index) => (index === at ? { ...one, words } : one)))

  const step = (by: 1 | -1) => {
    if (spots.length === 0) return
    const now = cursor === null ? -1 : spots.findIndex((spot) => spot.question === cursor.question && spot.option === cursor.option)
    const next = spots[(now + by + spots.length) % spots.length]!
    setCursor({ question: next.question, option: next.option })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === "Enter" && tagOf(event.target) !== "BUTTON") {
      const here = cursor === null ? undefined : spots.find((spot) => spot.question === cursor.question && spot.option === cursor.option)
      event.preventDefault()
      if (ask.sendsOnPick && here !== undefined) return pick(here.question, here.label)
      return send()
    }
    if (typing(event.target)) return
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault()
      return step(1)
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault()
      return step(-1)
    }
    if (event.key === " " && cursor !== null) {
      const here = spots.find((spot) => spot.question === cursor.question && spot.option === cursor.option)
      if (here === undefined) return
      event.preventDefault()
      return pick(here.question, here.label)
    }
    if (event.key.length !== 1) return
    const within = cursor?.question ?? 0
    const found = spots.find((spot) => spot.question === within && spot.key === event.key.toUpperCase())
    if (found === undefined) return
    event.preventDefault()
    setCursor({ question: found.question, option: found.option })
    pick(found.question, found.label)
  }

  const sendable = !ask.sendsOnPick && ask.questions.length > 0
  const dismiss = ask.dismiss
  return (
    <article
      data-ask={ask.key}
      tabIndex={0}
      aria-label={`${who.name} asks: ${ask.title}`}
      aria-keyshortcuts={spots.length === 0 ? undefined : spots.filter((spot) => spot.question === (cursor?.question ?? 0)).map((spot) => spot.key).join(" ")}
      className={cx("grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1", FOCUS_RING)}
      onKeyDown={onKeyDown}
    >
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex h-[18px] min-w-0 items-center gap-2 text-meta text-muted">
          <span className="truncate font-medium text-ink">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 truncate">{who.garden}</span>
          <span className={cx(FACT, "flex-none")}>{ask.at}</span>
        </div>
        <p className="m-0 mt-1 text-ui font-medium text-ink">{ask.title}</p>
        {ask.questions.map((question, at) => (
          <QuestionBlock key={question.key} ask={ask} question={question} at={at} chosen={chosen[at] ?? NOTHING_CHOSEN} cursor={cursor} held={held} pressed={pressed} onPick={pick} onWords={wrote} />
        ))}
        {ask.waitsFor === null ? null : (
          <p role="status" className="m-0 mt-1 flex items-center gap-[6px] text-meta text-muted">
            <span className="text-faint">
              <Icon name="clock" size={14} />
            </span>
            Your answer waits for the link to {ask.waitsFor}.
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {sendable ? (
            <button type="button" aria-busy={(pressed === "send" && !held) || undefined} disabled={held || replies === null || pressed !== null} className={pressClass("primary")} onClick={send}>
              {pressed === "send" && !held ? (
                <span className="-mx-[3px] inline-flex">
                  <Loader />
                </span>
              ) : (
                <Icon name="send" size={14} />
              )}
              Send answer
            </button>
          ) : null}
          {dismiss === null ? null : (
            <button type="button" disabled={held || pressed !== null} className={pressClass("quiet")} onClick={() => acting("dismiss", dismiss)}>
              <Icon name="x" size={14} />
              Dismiss
            </button>
          )}
          {opens ? (
            <button type="button" aria-label={`Open ${who.name}`} className={cx(pressClass("ghost"), "ml-auto")} onClick={() => onAct(ask.open)}>
              <Icon name="external" size={14} />
              Open
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}
