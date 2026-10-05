import type { TendChatPort, TendUploadedFile } from "../../../protocol/src/client"
import { ATTACHMENT_MANIFEST_HEADER, textFingerprint } from "../../../protocol/src/conversation-pages"
import type { ChatEntry, QueuedMessage } from "./chat-session"

export const witnessOf = (text: string): string => textFingerprint(text)

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : "The send could not be confirmed."

const RESTARTED = new Error("The session restarted before delivery was confirmed.")

export type Witness = { whole?: string; submitted?: string }

export type Delivery = "sending" | "accepted" | "failed"
export type OutgoingMessage = {
  readonly key: string
  readonly text: string
  readonly attachments: readonly TendUploadedFile[]
  readonly mode?: string
  readonly recall: string | null
  readonly invocationId: string
  delivery: Delivery
  error?: string
  observed: boolean
  epoch: number
  prepared?: Parameters<TendChatPort["prompt"]>[1]
}

const textOf = (message: OutgoingMessage): string => message.prepared?.message ?? message.text
const attachmentsOf = (message: OutgoingMessage): readonly TendUploadedFile[] => message.prepared?.attachments ?? message.attachments

export type QueuedSnapshot = readonly { readonly mode?: string; readonly message: string }[]

export class OutgoingMessages {
  private readonly pending = new Map<string, OutgoingMessage>()
  private epoch = 0
  private remoteQueue: QueuedMessage[] = []

  constructor(private readonly mint: () => string) {}

  add(key: string, text: string, recall: string | null, attachments: readonly TendUploadedFile[] = [], mode?: string, held = false): OutgoingMessage {
    const message: OutgoingMessage = { key, text, attachments: [...attachments], mode, recall, invocationId: this.mint(), delivery: held ? "accepted" : "sending", observed: false, epoch: this.epoch }
    this.pending.set(key, message)
    return message
  }

  private promptOf(message: OutgoingMessage): string {
    return textOf(message) === "" && attachmentsOf(message).some(file => file.mimeType.startsWith("image/"))
      ? "Please inspect the attached files." : textOf(message)
  }

  private matches(message: OutgoingMessage, text: string, witness?: Witness): boolean {
    if (message.epoch !== this.epoch) return false
    const prompt = this.promptOf(message)
    if (witness !== undefined) {
      if (witness.whole !== undefined && witnessOf(textOf(message)) === witness.whole) return true
      return attachmentsOf(message).length > 0
        && witness.submitted !== undefined
        && witnessOf(prompt) === witness.submitted
    }
    if (textOf(message) === text) return true
    if (attachmentsOf(message).length === 0) return false
    const manifest = `${prompt === "" ? "" : `${prompt}\n\n`}${ATTACHMENT_MANIFEST_HEADER}\n`
    return text === prompt || text.startsWith(manifest)
  }

  confirm(text: string, witness?: Witness): OutgoingMessage | undefined {
    const message = [...this.pending.values()].find(candidate => this.matches(candidate, text, witness))
    const queuedAt = this.remoteQueue.findIndex(row => message === undefined ? row.text === text : row.key === message.key)
    if (queuedAt !== -1) this.remoteQueue.splice(queuedAt, 1)
    if (message === undefined) return
    message.observed = true
    this.pending.delete(message.key)
    return message
  }

  attempt(message: OutgoingMessage): number {
    message.epoch = this.epoch
    return this.epoch
  }

  accept(message: OutgoingMessage, attemptEpoch: number): void {
    if (attemptEpoch !== this.epoch) {
      this.failed(message, RESTARTED)
      return
    }
    message.delivery = "accepted"
    delete message.error
  }

  retrying(message: OutgoingMessage, error: unknown): void {
    if (message.observed) return
    message.error = reasonOf(error)
  }

  failed(message: OutgoingMessage, error: unknown): void {
    if (message.observed) return
    message.delivery = "failed"
    message.error = reasonOf(error)
  }

  retry(key: string): OutgoingMessage | undefined {
    const message = this.pending.get(key)
    if (message === undefined || message.delivery !== "failed") return undefined
    message.delivery = "sending"
    delete message.error
    return message
  }

  deleteFailed(key: string): boolean {
    const message = this.pending.get(key)
    if (message?.delivery !== "failed" || message.observed) return false
    return this.pending.delete(key)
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
      if (message.delivery === "accepted") this.failed(message, RESTARTED)
    }
  }

  entries(): ChatEntry[] {
    return [...this.pending.values()].filter(message => message.mode === undefined).map(message => ({
      kind: "user", key: message.key, text: textOf(message),
      imageCount: attachmentsOf(message).filter(file => file.mimeType.startsWith("image/")).length,
      attachmentNames: attachmentsOf(message).filter(file => !file.mimeType.startsWith("image/")).map(file => file.name),
      local: true, entryId: null, delivery: message.delivery, deliveryError: message.error,
    }))
  }

  observeQueue(snapshot: QueuedSnapshot, queued: (mode: string | undefined) => boolean): void {
    const unclaimed = [...this.pending.values()].filter(message => message.mode !== undefined)
    this.remoteQueue = snapshot.map((entry, index): QueuedMessage => {
      const mode = entry.mode ?? ""
      const at = unclaimed.findIndex(message => message.mode === entry.mode && this.matches(message, entry.message))
      if (at === -1) return { key: `q-${mode}-${index}`, text: entry.message, mode, queued: queued(entry.mode) }
      const message = unclaimed.splice(at, 1)[0]!
      message.observed = true
      message.delivery = "accepted"
      return { key: message.key, text: textOf(message), mode, queued: queued(entry.mode), ...(attachmentsOf(message).length === 0 ? {} : { attachmentNames: attachmentsOf(message).map(file => file.name) }) }
    })
  }

  queue(queued: (mode: string | undefined) => boolean): QueuedMessage[] {
    const claimed = new Set(this.remoteQueue.map(row => row.key))
    const local = [...this.pending.values()].filter(message => message.mode !== undefined && !claimed.has(message.key))
    const rows = [...this.remoteQueue, ...local.map((message): QueuedMessage => ({
      key: message.key, text: textOf(message), mode: message.mode!, queued: queued(message.mode), ...(attachmentsOf(message).length === 0 ? {} : { attachmentNames: attachmentsOf(message).map(file => file.name) }),
      ...(message.delivery === "accepted" ? {} : { delivery: message.delivery, deliveryError: message.error }),
    }))]
    return [...rows.filter(row => !row.queued), ...rows.filter(row => row.queued)]
  }
}
