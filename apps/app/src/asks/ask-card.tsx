import { useId, useState, type KeyboardEvent } from "react"

import { askerWords, heldWords, leftOf, NOTHING_CHOSEN, type Chosen } from "../../../../packages/view/src/asks"
import type { Act, AskOptionView, AskQuestionView, AskView, ShownPage } from "../../../../packages/view/src/index"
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

type Marks = Readonly<Record<`data-${string}`, string | undefined>>

export type OptionPress = { readonly sending: boolean; readonly disabled: boolean; readonly ringed: boolean; readonly press: Marks; readonly holder: Marks }

type ChoicesProps = {
  readonly at: number
  readonly question: AskQuestionView
  readonly asker: string
  readonly sendsOnPick: boolean
  readonly chosen: Chosen
  readonly held: boolean
  readonly pressOf: (option: AskOptionView, index: number) => OptionPress
  readonly onPick: (label: string) => void
  readonly answering: Pick<Answering, "write" | "writeUnder" | "entered">
}

const OPTIONS = "min-w-0 @max-[720px]/shell:flex @max-[720px]/shell:flex-col"

const OPTIONS_IN_A_ROW = cx(OPTIONS, "flex flex-wrap gap-1.5")

const OPTIONS_WITH_WORDS = cx(OPTIONS, "grid grid-cols-1 gap-2 @min-[520px]/choices:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]")

const isDetailed = (question: AskQuestionView): boolean => question.ownWords === "each option" || question.options.some((option) => option.consequence !== "" || option.lean)

const leanWords = (asker: string): string => `${asker} would take this one.`

type ChoiceProps = Omit<ChoicesProps, "pressOf" | "onPick"> & { readonly option: AskOptionView; readonly on: boolean; readonly detailed: boolean; readonly shown: OptionPress; readonly onPick: () => void }

function Choice({ at, question, option, asker, sendsOnPick, on, detailed, shown, held, chosen, onPick, answering }: ChoiceProps) {
  const id = useId()
  const told = [option.consequence === "" ? null : `${id}-leads`, option.lean ? `${id}-lean` : null].filter((one) => one !== null)
  return (
    <div {...shown.holder} className="flex min-w-0 flex-col gap-1 touch:gap-0 touch:has-[textarea]:rounded-press touch:has-[textarea]:border touch:has-[textarea]:border-line-strong">
      <button
        {...shown.press}
        type="button"
        data-option={option.key}
        role={question.several ? "checkbox" : "radio"}
        aria-checked={on || shown.sending}
        aria-busy={shown.sending || undefined}
        aria-keyshortcuts={option.key}
        aria-labelledby={`${id}-name`}
        aria-describedby={told.length === 0 ? undefined : told.join(" ")}
        disabled={shown.disabled}
        className={cx(choiceClass(on || shown.sending), "touch:has-[+textarea]:rounded-b-none", detailed && "flex-1 flex-col items-start justify-center gap-1 py-2", shown.ringed && "outline-2 outline-accent")}
        onClick={onPick}
      >
        <span className="flex min-w-0 max-w-full items-center gap-1.5 text-ui font-medium [overflow-wrap:anywhere]">
          {shown.sending ? <Loader /> : <Icon name={glyphOf(on, question.several, sendsOnPick)} size={14} />}
          <span id={`${id}-name`} className="min-w-0">
            <span className="font-mono text-fact text-muted">{option.key}</span> {option.label}
          </span>
        </span>
        {option.consequence === "" ? null : (
          <span id={`${id}-leads`} className="text-meta text-muted">
            {option.consequence}
          </span>
        )}
        {option.lean ? (
          <span id={`${id}-lean`} data-lean="" className="text-meta text-faint">
            {leanWords(asker)}
          </span>
        ) : null}
      </button>
      <OptionWords at={at} question={question} chosen={chosen} held={held} label={option.label} answering={answering} />
    </div>
  )
}

export function Choices(props: ChoicesProps) {
  const { question, chosen, pressOf, onPick } = props
  if (question.options.length === 0) return null
  const detailed = isDetailed(question)
  return (
    <div className="@container/choices min-w-0">
      <div role={question.several ? "group" : "radiogroup"} aria-label={question.words} className={detailed ? OPTIONS_WITH_WORDS : OPTIONS_IN_A_ROW}>
        {question.options.map((option, index) => (
          <Choice key={option.key} {...props} option={option} on={chosen.picked.includes(option.label)} detailed={detailed} shown={pressOf(option, index)} onPick={() => onPick(option.label)} />
        ))}
      </div>
    </div>
  )
}

const UNMARKED: Marks = {}

function QuestionBlock({ ask, question, at, chosen, cursor, held, pressed, onPick, answering, rows: Rows }: QuestionProps) {
  const [first = "", ...rest] = (Rows === null ? question.words : heldWords(question)).split("\n")
  const head = first === ask.title || first === "" ? null : first
  const under = rest.join("\n").trim()
  const pressOf = (option: AskOptionView, index: number): OptionPress => ({
    sending: ask.sendsOnPick && pressed === option.key && !held,
    disabled: held || (ask.sendsOnPick && pressed !== null && pressed !== option.key),
    ringed: cursor !== null && cursor.question === at && cursor.option === index,
    press: UNMARKED,
    holder: UNMARKED,
  })
  return (
    <div data-ask-question={question.key} data-question={at} className="flex min-w-0 flex-col gap-1.5 py-2 first:pt-1 last:pb-0">
      {head === null ? null : <p className="m-0 break-words text-ui font-medium text-ink">{head}</p>}
      {under === "" ? null : <p className="m-0 whitespace-pre-wrap break-words text-meta text-muted">{under}</p>}
      {question.settings === null || Rows === null ? null : <Rows settings={question.settings} chosen={chosen} onHold={(row, value) => answering.hold(at, row, value)} frame="boxed" />}
      {question.several ? <p className="m-0 text-meta text-muted">Pick any that apply.</p> : null}
      <Choices at={at} question={question} asker={ask.who.name} sendsOnPick={ask.sendsOnPick} chosen={chosen} held={held} pressOf={pressOf} onPick={(label) => onPick(at, label)} answering={answering} />
      <AsideChoices at={at} question={question} chosen={chosen} held={held || (ask.sendsOnPick && pressed !== null)} className="" answering={answering} />
      <QuestionWords at={at} question={question} chosen={chosen} held={held} className="w-full" answering={answering} />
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
        <div className="flex min-w-0 flex-col divide-y divide-line touch:px-0.5">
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
