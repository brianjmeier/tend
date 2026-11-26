import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { isRefused, isWaits, type Call, type Called } from "../../../../packages/client/src/index"
import type { PageBody, Press } from "../../../../packages/protocol/src/index"
import { presser, type PressedOn, type PressShown } from "../../../../packages/view/src/index"
import { asksOf, scriptedFraming, windowNonce, wordsFraming, type Asked, type PageAnswer } from "./framing"
import { Press as PressButton } from "../kit/primitives"
import { useTimers } from "../kit/timers"
import { PressCallContext, PressCard } from "./press"
import { markOf, pageStart, type PageStart, type Scripted, type StartNotes } from "./starts"

export type FramedBody = Exclude<PageBody, { readonly kind: "markdown" }>

export const StartNotesContext = createContext<StartNotes | null>(null)

export const STOPPED_LAST_TIME = "This page's script stopped the app the last time it ran, so it is not running now."

export const RUN_ANYWAY = "Run it anyway"

export const unkeptWords = (why: string): string => `Tend could not keep a note that this page is starting, so if its script stops the app it runs again when the app opens: ${why}`

const FRAME = "block min-h-[160px] w-full flex-1 border-0"

export const NO_NONCE = "This page's scripts do not run here: this window gives Tend no nonce to run them under, so it shows the page's words only."

const NO_TELLS = "This page was drawn without words to send its Tendy, so nothing was sent."

export const TELL_PENDING = "The page's last words to its Tendy are still on their way, so these were not sent: send the next once tend.tell has answered."

export const NOTHING_ASKED = "No press asked for yet."

const ASKED = "The page asks you to press. Only your own click here runs it."

export const ASKS_AREA = "flex h-32 flex-none flex-col gap-2 overflow-y-auto border-t border-line px-2 py-2"

const labelsWords = (presses: readonly Press[]): string => (presses.length === 0 ? "no press for it to ask for" : `the presses ${presses.map((press) => `"${press.label}"`).join(", ")}`)

const notDeclared = (label: string, presses: readonly Press[]): string => `The page asked for a press "${label}", and it was drawn with ${labelsWords(presses)}: nothing was shown.`

type Told = { readonly kind: "none" } | { readonly kind: "sent"; readonly words: string } | { readonly kind: "waiting"; readonly words: string; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

const toldOf = (called: Called<"boards.tell">, words: string): Told => {
  if (isRefused(called)) return { kind: "refused", why: called.why }
  if (isWaits(called)) return { kind: "refused", why: `It waits until ${called.machine} can be reached, and was not sent.` }
  if (called.kind === "refused") return { kind: "refused", why: called.refusal.why }
  if (called.kind === "queued") return { kind: "waiting", words, waitsFor: called.condition.waitsFor }
  return { kind: "sent", words }
}

const refusalOf = (told: Told): string | null => (told.kind === "refused" ? told.why : null)

function ToldLine({ told, tendyName }: { readonly told: Told; readonly tendyName: string }) {
  switch (told.kind) {
    case "none":
      return null
    case "sent":
      return <p data-page-told="" className="m-0 text-meta text-muted">{`The page sent ${tendyName}, marked as written by its script: “${told.words}”`}</p>
    case "waiting":
      return <p data-page-told="" className="m-0 text-meta text-muted">{`The page's words wait for ${told.waitsFor}, and reach ${tendyName} then, marked as written by its script: “${told.words}”`}</p>
    case "refused":
      return (
        <p role="alert" data-page-told-refused="" className="m-0 text-meta text-red">
          {told.why}
        </p>
      )
  }
}

function AskedLine({ declared, asked }: { readonly declared: number; readonly asked: number }) {
  if (declared === 0) return null
  return <p className="m-0 text-meta text-muted">{asked === 0 ? NOTHING_ASKED : ASKED}</p>
}

function AsksArea({ children }: { readonly children: ReactNode }) {
  return (
    <div data-page-asks="" className={ASKS_AREA}>
      {children}
    </div>
  )
}

const useCall = (): Call => {
  const call = useContext(PressCallContext)
  if (call === null) throw new Error("A page's asks are sent through the call handed in at the app's root.")
  return call
}

const useStartNotes = (): StartNotes => {
  const notes = useContext(StartNotesContext)
  if (notes === null) throw new Error("A scripted page's start notes are kept through the store handed in at the app's root.")
  return notes
}

type Shown = { readonly title: string; readonly body: Scripted; readonly nonce: string; readonly on: PressedOn; readonly tendyName: string }

function ScriptedFrame({ title, body, nonce, on, tendyName, start }: Shown & { readonly start: PageStart }) {
  const call = useCall()
  const frame = useRef<HTMLIFrameElement>(null)
  const [noted, setNoted] = useState<{ readonly kind: "unwritten" } | { readonly kind: "written" } | { readonly kind: "unkept"; readonly why: string }>({ kind: "unwritten" })
  const settling = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const written = start.starting()
    setNoted(written.kind === "written" ? written : { kind: "unkept", why: written.why })
    return () => {
      settling.current?.()
      settling.current = null
      start.ended()
    }
  }, [start])
  const loaded = (): void => {
    if (settling.current === null) settling.current = start.settle()
  }
  const [asked, setAsked] = useState<readonly number[]>([])
  const [told, setTold] = useState<Told>({ kind: "none" })
  const telling = useRef(false)
  const framing = useMemo(() => scriptedFraming(body.html, nonce, new window.DOMParser()), [body.html, nonce])
  const shown: readonly PressShown[] = useMemo(() => {
    const showing = presser()
    return body.presses.map(showing)
  }, [body.presses])

  useEffect(() => {
    const answered = (to: Window, id: number, refused: string | null): void => {
      const answer: PageAnswer = { kind: "answer", id, refused }
      to.postMessage(answer, "*")
    }
    const pressAsked = (label: string): string | null => {
      const at = body.presses.findIndex((press) => press.label === label)
      if (at === -1) return notDeclared(label, body.presses)
      setAsked((was) => (was.includes(at) ? was : [...was, at]))
      return null
    }
    const tellAsked = async (words: string): Promise<string | null> => {
      if (!body.tells) return NO_TELLS
      if (telling.current) return TELL_PENDING
      telling.current = true
      const outcome = toldOf(await call("boards.tell", { board: on.board, region: on.region, words }).finally(() => (telling.current = false)), words)
      setTold(outcome)
      return refusalOf(outcome)
    }
    const handled = async (one: Asked): Promise<string | null> => (one.kind === "press" ? pressAsked(one.label) : tellAsked(one.words))
    const heard = (event: MessageEvent): void => {
      const from = frame.current?.contentWindow ?? null
      if (from === null || event.source !== from) return
      const asks = asksOf(event.data)
      if (asks === null) return
      void handled(asks.asked).then((refused) => answered(from, asks.id, refused))
    }
    window.addEventListener("message", heard)
    return () => window.removeEventListener("message", heard)
  }, [call, body, on.board, on.region])

  const reaches = body.presses.length > 0 || body.tells
  const cards = asked.flatMap((at) => {
    const press = shown[at]
    return press === undefined ? [] : [<PressCard key={at} press={press} on={on} />]
  })
  if (noted.kind === "unwritten") return null
  return (
    <>
      {noted.kind === "unkept" ? <p role="alert" className="m-0 py-1 text-meta text-amber">{unkeptWords(noted.why)}</p> : null}
      <iframe ref={frame} title={title} sandbox={framing.sandbox} srcDoc={framing.srcdoc} onLoad={loaded} data-scripted="" className={FRAME} />
      {reaches ? (
        <AsksArea>
          <AskedLine declared={body.presses.length} asked={asked.length} />
          {cards}
          <ToldLine told={told} tendyName={tendyName} />
        </AsksArea>
      ) : null}
    </>
  )
}

function WordsFrame({ title, html }: { readonly title: string; readonly html: string }) {
  const words = useMemo(() => wordsFraming(html), [html])
  return <iframe title={title} sandbox={words.sandbox} srcDoc={words.srcdoc} className={FRAME} />
}

function GuardedFrame(shown: Shown) {
  const notes = useStartNotes()
  const timers = useTimers()
  const [start] = useState(() => pageStart(notes, timers, shown.on, shown.body))
  const [running, setRunning] = useState(() => !start.stoppedLastTime())
  if (running) return <ScriptedFrame {...shown} start={start} />
  return (
    <>
      <div data-page-stopped="" className="flex flex-wrap items-center gap-2 py-1">
        <p className="m-0 text-meta text-amber">{STOPPED_LAST_TIME}</p>
        <PressButton kind="quiet" icon="play" onClick={() => setRunning(true)}>
          {RUN_ANYWAY}
        </PressButton>
      </div>
      <WordsFrame title={shown.title} html={shown.body.html} />
    </>
  )
}

export function PageFrame({ title, body, on, tendyName }: { readonly title: string; readonly body: FramedBody; readonly on: PressedOn; readonly tendyName: string }) {
  const nonce = windowNonce(document)
  if (body.kind === "scripted" && nonce !== null) return <GuardedFrame key={markOf(body)} title={title} body={body} nonce={nonce} on={on} tendyName={tendyName} />
  return (
    <>
      {body.kind === "scripted" ? <p className="m-0 py-1 text-meta text-amber">{NO_NONCE}</p> : null}
      <WordsFrame title={title} html={body.html} />
    </>
  )
}
