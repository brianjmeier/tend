import { useRef, useState } from "react"

import type { AskReply } from "../../../../packages/protocol/src/index"
import { chose, NOTHING_CHOSEN, repliesOf, wroteUnder, type Chosen } from "../../../../packages/view/src/asks"
import type { Act, Acts, AskQuestionView, AskView } from "../../../../packages/view/src/index"
import { useWaitEnds } from "./wait-ends"

export const tagOf = (target: EventTarget): string => (target instanceof HTMLElement ? target.tagName : "")

export const glyphOf = (on: boolean, several: boolean, sends: boolean): "send" | "check" | "square" | "circle" => {
  if (on) return sends ? "send" : "check"
  return several ? "square" : "circle"
}

const carriedOver = (seen: AskView, was: readonly Chosen[], question: AskQuestionView): Chosen => {
  const at = seen.questions.findIndex((one) => one.words === question.words && one.ownWords === question.ownWords)
  const kept = at === -1 ? undefined : was[at]
  return kept === undefined ? NOTHING_CHOSEN : { ...NOTHING_CHOSEN, words: kept.words, underOptions: kept.underOptions }
}

export type Answering = {
  readonly chosen: readonly Chosen[]
  readonly pressed: string | null
  readonly held: boolean
  readonly replies: readonly AskReply[] | null
  readonly sent: readonly AskReply[] | null
  readonly choose: (at: number, label: string) => void
  readonly pick: (at: number, label: string) => void
  readonly write: (at: number, words: string) => void
  readonly writeUnder: (at: number, label: string, words: string) => void
  readonly entered: (at: number, label: string) => void
  readonly send: () => void
  readonly clear: () => void
}

export const useAnswering = (ask: AskView, act: Acts): Answering => {
  const latch = useRef<string | null>(null)
  const [pressed, setPressed] = useState<string | null>(null)
  const [sent, setSent] = useState<readonly AskReply[] | null>(null)
  const [chosen, setChosen] = useState<readonly Chosen[]>(() => ask.questions.map(() => NOTHING_CHOSEN))
  const [seen, setSeen] = useState(ask)
  const free = () => {
    latch.current = null
    setPressed(null)
    setSent(null)
  }
  if (seen.version !== ask.version) {
    setSeen(ask)
    setChosen((was) => ask.questions.map((question) => carriedOver(seen, was, question)))
    free()
  }
  useWaitEnds(ask.waitsFor, free)
  const held = ask.waitsFor !== null
  const replies = repliesOf(ask, chosen)
  const acting = (key: string, doing: Act, done: () => void) => {
    if (latch.current !== null || held) return
    latch.current = key
    setPressed(key)
    Promise.resolve(act(doing)).then(done, free)
  }
  const send = () => {
    if (replies !== null) acting("send", { kind: "answer", ask: ask.ask, version: ask.version, replies }, () => setSent(replies))
  }
  const choose = (at: number, label: string) => {
    const question = ask.questions[at]
    if (question !== undefined) setChosen((was) => was.map((one, index) => (index === at ? chose(question, one, label) : one)))
  }
  const pick = (at: number, label: string) => {
    const question = ask.questions[at]
    if (question === undefined) return
    if (!ask.sendsOnPick) return choose(at, label)
    const key = question.options.find((option) => option.label === label)?.key ?? label
    const picked = repliesOf(ask, chosen.map((one, index) => (index === at ? chose(question, one, label) : one)))
    if (picked !== null) acting(key, { kind: "answer", ask: ask.ask, version: ask.version, replies: picked }, () => setSent(picked))
  }
  const write = (at: number, words: string) => setChosen((was) => was.map((one, index) => (index === at ? { ...one, words } : one)))
  const writeUnder = (at: number, label: string, words: string) => setChosen((was) => was.map((one, index) => (index === at ? wroteUnder(one, label, words) : one)))
  const entered = (at: number, label: string) => (ask.sendsOnPick ? pick(at, label) : send())
  const clear = () => acting("clear", ask.clear.act, () => {})
  return { chosen, pressed, held, replies, sent, choose, pick, write, writeUnder, entered, send, clear }
}
