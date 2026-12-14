import { useId, useRef, useState, type KeyboardEvent } from "react"

import { Decision } from "../../../../../../packages/kit/src/parts/decision/decision"
import { askPage, type AskReply } from "../../../../../../packages/protocol/src/index"
import { answeredWords, heldWords, NOTHING_CHOSEN, type Chosen } from "../../../../../../packages/view/src/asks"
import type { Act, AskQuestionView, AskView, ShownPage } from "../../../../../../packages/view/src/index"
import { glyphOf, inHeldRows, tagOf, useAnswering, type Answering } from "../../../asks/answering"
import { useClearAll, useClearOne, type ClearingAll, type ClearingOne } from "../../../asks/clear-all"
import { AsideChoices, OptionWords, QuestionWords } from "../../../asks/question-words"
import { AskStanding } from "../../../asks/standing"
import { useShowWords } from "../../../asks/shown-page"
import { Sprite } from "../../../face/sprite"
import { Loader } from "../../../kit/loader"
import { RoleChip } from "../../../kit/role-chip"
import { cx, Icon } from "../../../kit/icons"
import { ownAskIn, Reading, useLive, type Live } from "../../live"
import { choiceClass, FOCUS_RING } from "../../../kit/primitives"
import { FIELD } from "../../../kit/field"
import { GlyphPress } from "../../../kit/glyph-press"
import { menuGroups, MenuButton, type MenuItem } from "../../../kit/menu"
import { useCanvasSeat } from "../../selection"
import { CardFace, CardTitle } from "../card/card"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { HeldSettings } from "../settingrow/held"
import { noAsk, WaitsMark } from "../need/need"

type Asked = { readonly view: AskView; readonly why: string; readonly signIn: string | null; readonly secrets: boolean }

type Answered = { readonly question: string; readonly words: string; readonly to: string }

const askedOf = (live: Live, id: string): Asked | null => {
  const view = ownAskIn(live, id)
  const ask = live.data.asks.find((one) => one.id === id)
  return view === null || ask === undefined ? null : { view, why: view.why ?? "", signIn: askPage(ask.field), secrets: ask.field.kind === "secret" }
}

type ChoicesProps = {
  readonly at: number
  readonly view: AskView
  readonly question: AskQuestionView
  readonly chosen: Chosen
  readonly held: boolean
  readonly pressed: string | null
  readonly onPick: (label: string) => void
  readonly answering: Pick<Answering, "write" | "writeUnder" | "entered" | "hold" | "aside" | "writeAside" | "send">
}

function Choices({ at, view, question, chosen, held, pressed, onPick, answering }: ChoicesProps) {
  const words = heldWords(question)
  const shown = view.questions.length > 1 || words !== view.title
  const detailed = question.ownWords === "each option" || question.options.some((option) => option.consequence !== "" || option.lean)
  return (
    <div data-question={at} data-comment-element={`question ${at + 1}`} className="flex min-w-0 flex-col gap-2">
      {shown ? <p className="m-0 whitespace-pre-wrap text-ui font-medium text-ink">{words}</p> : null}
      {question.settings === null ? null : <HeldSettings settings={question.settings} chosen={chosen} onHold={(row, value) => answering.hold(at, row, value)} frame="boxed" />}
      {question.options.length === 0 ? null : (
        <div role={question.several ? "group" : "radiogroup"} aria-label={question.words} className={detailed ? "grid min-w-0 grid-cols-1 gap-2 @min-[520px]/decision:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]" : "flex min-w-0 flex-wrap gap-1.5"}>
          {question.options.map((option) => {
            const on = chosen.picked.includes(option.label)
            const sending = view.sendsOnPick && pressed === option.key
            return (
              <div key={option.key} data-comment-element={`option ${option.label} of question ${at + 1}`} className="flex min-w-0 flex-col gap-1 touch:gap-0 touch:has-[textarea]:rounded-press touch:has-[textarea]:border touch:has-[textarea]:border-line-strong">
                <button
                  type="button"
                  data-stop=""
                  data-need={option === question.options[0] ? "" : undefined}
                  role={question.several ? "checkbox" : "radio"}
                  aria-checked={on || sending}
                  aria-busy={sending || undefined}
                  aria-keyshortcuts={option.key}
                  disabled={held || (view.sendsOnPick && pressed !== null)}
                  className={cx(choiceClass(on || sending), "touch:has-[+textarea]:rounded-b-none", detailed && "flex-1 flex-col items-start justify-center gap-1 py-2")}
                  onClick={() => onPick(option.label)}
                >
                  <span className="flex min-w-0 max-w-full items-center gap-1.5 text-ui font-medium [overflow-wrap:anywhere]">
                    {sending ? <Loader /> : <Icon name={glyphOf(on, question.several, view.sendsOnPick)} size={14} />}
                    <span className="font-mono text-fact text-muted">{option.key}</span>
                    {option.label}
                  </span>
                  {option.consequence === "" ? null : <span className="text-meta text-muted">{option.consequence}</span>}
                  {option.lean ? <span className="text-meta text-faint">{view.who.name} would take this one.</span> : null}
                </button>
                <OptionWords at={at} question={question} chosen={chosen} held={held} label={option.label} answering={answering} />
              </div>
            )
          })}
        </div>
      )}
      <AsideChoices at={at} question={question} chosen={chosen} held={held || (view.sendsOnPick && pressed !== null)} className="" answering={answering} />
      <QuestionWords at={at} question={question} chosen={chosen} held={held} className="w-full" answering={answering} />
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

const answerable = (view: AskView, chosen: readonly Chosen[]): boolean => (!view.sendsOnPick && view.questions.some((question) => question.options.length > 0 || question.ownWords !== "none")) || chosen.some((one) => one.aside === "own")

const written = (view: AskView): boolean => view.questions.every((question) => question.options.length === 0)

const unreadyOf = (view: AskView, chosen: readonly Chosen[]): string => (written(view) || chosen.some((one) => one.aside === "own" && one.words.trim() === "") ? WORDS.unwritten : WORDS.unpicked)

const answeredOf = (view: AskView, replies: readonly AskReply[]): Answered => ({ question: view.title, words: answeredWords(view, replies), to: view.who.name })

function ShowPress({ shown, asker, live }: { readonly shown: ShownPage; readonly asker: string; readonly live: Live }) {
  const words = useShowWords(shown, asker)
  return <PressButton look="plain" glyph="file" tells={{ ...words, act: () => void live.act(shown.show) }} />
}

const proposesSettings = (view: AskView): boolean => {
  const [only] = view.questions
  return view.sendsOnPick && view.questions.length === 1 && only !== undefined && only.settings !== null && only.options.length === 2
}

const bylineOf = (view: AskView, own: boolean, verb: "proposed" | "asked"): string => (own ? `${verb} ${view.at} ago` : `${verb} by ${view.who.name} · ${view.at} ago`)

const PROPOSAL = {
  unwritten: "Nothing is written until you Save.",
  save: "Save",
  drop: "Drop",
  words: "Add words",
  field: "Your words",
  more: "More for this proposal",
  clear: "Clear without answering",
} as const

type ProposalProps = { readonly view: AskView; readonly own: boolean; readonly answering: Answering; readonly clearingOne: ClearingOne; readonly clearing: ClearingAll; readonly live: Live }

function Proposal({ view, own, answering, clearingOne, clearing, live }: ProposalProps) {
  const [words, setWords] = useState<string | null>(null)
  const question = view.questions[0]!
  const [change, drop] = question.options
  const { chosen, pressed, held } = answering
  const busy = held || pressed !== null
  const answer = (label: string) => answering.answerWith(0, label, words ?? "")
  const clears: readonly MenuItem[] = view.clearAll === null ? [] : [{ kind: "glyph", label: view.clearAll.press, icon: "close_all", onSelect: clearing.ask }]
  const items = menuGroups([{ kind: "glyph", label: PROPOSAL.clear, icon: "x", onSelect: clearingOne.press }, ...clears])
  const argument = view.argument
  return (
    <CardFace stop={false}>
      <section aria-label={view.title} data-ask={view.key} className="flex w-full min-w-0 flex-col">
        <CardTitle words={view.title} byline={bylineOf(view, own, "proposed")} />
        <div className="pt-2 empty:hidden">
          <AskStanding view={view} />
        </div>
        <div data-question={0} className="-mx-3.5 self-stretch">
          {question.settings === null ? null : <HeldSettings settings={question.settings} chosen={chosen[0] ?? NOTHING_CHOSEN} onHold={(row, value) => answering.hold(0, row, value)} frame="edge" />}
        </div>
        {words === null ? null : (
          <textarea
            rows={1}
            aria-label={PROPOSAL.field}
            autoComplete="off"
            autoFocus
            placeholder={PROPOSAL.field}
            disabled={busy}
            className={cx(FIELD, "my-2.5 h-auto min-h-7 w-full resize-none py-1 field-sizing-content")}
            value={words}
            onChange={(event) => setWords(event.currentTarget.value)}
          />
        )}
        {view.waitsFor === null ? null : <p className="m-0 pt-2 text-meta text-muted">Your answer waits for the link to {view.waitsFor}.</p>}
        <div className="-mx-3.5 -mb-3.5 flex flex-wrap items-center gap-2 self-stretch border-t border-line px-3.5 py-2">
          <p className="m-0 min-w-0 text-meta text-muted">{PROPOSAL.unwritten}</p>
          {argument === null ? null : <ShowPress shown={argument} asker={view.who.name} live={live} />}
          <span className="ml-auto flex flex-none items-center gap-2">
            {words === null ? <GlyphPress glyph="pencil" words={PROPOSAL.words} keys={null} look="row" current={false} disabled={busy} onPress={() => setWords("")} /> : null}
            <MenuButton items={items} label={PROPOSAL.more} width={240} disabled={busy} />
            {drop === undefined ? null : <PressButton look="plain" glyph={pressed === drop.key ? "busy" : "x"} tells={{ word: PROPOSAL.drop, sentence: drop.consequence, act: () => answer(drop.label) }} data-stop="" aria-busy={pressed === drop.key || undefined} disabled={busy} />}
            {change === undefined ? null : <PressButton look="primary" glyph={pressed === change.key ? "busy" : "check"} tells={{ word: PROPOSAL.save, sentence: change.consequence, act: () => answer(change.label) }} data-stop="" data-need="" aria-busy={pressed === change.key || undefined} disabled={busy} />}
          </span>
        </div>
        {clearing.confirm}
        {clearingOne.confirm}
      </section>
    </CardFace>
  )
}

const SECRETS = { keep: "Keep", field: "Paste…", more: "More for this ask" } as const

const heardWords = (who: string, count: number): string => (count === 1 ? `${who} hears that you typed it, never what it is.` : `${who} hears that you typed them, never what they are.`)

function SecretLine({ at, question, chosen, held, answering, onEnter }: { readonly at: number; readonly question: AskQuestionView; readonly chosen: Chosen; readonly held: boolean; readonly answering: Pick<Answering, "write">; readonly onEnter: () => void }) {
  const id = useId()
  return (
    <div data-question={at} className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-line px-3.5 py-2 first:border-t-0">
      <label htmlFor={id} className="flex min-w-[180px] flex-1 items-start gap-1.5 break-words text-row-title font-semibold text-ink">
        <span className="mt-[calc(0.5lh-6.5px)] flex flex-none">
          <Icon name="key" size={13} />
        </span>
        {question.words}
      </label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={SECRETS.field}
        disabled={held}
        className={cx(FIELD, "min-w-[200px] flex-1 font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint")}
        value={chosen.words}
        onChange={(event) => answering.write(at, event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return
          event.preventDefault()
          onEnter()
        }}
      />
    </div>
  )
}

function SecretsAsk({ view, own, signIn, answering, clearingOne, clearing }: Omit<ProposalProps, "live"> & { readonly signIn: string | null }) {
  const { chosen, pressed, held, replies, send } = answering
  const sending = pressed === "send"
  const busy = held || pressed !== null
  const clears: readonly MenuItem[] = view.clearAll === null ? [] : [{ kind: "glyph", label: view.clearAll.press, icon: "close_all", onSelect: clearing.ask }]
  const items = menuGroups([{ kind: "glyph", label: PROPOSAL.clear, icon: "x", onSelect: clearingOne.press }, ...clears])
  return (
    <CardFace stop={false}>
      <section aria-label={view.title} data-ask={view.key} className="flex w-full min-w-0 flex-col">
        <CardTitle words={view.title} byline={bylineOf(view, own, "asked")} />
        <div className="pt-2 empty:hidden">
          <AskStanding view={view} />
        </div>
        <div className="-mx-3.5 self-stretch">
          {view.questions.map((question, at) => (
            <SecretLine key={question.key} at={at} question={question} chosen={chosen[at] ?? NOTHING_CHOSEN} held={busy} answering={answering} onEnter={send} />
          ))}
        </div>
        {signIn === null ? null : (
          <p className="m-0 pb-2 text-ui text-ink">
            {WORDS.signIn} <span className="font-mono text-fact [overflow-wrap:anywhere]">{signIn}</span>
          </p>
        )}
        {view.waitsFor === null ? null : <p className="m-0 pb-2 text-meta text-muted">Your answer waits for the link to {view.waitsFor}.</p>}
        <div className="-mx-3.5 -mb-3.5 flex flex-wrap items-center gap-2 self-stretch border-t border-line px-3.5 py-2">
          <p className="m-0 min-w-0 flex-1 text-meta text-muted">{heardWords(view.who.name, view.questions.length)}</p>
          <span className="ml-auto flex flex-none items-center gap-2">
            <MenuButton items={items} label={SECRETS.more} width={240} disabled={busy} />
            <PressButton look="primary" glyph={sending ? "busy" : "check"} word={SECRETS.keep} data-stop="" data-need="" aria-busy={sending || undefined} disabled={replies === null || busy} onPress={send} />
          </span>
        </div>
        {clearing.confirm}
        {clearingOne.confirm}
      </section>
    </CardFace>
  )
}

function Deciding({ asked, live, onAnswered }: { readonly asked: Asked; readonly live: Live; readonly onAnswered: (answered: Answered) => void }) {
  const { view } = asked
  const heading = useId()
  const telling = (act: Act) => Promise.resolve(live.act(act)).then(() => (act.kind === "answer" ? onAnswered(answeredOf(view, act.replies)) : undefined))
  const answering = useAnswering(view, telling)
  const { chosen, pressed, held, replies, sent, send, clear } = answering
  const seat = useCanvasSeat()
  const foot = useRef<HTMLDivElement>(null)
  const pick = (at: number, label: string): void => {
    answering.pick(at, label)
    const row = foot.current
    if (seat === null || seat.sheet === null || row === null || view.sendsOnPick || at !== view.questions.length - 1) return
    if (row.getBoundingClientRect().top <= seat.sheet.getBoundingClientRect().bottom) seat.bring(row)
  }
  const clearing = useClearAll(view.clearAll, "press", telling)
  const clearingOne = useClearOne(view.clear, clear)
  const sending = pressed === "send"
  const argument = view.argument
  if (sent !== null && !held) return <Done answered={answeredOf(view, sent)} gone={false} />
  if (asked.secrets) return <SecretsAsk view={view} own={view.who.id === live.here} signIn={asked.signIn} answering={answering} clearingOne={clearingOne} clearing={clearing} />
  if (proposesSettings(view)) return <Proposal view={view} own={view.who.id === live.here} answering={answering} clearingOne={clearingOne} clearing={clearing} live={live} />
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || inHeldRows(event.target)) return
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
            answering={answering}
          />
        ))}
        {asked.signIn === null ? null : (
          <p className="m-0 text-ui text-ink">
            {WORDS.signIn} <span className="font-mono text-fact [overflow-wrap:anywhere]">{asked.signIn}</span>
          </p>
        )}
        {view.waitsFor === null ? null : <p className="m-0 text-meta text-muted">Your answer waits for the link to {view.waitsFor}.</p>}
        <div ref={foot} className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
          {answerable(view, chosen) ? <PressButton look="primary" glyph={sending ? "busy" : "send"} word={replies === null ? unreadyOf(view, chosen) : WORDS.send} aria-busy={sending || undefined} disabled={replies === null || sending || held} onPress={send} /> : null}
          <PressButton look="ghost" glyph="x" word="Clear" title={view.clear.says} aria-label={view.clear.says} disabled={sending || held || pressed !== null} onPress={clearingOne.press} />
          {view.clearAll === null ? null : <PressButton look="ghost" glyph="close_all" word={view.clearAll.press} disabled={sending || held || pressed !== null} onPress={clearing.ask} />}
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
