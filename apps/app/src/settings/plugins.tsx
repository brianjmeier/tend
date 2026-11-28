import { useState, type KeyboardEvent } from "react"

import type { Refused, Waits } from "../../../../packages/client/src/index"
import { decodeWith, pluginSheet, sheetWords, wantedOf, type Answer, type Done, type PluginAsking, type PluginPressing, type PluginSheet } from "../../../../packages/protocol/src/index"
import { FIELD } from "../kit/field"
import { cx } from "../kit/icons"
import { Press } from "../kit/primitives"
import { noticeOf, outcomeOf } from "../outcome"
import { Note } from "./note"

export const PLUGIN_LABEL = "A plugin to install: its git address, or the whole path of its folder"

const UNANSWERED = "Tend did not answer about the plugin."

export type PluginCalls = {
  readonly look: (asking: PluginAsking) => Promise<Answer | Refused | Waits>
  readonly press: (pressing: PluginPressing) => Promise<Answer | Refused | Waits>
}

type Heard = { readonly kind: "done"; readonly done: Done } | { readonly kind: "said"; readonly why: string }

const heardOf = (called: Answer | Refused | Waits): Heard => {
  const outcome = outcomeOf(called)
  if (outcome.kind === "answer" && outcome.answer.kind === "done") return { kind: "done", done: outcome.answer.done }
  return { kind: "said", why: noticeOf(called) ?? UNANSWERED }
}

type Step = { readonly kind: "idle" } | { readonly kind: "sheet"; readonly sheet: PluginSheet } | { readonly kind: "refused"; readonly why: string } | { readonly kind: "installed"; readonly words: string }

const sheetIn = (heard: Heard): Step => {
  if (heard.kind === "said") return { kind: "refused", why: heard.why }
  const read = decodeWith(pluginSheet, heard.done["sheet"])
  return read.kind === "decoded" ? { kind: "sheet", sheet: read.value } : { kind: "refused", why: UNANSWERED }
}

function Sheet({ sheet, onPress, onAway }: { readonly sheet: PluginSheet; readonly onPress: () => void; readonly onAway: () => void }) {
  const words = sheetWords(sheet)
  return (
    <section aria-label={words.title} className="flex flex-col gap-2 rounded-press border border-line bg-card p-3 text-ui">
      <span className="font-medium">{words.title}</span>
      {words.said.map((line) => (
        <p key={line} className="m-0 break-words">
          {line}
        </p>
      ))}
      <p className="m-0">{words.listed}</p>
      <ul className="m-0 pl-5 font-mono text-fact">
        {words.files.map((file) => (
          <li key={file} className="break-words">
            {file}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Press kind="primary" icon="download" onClick={onPress}>
          {words.press}
        </Press>
        <Press kind="ghost" icon="x" onClick={onAway}>
          Not now
        </Press>
      </div>
    </section>
  )
}

export function PluginInstall({ calls }: { readonly calls: PluginCalls }) {
  const [draft, setDraft] = useState("")
  const [step, setStep] = useState<Step>({ kind: "idle" })
  const look = async (): Promise<void> => {
    const plugin = draft.trim()
    if (plugin === "") return
    setStep(sheetIn(heardOf(await calls.look({ kind: "install", wanted: wantedOf(plugin) }))))
  }
  const press = async (sheet: PluginSheet): Promise<void> => {
    const heard = heardOf(await calls.press(sheet.press))
    setStep(heard.kind === "done" ? { kind: "installed", words: `Installed ${sheet.name} ${sheet.version} in your folder.` } : { kind: "refused", why: heard.why })
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    void look()
  }
  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label={PLUGIN_LABEL}
          placeholder={PLUGIN_LABEL}
          value={draft}
          className={cx(FIELD, "w-[420px] max-w-full font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint")}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={onKey}
        />
        <Press kind="quiet" icon="search" onClick={() => void look()}>
          Look at it
        </Press>
      </div>
      {step.kind === "sheet" ? <Sheet sheet={step.sheet} onPress={() => void press(step.sheet)} onAway={() => setStep({ kind: "idle" })} /> : null}
      {step.kind === "refused" ? <Note notice={{ words: step.why, tone: "error" }} /> : null}
      {step.kind === "installed" ? (
        <p role="status" className="m-0 break-words pb-1 text-meta text-muted">
          {step.words}
        </p>
      ) : null}
    </div>
  )
}
