import type { TendUploadedFile } from "../../../protocol/src/client"
import { ATTACHMENT_MANIFEST_HEADER, textFingerprint } from "../../../protocol/src/conversation-pages"
import type { ChatEntry, QueuedMessage } from "./chat-session"

/** A page may carry a long turn head-first, so the words the transcript
 *  shows are only the opening of the words that were sent. What confirms a
 *  send is then the daemon's witness for the WHOLE payload, carried beside
 *  the head — never the head itself, which two different messages can
 *  share. */
export const witnessOf = (text: string): string => textFingerprint(text)

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : "The send could not be confirmed."

const RESTARTED = new Error("The session restarted before delivery was confirmed.")

/** What the daemon says about a payload it carried head-first: the witness
 *  for the whole message, and for the words submitted before Tend's own
 *  attachment manifest was appended to them. */
export type Witness = { whole?: string; submitted?: string }

/** sending = on the wire or waiting its backoff (with the last attempt's
 *  reason in `error` once one has failed); failed = the ladder is spent,
 *  only the person's Retry sends again. */
export type Delivery = "sending" | "accepted" | "failed"
export type OutgoingMessage = {
  readonly key: string
  readonly text: string
  readonly attachments: readonly TendUploadedFile[]
  /** One of the program's declared delivery modes; absent is a plain prompt. */
  readonly mode?: string
  /** The words as typed, for the daemon's sent history; null keeps none. */
  readonly recall: string | null
  /** The daemon's exactly-once key for this send: every attempt, automatic
   *  or the person's Retry, carries the same one, so a message whose answer
   *  was lost in flight is never prompted twice. */
  readonly invocationId: string
  delivery: Delivery
  error?: string
  observed: boolean
  epoch: number
}

/** The program's queue as the snapshot carries it: each held message in
 *  the mode it was sent through. */
export type QueuedSnapshot = readonly { readonly mode?: string; readonly message: string }[]

/** Local custody lasts until a message is observed in the transcript. Idle
 * snapshots and RPC timeouts say nothing about whether a prompt was delivered.
 * Each request keeps its receipt even after its visible row is confirmed, so
 * a late RPC error cannot undo stronger stream evidence. */
export class OutgoingMessages {
  private readonly pending = new Map<string, OutgoingMessage>()
  private epoch = 0
  private remoteQueue: QueuedMessage[] = []

  /** `mint` names each message's one invocation id. */
  constructor(private readonly mint: () => string) {}

  add(key: string, text: string, recall: string | null, attachments: readonly TendUploadedFile[] = [], mode?: string, held = false): OutgoingMessage {
    const message: OutgoingMessage = { key, text, attachments: [...attachments], mode, recall, invocationId: this.mint(), delivery: held ? "accepted" : "sending", observed: false, epoch: this.epoch }
    this.pending.set(key, message)
    return message
  }

  /** The words this side submitted, as the daemon will have received them:
   *  an image-only send reaches the program under Tend's own sentence. */
  private promptOf(message: OutgoingMessage): string {
    return message.text === "" && message.attachments.some(file => file.mimeType.startsWith("image/"))
      ? "Please inspect the attached files." : message.text
  }

  private matches(message: OutgoingMessage, text: string, witness?: Witness): boolean {
    if (message.epoch !== this.epoch) return false
    const prompt = this.promptOf(message)
    /* A witness is authoritative and stands alone. The words on the page are
       a head, and one message's head can BE another's whole text — so once
       the daemon has named the payload, nothing about the display may
       override it. `submitted` is the same words before Tend appended its
       attachment manifest, which this side cannot reconstruct. */
    if (witness !== undefined) {
      if (witness.whole !== undefined && witnessOf(message.text) === witness.whole) return true
      /* Only a send that carried files can be the one Tend enriched: the
         submitted witness is the words UNDER a manifest, and a plain message
         that happens to say the same words did not put them there. */
      return message.attachments.length > 0
        && witness.submitted !== undefined
        && witnessOf(prompt) === witness.submitted
    }
    if (message.text === text) return true
    // The daemon appends its attachment manifest after the submitted payload.
    // Match the complete original payload, never just the displayed words.
    if (message.attachments.length === 0) return false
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

  /** An attempt begins by adopting the message into the current epoch —
   *  only the stream ahead can confirm it — and answers that epoch, so the
   *  acceptance can tell whether the session restarted underneath it. */
  attempt(message: OutgoingMessage): number {
    message.epoch = this.epoch
    return this.epoch
  }

  /** The daemon took the words. Unless the session restarted while they
   *  crossed: then whether pi still has them is unknown, and only the
   *  person's Retry sends again. */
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

  /** The person's Retry: a failed message goes back on the wire. Anything
   *  but a failed message answers nothing. */
  retry(key: string): OutgoingMessage | undefined {
    const message = this.pending.get(key)
    if (message === undefined || message.delivery !== "failed") return undefined
    message.delivery = "sending"
    delete message.error
    return message
  }

  /** The session restarted. A send still on its ladder keeps walking — the
   *  next attempt adopts the new epoch and is safe under its id — but one
   *  the daemon had accepted and pi never echoed may be lost with the old
   *  child, and only the person can say it again. */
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
      kind: "user", key: message.key, text: message.text,
      imageCount: message.attachments.filter(file => file.mimeType.startsWith("image/")).length,
      attachmentNames: message.attachments.filter(file => !file.mimeType.startsWith("image/")).map(file => file.name),
      local: true, entryId: null, delivery: message.delivery, deliveryError: message.error,
    }))
  }

  /** The program's queue, as the snapshot carries it: a held copy of ours
   *  is claimed by its mode and words; the rest are other hands' rows. */
  observeQueue(snapshot: QueuedSnapshot, queued: (mode: string | undefined) => boolean): void {
    const unclaimed = [...this.pending.values()].filter(message => message.mode !== undefined)
    this.remoteQueue = snapshot.map((entry, index): QueuedMessage => {
      const mode = entry.mode ?? ""
      const at = unclaimed.findIndex(message => message.mode === entry.mode && this.matches(message, entry.message))
      if (at === -1) return { key: `q-${mode}-${index}`, text: entry.message, mode, queued: queued(entry.mode) }
      const message = unclaimed.splice(at, 1)[0]!
      message.observed = true
      message.delivery = "accepted"
      return { key: message.key, text: message.text, mode, queued: queued(entry.mode) }
    })
  }

  /** What waits on the agent, in reading order: the modes that steer the
   *  running turn before the ones that land after it. */
  queue(queued: (mode: string | undefined) => boolean): QueuedMessage[] {
    const claimed = new Set(this.remoteQueue.map(row => row.key))
    const local = [...this.pending.values()].filter(message => message.mode !== undefined && !claimed.has(message.key))
    const rows = [...this.remoteQueue, ...local.map((message): QueuedMessage => ({
      key: message.key, text: message.text, mode: message.mode!, queued: queued(message.mode),
      ...(message.delivery === "accepted" ? {} : { delivery: message.delivery, deliveryError: message.error }),
    }))]
    return [...rows.filter(row => !row.queued), ...rows.filter(row => row.queued)]
  }
}
