import type { TendUploadedFile } from "../../../protocol/src/client"
import type { ChatEntry, QueuedMessage } from "./chat-session"

/** A page may carry a long turn head-first, so the words the transcript
 *  shows are a prefix of the words that were sent. Confirmation reads a
 *  bounded identity that survives that projection — the same field of the
 *  same message on both sides — instead of whole-payload equality. */
export const CONFIRMATION_IDENTITY_CHARS = 512
export const identityOf = (text: string): string => text.slice(0, CONFIRMATION_IDENTITY_CHARS)

export type Delivery = "sending" | "accepted" | "uncertain"
export type OutgoingMessage = {
  readonly key: string
  readonly text: string
  readonly attachments: readonly TendUploadedFile[]
  readonly mode?: "steer" | "followUp"
  delivery: Delivery
  error?: string
  observed: boolean
  epoch: number
}

/** Local custody lasts until a message is observed in the transcript. Idle
 * snapshots and RPC timeouts say nothing about whether a prompt was delivered.
 * Each request keeps its receipt even after its visible row is confirmed, so
 * a late RPC error cannot undo stronger stream evidence. */
export class OutgoingMessages {
  private readonly pending = new Map<string, OutgoingMessage>()
  private epoch = 0
  private remoteQueue: QueuedMessage[] = []

  add(key: string, text: string, attachments: readonly TendUploadedFile[] = [], mode?: "steer" | "followUp", held = false): OutgoingMessage {
    const message: OutgoingMessage = { key, text, attachments: [...attachments], mode, delivery: held ? "accepted" : "sending", observed: false, epoch: this.epoch }
    this.pending.set(key, message)
    return message
  }

  private matches(message: OutgoingMessage, text: string): boolean {
    if (message.epoch !== this.epoch) return false
    if (message.text === text) return true
    /* A head long enough to be one: never a short message that merely opens
       the same way. Occurrence accounting is unchanged — one row, one claim. */
    if (text.length >= CONFIRMATION_IDENTITY_CHARS && identityOf(message.text) === identityOf(text)) return true
    // The daemon appends its attachment manifest after the submitted payload.
    // Match the complete original payload, never just the displayed words.
    if (message.attachments.length === 0) return false
    const prompt = message.text === "" && message.attachments.some(file => file.mimeType.startsWith("image/"))
      ? "Please inspect the attached files." : message.text
    const manifest = `${prompt === "" ? "" : `${prompt}\n\n`}[tend attachments]\n`
    return text === prompt || text.startsWith(manifest)
  }

  confirm(text: string): OutgoingMessage | undefined {
    const message = [...this.pending.values()].find(candidate => this.matches(candidate, text))
    const queuedAt = this.remoteQueue.findIndex(row => message === undefined ? row.text === text : row.key === message.key)
    if (queuedAt !== -1) this.remoteQueue.splice(queuedAt, 1)
    if (message === undefined) return
    message.observed = true
    this.pending.delete(message.key)
    return message
  }

  accept(message: OutgoingMessage): void {
    if (message.delivery !== "uncertain") message.delivery = "accepted"
  }

  uncertain(message: OutgoingMessage, error: unknown): void {
    if (message.observed) return
    message.delivery = "uncertain"
    message.error = error instanceof Error ? error.message : "The send could not be confirmed."
  }

  changeEpoch(held: ReadonlySet<string>): void {
    this.epoch += 1
    this.remoteQueue = []
    for (const message of this.pending.values()) {
      if (held.has(message.key)) {
        message.epoch = this.epoch
        continue
      }
      message.observed = false
      this.uncertain(message, new Error("The session restarted before delivery was confirmed."))
    }
  }

  entries(): ChatEntry[] {
    return [...this.pending.values()].filter(message => message.mode === undefined).map(message => ({
      kind: "user", key: message.key, text: message.text,
      imageCount: message.attachments.filter(file => file.mimeType.startsWith("image/")).length,
      attachmentNames: message.attachments.filter(file => !file.mimeType.startsWith("image/")).map(file => file.name),
      local: true, entryId: null, delivery: message.delivery, deliveryError: message.error,
    }))
  }

  observeQueue(snapshot: { steering: string[]; followUp: string[] }): void {
    const unclaimed = [...this.pending.values()].filter(message => message.mode !== undefined)
    const claim = (mode: "steer" | "followUp", text: string, index: number): QueuedMessage => {
      const at = unclaimed.findIndex(message => message.mode === mode && this.matches(message, text))
      if (at === -1) return { key: `q-${mode}-${index}`, text, mode }
      const message = unclaimed.splice(at, 1)[0]!
      message.observed = true
      message.delivery = "accepted"
      return { key: message.key, text: message.text, mode }
    }
    this.remoteQueue = [
      ...snapshot.steering.map((text, index) => claim("steer", text, index)),
      ...snapshot.followUp.map((text, index) => claim("followUp", text, index)),
    ]
  }

  queue(): QueuedMessage[] {
    const claimed = new Set(this.remoteQueue.map(row => row.key))
    const local = [...this.pending.values()].filter(message => message.mode !== undefined && !claimed.has(message.key))
    const rows = [...this.remoteQueue, ...local.map((message): QueuedMessage => ({
      key: message.key, text: message.text, mode: message.mode!,
      ...(message.delivery === "accepted" ? {} : { delivery: message.delivery, deliveryError: message.error }),
    }))]
    return [...rows.filter(row => row.mode === "steer"), ...rows.filter(row => row.mode === "followUp")]
  }
}
