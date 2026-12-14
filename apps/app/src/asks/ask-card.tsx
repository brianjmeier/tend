import { useId, useState, type KeyboardEvent } from "react"

import { askerWords, heldWords, leftOf, NOTHING_CHOSEN, type Chosen } from "../../../../packages/view/src/asks"
import type { Act, AskQuestionView, AskView, ShownPage } from "../../../../packages/view/src/index"
import { glyphOf, inHeldRows, tagOf, useAnswering, type Answering, type HeldDrawing } from "./answering"
import { ClearPress } from "./clear-all"
import { AsideChoices, OptionWords, QuestionWords } from "./question-words"
import { AskStanding } from "./standing"
import { Sprite } from "../face/sprite"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { choiceClass, FOCUS_RING, pressClass } from "../kit/primitives"
import { RoleChip } from "../kit/role-chip"
import { Tip } from "../kit/tip"
import { useShowWords } from "./shown-page"
import { LiveText } from "../transcript/live-words"
import { NO_TENDY_REFS } from "../transcript/tendy-refs"

const FACT = "font-mono text-fact text-muted"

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
  readonly answering: Pick<Answering, "write" | "writeUnder" | "entered" | "hold" | "aside" | "writeAside" | "send">
  readonly rows: HeldDrawing | null
}

const OPTIONS_IN_A_ROW = "col-span-full mt-1 flex flex-wrap items-center gap-1 touch:flex-col touch:items-stretch"

const OPTIONS_WITH_WORDS = "col-span-full mt-1 grid grid-cols-subgrid items-center gap-y-1 touch:grid-cols-[minmax(0,1fr)] touch:gap-y-3"

function QuestionBlock({ ask, question, at, chosen, cursor, held, pressed, onPick, answering, rows: Rows }: QuestionProps) {
  const [first = "", ...rest] = (Rows === null ? question.words : heldWords(question)).split("\n")
  const head = first === ask.title || first === "" ? null : first
  const under = rest.join("\n").trim()
  const drawn = useId()
  return (
    <div data-ask-question={question.key} className="col-span-full grid grid-cols-subgrid py-2 first:pt-1 last:pb-0">
      {head === null ? null : <p className="col-span-full m-0 break-words text-ui font-medium text-ink">{head}</p>}
      {under === "" ? null : <p className="col-span-full m-0 mt-[2px] whitespace-pre-wrap break-words text-meta text-muted">{under}</p>}
      {question.settings === null || Rows === null ? null : (
        <div className="col-span-full mt-1">
          <Rows settings={question.settings} chosen={chosen} onHold={(row, value) => answering.hold(at, row, value)} frame="boxed" />
        </div>
      )}
      {question.several ? <p className="col-span-full m-0 mt-[2px] text-meta text-muted">Pick any that apply.</p> : null}
      {question.options.length === 0 ? null : (
        <div role={question.several ? "group" : "radiogroup"} aria-label={question.words} className={question.ownWords === "each option" ? OPTIONS_WITH_WORDS : OPTIONS_IN_A_ROW}>
          {question.options.map((option, index) => {
            const on = chosen.picked.includes(option.label)
            const sending = ask.sendsOnPick && pressed === option.key && !held
            const here = cursor !== null && cursor.question === at && cursor.option === index
            const leadsTo = `${drawn}-${option.key}`
            const leads = option.consequence !== ""
            return (
              <div key={option.key} className="contents touch:flex touch:min-w-0 touch:flex-col touch:gap-1">
                <button
                  type="button"
                  data-option={option.key}
                  aria-pressed={ask.sendsOnPick ? undefined : on}
                  aria-busy={sending || undefined}
                  aria-describedby={leads ? leadsTo : undefined}
                  title={leads ? option.consequence : undefined}
                  disabled={held || (ask.sendsOnPick && pressed !== null && pressed !== option.key)}
                  className={cx(choiceClass(on), CHOICE_ON_TOUCH, here && "outline-2 outline-accent")}
                  onClick={() => onPick(at, option.label)}
                >
                  {sending ? (
                    <span className="-mx-[3px] inline-flex">
                      <Loader />
                    </span>
                  ) : (
                    <Icon name={glyphOf(on, question.several, ask.sendsOnPick)} size={14} />
                  )}
                  <span className="min-w-0">{option.key} · {option.label}</span>
                </button>
                {leads ? (
                  <p id={leadsTo} className="m-0 hidden px-3 text-meta text-muted touch:block">
                    {option.consequence}
                  </p>
                ) : null}
                <OptionWords at={at} question={question} chosen={chosen} held={held} label={option.label} answering={answering} />
              </div>
            )
          })}
        </div>
      )}
      <AsideChoices at={at} question={question} chosen={chosen} held={held || (ask.sendsOnPick && pressed !== null)} className="col-span-full mt-1" answering={answering} />
      <QuestionWords at={at} question={question} chosen={chosen} held={held} className="col-span-full mt-1 w-full" answering={answering} />
    </div>
  )
}

function ShowPress({ shown, asker, onAct }: { readonly shown: ShownPage; readonly asker: string; readonly onAct: (act: Act) => Promise<void> | void }) {
  const { word, sentence } = useShowWords(shown, asker)
  return (
    <Tip keys={null} text={sentence}>
      <button type="button" className={pressClass("quiet")} onClick={() => onAct(shown.show)}>
        <Icon name="file" size={14} />
        {word}
      </button>
    </Tip>
  )
}

export function AskCard({ ask, onAct, opens, rows }: { readonly ask: AskView; readonly onAct: (act: Act) => Promise<void> | void; readonly opens: boolean; readonly rows: HeldDrawing | null }) {
  const answering = useAnswering(ask, onAct)
  const { chosen, pressed, held, replies, pick, send, clear } = answering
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
    if (event.metaKey || event.ctrlKey || event.altKey || inHeldRows(event.target)) return
    if (event.key === "Enter" && tagOf(event.target) !== "BUTTON" && tagOf(event.target) !== "TEXTAREA") {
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

  const sendable = (!ask.sendsOnPick && ask.questions.length > 0) || chosen.some((one) => one.aside === "own")
  const left = ask.questions.length > 1 ? leftOf(ask, chosen) : 0
  return (
    <article
      data-ask={ask.key}
      tabIndex={0}
      aria-label={`${askerWords(who.name)}: ${ask.title}`}
      aria-keyshortcuts={spots.length === 0 ? undefined : spots.filter((spot) => spot.question === (cursor?.question ?? 0)).map((spot) => spot.key).join(" ")}
      className={cx("grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1 touch:grid-cols-[minmax(0,1fr)] touch:[&>[data-sprite]]:hidden", FOCUS_RING)}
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
        <p className="m-0 mt-1 text-ui font-semibold text-ink [overflow-wrap:anywhere]"><LiveText text={ask.title} keyPrefix="title" tendies={NO_TENDY_REFS} /></p>
        {ask.why === null ? null : (
          <p data-ask-why="" className="m-0 mt-1 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]">
            <LiveText text={ask.why} keyPrefix="why" tendies={NO_TENDY_REFS} />
          </p>
        )}
        <div className="mt-1">
          <AskStanding view={ask} />
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-1 divide-y divide-line touch:grid-cols-1 touch:px-0.5">
          {ask.questions.map((question, at) => (
            <QuestionBlock key={question.key} ask={ask} question={question} at={at} chosen={chosen[at] ?? NOTHING_CHOSEN} cursor={cursor} held={held} pressed={pressed} onPick={pick} answering={answering} rows={rows} />
          ))}
        </div>
        {ask.waitsFor === null ? null : (
          <p role="status" className="m-0 mt-1 flex items-center gap-[6px] text-meta text-muted">
            <span className="text-faint">
              <Icon name="clock" size={14} />
            </span>
            Your answer waits for the link to {ask.waitsFor}.
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
          {sendable ? (
            <button type="button" aria-busy={(pressed === "send" && !held) || undefined} disabled={held || replies === null || pressed !== null} className={pressClass("primary")} onClick={send}>
              {pressed === "send" && !held ? (
                <span className="-mx-[3px] inline-flex">
                  <Loader />
                </span>
              ) : (
                <Icon name="send" size={14} />
              )}
              {left === 0 ? "Send answer" : `Send answer · ${left} left`}
            </button>
          ) : null}
          <ClearPress clear={ask.clear} run={clear} disabled={held || pressed !== null} />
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
