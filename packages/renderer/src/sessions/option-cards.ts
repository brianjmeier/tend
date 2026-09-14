/**
 * A pi ask as OPTION CARDS (h3): the card IS the answer. A `select` lists
 * its options as cards lettered A, B, C… (ordinals, never the agent's own
 * labels); a `confirm` is two cards; an `input` / `editor` has no cards —
 * the composer answers it. Free text always rides the composer. With the
 * transcript focused ↑↓ move between cards, ↵ answers, a letter jumps to
 * its card. Pure; the renderer draws what this decides.
 */

import { FREEFORM_SENTINEL, isFreeformOption, secretAskOf } from "../../../protocol/src/wire-vocabulary"
export { FREEFORM_SENTINEL }

import type { PendingRequest } from "../chat/chat-protocol"

export type OptionCardFacts = {
  readonly letter: string
  readonly title: string
  readonly body?: string
  readonly lean?: boolean
  /** What `sessions.respond` carries when this card is pressed. */
  readonly answer: object
}

export type AskFacts = {
  readonly id: string
  readonly title: string | null
  readonly message: string | null
  readonly cards: readonly OptionCardFacts[]
  /** The composer's Enter answers this ask (input / editor) rather than
   *  prompting the agent. */
  readonly composerAnswers: boolean
  /** A select that also takes free text (pi-ask-user's `allowFreeform`,
   *  its `✏️ Type custom response...` sentinel): the words in the composer
   *  choose its custom mode. The words stay in the composer for explicit
   *  review and submission to a later input. Never a card or automatic send. */
  readonly freeform: boolean
  readonly prefill: string
  /** An input wearing the secret envelope: answered by its own masked
   *  field, never the composer; `open` is the address the answering device
   *  opens on the way (a sign-in page whose code is the answer). */
  readonly secret?: { readonly open?: string }
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export const letterOf = (index: number): string => LETTERS[index] ?? String(index + 1)

/** `Emit only — pred-eng emits…` splits into a title and a body on the
 *  first ` — ` or `: `; a plain option is the title alone. */
const titleAndBody = (option: string): { readonly title: string; readonly body?: string } => {
  const at = option.search(/ — |: /)
  if (at === -1) return { title: option }
  const separator = option.startsWith(" — ", at) ? 3 : 2
  return { title: option.slice(0, at), body: option.slice(at + separator).trim() }
}

const stringOf = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null

export const askOf = (request: PendingRequest): AskFacts => {
  const asked = {
    id: request.id,
    title: stringOf(request.title),
    message: stringOf(request.message),
    prefill: stringOf(request.prefill) ?? "",
    composerAnswers: false,
    freeform: false,
  }
  if (request.method === "select" && Array.isArray(request.options)) {
    const lean = stringOf(request.default) ?? stringOf(request.recommended)
    const options = request.options.map(String)
    return {
      ...asked,
      freeform: options.some(isFreeformOption),
      cards: options.filter((option) => !isFreeformOption(option)).map((option, index) => {
        const value = option
        return {
          letter: letterOf(index),
          ...titleAndBody(value),
          ...(lean !== null && lean === value ? { lean: true } : {}),
          answer: { value },
        }
      }),
    }
  }
  if (request.method === "confirm") {
    return {
      ...asked,
      cards: [
        { letter: "A", title: "Yes", answer: { confirmed: true } },
        { letter: "B", title: "No", answer: { confirmed: false } },
      ],
    }
  }
  const secret = request.method === "input" ? secretAskOf(request.placeholder) : undefined
  if (secret !== undefined) {
    return { ...asked, title: asked.title ?? "Secret", prefill: "", secret, cards: [] }
  }
  return {
    ...asked,
    title: asked.title ?? request.method,
    composerAnswers: request.method === "input" || request.method === "editor",
    cards: [],
  }
}

/* ——— the keyboard model: one focused card among the ask's cards ——— */

/** ↑↓ move (wrapping); a letter jumps; anything else leaves it alone. */
export const nextCardOf = (key: string, focused: number | null, count: number): number | null => {
  if (count === 0) return null
  if (key === "ArrowDown") return focused === null ? 0 : (focused + 1) % count
  if (key === "ArrowUp") return focused === null ? count - 1 : (focused - 1 + count) % count
  if (/^[a-zA-Z]$/.test(key)) {
    const index = LETTERS.indexOf(key.toUpperCase())
    return index !== -1 && index < count ? index : null
  }
  return null
}
