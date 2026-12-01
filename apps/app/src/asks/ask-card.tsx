import { useId, useState, type KeyboardEvent } from "react"

import { askerWords, NOTHING_CHOSEN, type Chosen } from "../../../../packages/view/src/asks"
import type { Act, AskQuestionView, AskView, ShownPage } from "../../../../packages/view/src/index"
import { glyphOf, ownWordsLabel, tagOf, useAnswering } from "./answering"
import { AskStanding } from "./standing"
import { Sprite } from "../face/sprite"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { FOCUS_RING, pressClass } from "../kit/primitives"
import { RoleChip } from "../kit/role-chip"
import { Tip } from "../kit/tip"
import { useShowWords } from "./shown-page"
import { clearAllWord, useClearAll } from "./clear-all"

const FACT = "font-mono text-fact text-muted"

const FIELD = cx("h-7 touch:min-h-11 w-full min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink", FOCUS_RING)

const CHOICE_ON_TOUCH = "touch:h-auto touch:w-full touch:items-start touch:whitespace-normal touch:py-[10px] touch:text-left"

type Cursor = { readonly question: number; readonly option: number }

type Spot = { readonly question: number; readonly option: number; readonly label: string; readonly key: string }

const spotsOf = (ask: AskView): readonly Spot[] => ask.questions.flatMap((question, at) => question.options.map((option, index) => ({ question: at, option: index, label: option.label, key: option.key })))

const typing = (target: EventTarget): boolean => tagOf(target) === "INPUT" || tagOf(target) === "TEXTAREA"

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
  const words = ownWordsLabel(question)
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

function ShowPress({ shown, asker, onAct }: { readonly shown: ShownPage; readonly asker: string; readonly onAct: (act: Act) => Promise<void> | void }) {
  const { word, sentence } = useShowWords(shown, asker)
  return (
    <Tip text={sentence}>
      <button type="button" className={pressClass("quiet")} onClick={() => onAct(shown.show)}>
        <Icon name="file" size={14} />
        {word}
      </button>
    </Tip>
  )
}

export function AskCard({ ask, onAct, opens }: { readonly ask: AskView; readonly onAct: (act: Act) => Promise<void> | void; readonly opens: boolean }) {
  const { chosen, pressed, held, replies, pick, write, send, clear } = useAnswering(ask, onAct)
  const clearing = useClearAll(ask.clearAll, onAct)
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const who = ask.who
  const argument = ask.argument
  const spots = spotsOf(ask)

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
  return (
    <article
      data-ask={ask.key}
      tabIndex={0}
      aria-label={`${askerWords(who.name)}: ${ask.title}`}
      aria-keyshortcuts={spots.length === 0 ? undefined : spots.filter((spot) => spot.question === (cursor?.question ?? 0)).map((spot) => spot.key).join(" ")}
      className={cx("grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1", FOCUS_RING)}
      onKeyDown={onKeyDown}
    >
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex min-h-[18px] min-w-0 flex-wrap items-center gap-x-2 text-meta text-muted">
          <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{who.garden}</span>
          <span className={cx(FACT, "flex-none")}>{ask.at}</span>
        </div>
        <p className="m-0 mt-1 text-ui font-medium text-ink [overflow-wrap:anywhere]">{ask.title}</p>
        {ask.why === null ? null : (
          <p data-ask-why="" className="m-0 mt-1 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]">
            {ask.why}
          </p>
        )}
        <div className="mt-1">
          <AskStanding view={ask} />
        </div>
        {ask.questions.map((question, at) => (
          <QuestionBlock key={question.key} ask={ask} question={question} at={at} chosen={chosen[at] ?? NOTHING_CHOSEN} cursor={cursor} held={held} pressed={pressed} onPick={pick} onWords={write} />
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
          <button type="button" disabled={held || pressed !== null} className={pressClass("quiet")} onClick={clear}>
            <Icon name="x" size={14} />
            Clear
          </button>
          {ask.clearAll === null ? null : (
            <button type="button" disabled={held || pressed !== null} className={pressClass("quiet")} onClick={clearing.ask}>
              <Icon name="close_all" size={14} />
              {clearAllWord(ask.clearAll)}
            </button>
          )}
          {clearing.confirm}
          {argument === null ? null : <ShowPress shown={argument} asker={who.name} onAct={onAct} />}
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
