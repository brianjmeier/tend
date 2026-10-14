import type { TendChatPort, TendMessageDelivery, TendUploadedFile } from "../../../protocol/src/client"
import { ATTACHMENT_MANIFEST_HEADER, recordedTurnOf, sentTurnOf, textFingerprint, type DeliveredMail, type SentTurn } from "../../../protocol/src/conversation-pages"
import type { ChatEntry, QueuedMessage } from "./chat-session"
import { isLongMessageNotice } from "../../../protocol/src/long-message"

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
  readonly asked: TendMessageDelivery
  isQueued: boolean
  hasLeftQueue: boolean
  readonly recall: string | null
  readonly invocationId: string
  delivery: Delivery
  error?: string
  observed: boolean
  epoch: number
  prepared?: Parameters<TendChatPort["prompt"]>[1]
}

type OrderedMessage = OutgoingMessage & { readonly order: number }

const textOf = (message: OutgoingMessage): string => message.prepared?.message ?? message.text
const attachmentsOf = (message: OutgoingMessage): readonly TendUploadedFile[] => message.prepared?.attachments ?? message.attachments

const turnOfMessage = (message: OutgoingMessage): SentTurn =>
  sentTurnOf(message.recall === null ? textOf(message) : message.recall, textOf(message), attachmentsOf(message))

export type QueuedSnapshot = readonly { readonly delivery: TendMessageDelivery; readonly message: string; readonly mail?: DeliveredMail }[]

export class OutgoingMessages {
  private readonly pending = new Map<string, OrderedMessage>()
  private readonly order = new Map<string, number>()
  private epoch = 0
  private nextOrder = 0
  private remoteQueue: QueuedMessage[] = []

  constructor(private readonly mint: () => string) {}

  add(key: string, text: string, recall: string | null, attachments: readonly TendUploadedFile[], asked: TendMessageDelivery, isQueued: boolean, held = false): OutgoingMessage {
    const message: OrderedMessage = { key, text, attachments: [...attachments], asked, isQueued, hasLeftQueue: false, recall, invocationId: this.mint(), delivery: held ? "accepted" : "sending", observed: false, epoch: this.epoch, order: this.nextOrder++ }
    this.pending.set(key, message)
    this.order.set(key, message.order)
    return message
  }

  private promptOf(message: OutgoingMessage): string {
    return textOf(message) === "" && attachmentsOf(message).some(file => file.mimeType.startsWith("image/"))
      ? "Please inspect the attached files." : textOf(message)
  }

  private matches(message: OutgoingMessage, text: string, witness?: Witness): boolean {
    return message.epoch === this.epoch && this.carries(message, text, witness)
  }

  private carries(message: OutgoingMessage, text: string, witness?: Witness): boolean {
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

  private isPartOf(message: OutgoingMessage, text: string): boolean {
    const part = textOf(message)
    return message.epoch === this.epoch && message.hasLeftQueue && part !== "" &&
      (text.startsWith(`${part}\n\n`) || text.endsWith(`\n\n${part}`) || text.includes(`\n\n${part}\n\n`))
  }

  private confirmJoined(text: string): OutgoingMessage | undefined {
    const left = [...this.pending.values()].filter(candidate => candidate.epoch === this.epoch && candidate.hasLeftQueue)
    const joined = isLongMessageNotice(text) ? left : left.filter(candidate => this.isPartOf(candidate, text))
    for (const message of joined) {
      message.observed = true
      this.pending.delete(message.key)
    }
    return joined[0]
  }

  confirmCarried(text: string, witness: Witness | undefined): OutgoingMessage | undefined {
    const message = [...this.pending.values()].find(candidate => candidate.epoch < this.epoch && this.carries(candidate, text, witness))
    if (message === undefined) return undefined
    message.observed = true
    this.pending.delete(message.key)
    return message
  }

  confirm(text: string, witness?: Witness): OutgoingMessage | undefined {
    const message = [...this.pending.values()].find(candidate => this.matches(candidate, text, witness))
    if (message === undefined) return this.confirmJoined(text)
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
    void error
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
    return [...this.pending.values()].filter(message => !message.isQueued).map(message => ({
      kind: "user", key: message.key, text: textOf(message),
      imageCount: attachmentsOf(message).filter(file => file.mimeType.startsWith("image/")).length,
      turn: turnOfMessage(message),
      local: true, entryId: null, delivery: message.delivery, deliveryError: message.error,
    }))
  }

  mergeEntries(base: readonly ChatEntry[]): ChatEntry[] {
    const pending = this.entries()
      .map(entry => ({ entry, order: this.order.get(entry.key) }))
      .filter((held): held is { entry: ChatEntry; order: number } => held.order !== undefined)
      .sort((left, right) => left.order - right.order)
    let at = 0
    const merged: ChatEntry[] = []
    const flushBefore = (order: number): void => {
      while (at < pending.length && pending[at]!.order < order) merged.push(pending[at++]!.entry)
    }
    for (const entry of base) {
      if (entry.kind === "user") {
        const order = this.order.get(entry.key)
        if (order !== undefined) flushBefore(order)
      }
      merged.push(entry)
    }
    while (at < pending.length) merged.push(pending[at++]!.entry)
    return merged
  }

  observeQueue(snapshot: QueuedSnapshot): void {
    const before = new Set(this.remoteQueue.map(row => row.key))
    const unclaimed = [...this.pending.values()]
    this.remoteQueue = snapshot.map((entry, index): QueuedMessage => {
      if (entry.mail !== undefined) return { key: `q-${entry.delivery}-${index}`, text: entry.message, queued: entry.delivery, turn: recordedTurnOf(entry.message), mail: entry.mail }
      const at = unclaimed.findIndex(message => this.matches(message, entry.message))
      if (at === -1) return { key: `q-${entry.delivery}-${index}`, text: entry.message, queued: entry.delivery, turn: recordedTurnOf(entry.message) }
      const message = unclaimed.splice(at, 1)[0]!
      message.observed = true
      message.isQueued = true
      message.delivery = "accepted"
      return { key: message.key, text: textOf(message), queued: entry.delivery, turn: turnOfMessage(message) }
    })
    const after = new Set(this.remoteQueue.map(row => row.key))
    for (const key of before) {
      const message = this.pending.get(key)
      if (message !== undefined && !after.has(key)) message.hasLeftQueue = true
    }
  }

  withdrawn(messages: readonly string[]): void {
    for (const text of messages) {
      const message = [...this.pending.values()].find(candidate => candidate.isQueued && this.matches(candidate, text))
      if (message !== undefined) this.pending.delete(message.key)
    }
  }

  queue(): QueuedMessage[] {
    const claimed = new Set(this.remoteQueue.map(row => row.key))
    const local = [...this.pending.values()].filter(message => message.isQueued && !claimed.has(message.key))
    const rows = [...this.remoteQueue, ...local.map((message): QueuedMessage => ({
      key: message.key, text: textOf(message), queued: message.asked, turn: turnOfMessage(message),
      ...(message.delivery === "accepted" ? {} : { delivery: message.delivery, deliveryError: message.error }),
    }))]
    return [...rows.filter(row => row.queued === "steer"), ...rows.filter(row => row.queued === "queue")]
  }
}
