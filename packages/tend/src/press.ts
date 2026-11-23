import { pressesOf, type Answer, type Json, type Maker, type Press, type PressEnded, type RegionId, type View } from "../../protocol/src/index"
import { refused } from "./answers"
import { canonical } from "./ports"

export type Sent = { readonly region: RegionId; readonly at: number; readonly label: string; readonly tool: string; readonly input: Json }

export type PressHeld = { readonly kind: "held"; readonly press: Press; readonly drawnBy: Maker } | { readonly kind: "refused"; readonly answer: Answer }

export type Shown = { readonly view: View; readonly drawnBy: Maker } | null

const AGAIN = "it was drawn again since, so press it again from the board"

const sameInput = (one: Json, other: Json): boolean => JSON.stringify(canonical(one)) === JSON.stringify(canonical(other))

const refusing = (why: string): PressHeld => ({ kind: "refused", answer: refused("invalid", why) })

export const heldPress = (name: string, shown: Shown, sent: Sent): PressHeld => {
  if (shown === null) return refusing(`${name}'s board shows nothing drawn in ${sent.region} now, so it holds no press to make`)
  const held = pressesOf(shown.view)
  const press = held[sent.at]
  if (press === undefined) return refusing(`${sent.region} on ${name}'s board holds ${held.length === 1 ? "1 press" : `${held.length} presses`} now, and none at ${sent.at}: ${AGAIN}`)
  if (press.label !== sent.label) return refusing(`${sent.region} on ${name}'s board shows "${press.label}" at ${sent.at} now, not "${sent.label}": ${AGAIN}`)
  if (press.tool !== sent.tool) return refusing(`"${press.label}" in ${sent.region} on ${name}'s board calls ${press.tool} now, not ${sent.tool}: ${AGAIN}`)
  if (!sameInput(press.input, sent.input)) return refusing(`"${press.label}" in ${sent.region} on ${name}'s board calls ${press.tool} with the input it was drawn with, and this press sent another: the input is not the one drawn`)
  return { kind: "held", press, drawnBy: shown.drawnBy }
}

export const notLoadedWords = (label: string, tool: string): string => `"${label}" calls ${tool}, and no tool ${tool} is loaded here, so the press runs nothing`

export const pressElsewhereWords = (to: string): string => `${to} is not hosted on the machine that hosts this board, and a press hands words only to a Tendy hosted beside its board: nothing was said`

export const pressEndedOf = (answer: Answer): PressEnded => (answer.kind === "refused" ? { kind: "refused", words: answer.refusal.why } : { kind: "ran" })
