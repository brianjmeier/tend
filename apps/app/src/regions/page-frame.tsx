import { useContext, useEffect, useMemo, useRef, useState } from "react"

import { isRefused, isWaits, type Call, type Called } from "../../../../packages/client/src/index"
import type { PageBody, Press } from "../../../../packages/protocol/src/index"
import { presser, type PressedOn, type PressShown } from "../../../../packages/view/src/index"
import { asksOf, scriptedFraming, windowNonce, wordsFraming, type Asked, type PageAnswer } from "./framing"
import { PressCallContext, PressCard } from "./press"

export type FramedBody = Exclude<PageBody, { readonly kind: "markdown" }>

type Scripted = Extract<PageBody, { readonly kind: "scripted" }>

const FRAME = "block min-h-[160px] w-full flex-1 border-0"

export const NO_NONCE = "This page's scripts do not run here: this window gives Tend no nonce to run them under, so it shows the page's words only."

const NO_TELLS = "This page was drawn without words to send its Tendy, so nothing was sent."

const labelsWords = (presses: readonly Press[]): string => (presses.length === 0 ? "no press for it to ask for" : `the presses ${presses.map((press) => `"${press.label}"`).join(", ")}`)

const notDeclared = (label: string, presses: readonly Press[]): string => `The page asked for a press "${label}", and it was drawn with ${labelsWords(presses)}: nothing was shown.`

const toldOutcome = (called: Called<"boards.tell">): string | null => {
  if (isRefused(called)) return called.why
  if (isWaits(called)) return `It waits until ${called.machine} can be reached, and was not sent.`
  if (called.kind === "refused") return called.refusal.why
  return null
}

type Told = { readonly kind: "none" } | { readonly kind: "sent"; readonly words: string } | { readonly kind: "refused"; readonly words: string }

const useCall = (): Call => {
  const call = useContext(PressCallContext)
  if (call === null) throw new Error("A page's asks are sent through the call handed in at the app's root.")
  return call
}

function ScriptedFrame({ title, body, nonce, on, tendyName }: { readonly title: string; readonly body: Scripted; readonly nonce: string; readonly on: PressedOn; readonly tendyName: string }) {
  const call = useCall()
  const frame = useRef<HTMLIFrameElement>(null)
  const [asked, setAsked] = useState<readonly number[]>([])
  const [told, setTold] = useState<Told>({ kind: "none" })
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
      const refused = toldOutcome(await call("boards.tell", { board: on.board, region: on.region, words }))
      setTold(refused === null ? { kind: "sent", words } : { kind: "refused", words: refused })
      return refused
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

  return (
    <>
      <iframe ref={frame} title={title} sandbox={framing.sandbox} srcDoc={framing.srcdoc} data-scripted="" className={FRAME} />
      {asked.length === 0 && told.kind === "none" ? null : (
        <div data-page-asks="" className="flex flex-none flex-col gap-2 border-t border-line px-2 py-2">
          {asked.length === 0 ? null : <p className="m-0 text-meta text-muted">The page asks you to press. Only your own click here runs it.</p>}
          {asked.map((at) => {
            const press = shown[at]
            return press === undefined ? null : <PressCard key={at} press={press} on={on} />
          })}
          {told.kind === "sent" ? <p data-page-told="" className="m-0 text-meta text-muted">{`The page sent ${tendyName}, marked as written by its script: “${told.words}”`}</p> : null}
          {told.kind === "refused" ? (
            <p role="alert" data-page-told-refused="" className="m-0 text-meta text-red">
              {told.words}
            </p>
          ) : null}
        </div>
      )}
    </>
  )
}

export function PageFrame({ title, body, on, tendyName }: { readonly title: string; readonly body: FramedBody; readonly on: PressedOn; readonly tendyName: string }) {
  const nonce = windowNonce(document)
  const words = useMemo(() => wordsFraming(body.html), [body.html])
  if (body.kind === "scripted" && nonce !== null) return <ScriptedFrame title={title} body={body} nonce={nonce} on={on} tendyName={tendyName} />
  return (
    <>
      {body.kind === "scripted" ? <p className="m-0 py-1 text-meta text-amber">{NO_NONCE}</p> : null}
      <iframe title={title} sandbox={words.sandbox} srcDoc={words.srcdoc} className={FRAME} />
    </>
  )
}
