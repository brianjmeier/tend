import { concatBytes, decodeBase64, encodeBase64 } from "./frames"

export const STREAM_OBJECT_VERSION = 1
export const STREAM_BLOCK_BYTES = 64 * 1024
export const STREAM_RECORD_MAX_BYTES = 128 * 1024
export const STREAM_CHAT_MAX_BYTES = 512 * 1024
export const STREAM_BOARD_MAX_BYTES = 32 * 1024 * 1024
export const STREAM_INPUT_MAX_BYTES = 1024 * 1024
export const STREAM_DECODE_MAX_BYTES = 64 * 1024 * 1024
export const STREAM_ENCODE_MAX_BYTES = 64 * 1024 * 1024
export const STREAM_COMPRESSION_THRESHOLD = 4 * 1024
export const STREAM_TRANSFER_IDLE_MS = 30_000

export type StreamObjectFailureCode = "malformed-transfer" | "resource-busy" | "resource-limit" | "unsupported-codec" | "unsupported-protocol"
const isFailureCode = (value: unknown): value is StreamObjectFailureCode => value === "resource-busy" || value === "malformed-transfer" || value === "resource-limit" || value === "unsupported-codec" || value === "unsupported-protocol"
export class StreamObjectError extends Error {
  constructor(readonly code: StreamObjectFailureCode, message: string) { super(message); this.name = "StreamObjectError" }
}
function refusal(code: StreamObjectFailureCode, message: string): never { throw new StreamObjectError(code, message) }
export type StreamCodec = (bytes: Uint8Array, options: { maxOutputBytes: number; signal?: AbortSignal }) => Promise<Uint8Array>
export type StreamObjectBudget = {
  readonly usedBytes: number
  reserve(bytes: number): () => void
  /** The waiting admission. A one-shot answer can carry a refusal back to a
   *  caller that will retry; a long-lived stream cannot — the refusal reaches
   *  the desk as a dropped connection — so its object queues for room. */
  reservePatient(bytes: number, signal?: AbortSignal): Promise<() => void>
  readonly waitingCount: number
}
type BudgetWaiter = { readonly bytes: number; admit(release: () => void): void; refuse(error: unknown): void }
export const createStreamObjectBudget = (maxBytes = STREAM_DECODE_MAX_BYTES): StreamObjectBudget => {
  let used = 0
  const waiting: BudgetWaiter[] = []
  const isBeyondBudget = (bytes: number) => !Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxBytes
  const doesFit = (bytes: number) => bytes <= maxBytes - used
  const aborted = (signal?: AbortSignal) => signal?.reason ?? new DOMException("Aborted", "AbortError")
  const take = (bytes: number): (() => void) => {
    used += bytes; let released = false
    return () => { if (!released) { released = true; used -= bytes; drain() } }
  }
  /* Strict arrival order, head of line only: a waiter that does not fit holds
     the queue rather than letting smaller ones past. The board snapshot is the
     largest object here, so best-fit would starve exactly the stream whose
     death this admission exists to prevent. */
  const drain = () => {
    while (waiting.length > 0 && doesFit(waiting[0]!.bytes)) {
      const waiter = waiting.shift()!
      waiter.admit(take(waiter.bytes))
    }
  }
  return {
    get usedBytes() { return used },
    get waitingCount() { return waiting.length },
    reserve(bytes) {
      if (isBeyondBudget(bytes)) refusal("resource-limit", "Stream object exceeded the shared memory budget.")
      if (!doesFit(bytes)) refusal("resource-busy", "Stream memory is busy. Retry when active transfers finish.")
      return take(bytes)
    },
    reservePatient(bytes, signal) {
      /* An object larger than the whole budget is refused even here: no
         departure can ever make room for it. */
      if (isBeyondBudget(bytes)) return Promise.reject(new StreamObjectError("resource-limit", "Stream object exceeded the shared memory budget."))
      if (signal?.aborted) return Promise.reject(aborted(signal))
      if (waiting.length === 0 && doesFit(bytes)) return Promise.resolve(take(bytes))
      const completion = Promise.withResolvers<() => void>()
      const waiter: BudgetWaiter = { bytes, admit: completion.resolve, refuse: completion.reject }
      const onAbort = () => {
        const index = waiting.indexOf(waiter)
        if (index !== -1) waiting.splice(index, 1)
        waiter.refuse(aborted(signal))
      }
      signal?.addEventListener("abort", onAbort, { once: true })
      waiting.push(waiter)
      return completion.promise.finally(() => signal?.removeEventListener("abort", onAbort))
    },
  }
}
const sharedBudget = createStreamObjectBudget()
const sharedEncodeBudget = createStreamObjectBudget(STREAM_ENCODE_MAX_BYTES)
const abortCheck = (signal?: AbortSignal) => { if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError") }

/** Consume transformed output incrementally: a gzip bomb is stopped at its first over-budget chunk. */
const transform = async (bytes: Uint8Array, options: { maxOutputBytes: number; signal?: AbortSignal }, decompress: boolean): Promise<Uint8Array> => {
  abortCheck(options.signal)
  const codec = decompress ? new DecompressionStream("gzip") : new CompressionStream("gzip")
  const writer = codec.writable.getWriter(), reader = codec.readable.getReader()
  const abort = () => { void reader.cancel(options.signal?.reason).catch(() => {}); void writer.abort(options.signal?.reason).catch(() => {}) }
  options.signal?.addEventListener("abort", abort, { once: true })
  const write = (async () => { await writer.write(bytes as Uint8Array<ArrayBuffer>); await writer.close() })()
  void write.catch(() => {})
  const chunks: Uint8Array[] = []; let total = 0
  try {
    for (;;) {
      const next = await reader.read(); abortCheck(options.signal)
      if (next.done) break
      total += next.value.byteLength
      if (total > options.maxOutputBytes) refusal("resource-limit", "Decoded block exceeded its declared length.")
      chunks.push(next.value)
    }
    await write; abortCheck(options.signal)
    return concatBytes(chunks, total)
  } finally {
    options.signal?.removeEventListener("abort", abort)
    await Promise.allSettled([reader.cancel(), writer.abort(), write])
    reader.releaseLock(); writer.releaseLock()
  }
}
export const platformGzip: StreamCodec = (bytes, options) => transform(bytes, options, false)
export const platformGunzip: StreamCodec = (bytes, options) => transform(bytes, options, true)
const utf8 = new TextEncoder()
const frame = (value: unknown): Uint8Array => {
  const result = utf8.encode(JSON.stringify(value) + "\n")
  if (result.length > STREAM_RECORD_MAX_BYTES) refusal("resource-limit", "Stream record exceeded its byte limit.")
  return result
}
export const encodeStreamObjectFailure = (error: StreamObjectError): Uint8Array => frame({
  streamObjectVersion: STREAM_OBJECT_VERSION, type: "failure", code: error.code, message: error.message.slice(0, 1024) || "The stream object was refused.",
})
export type EncodeStreamObjectOptions = { maxObjectBytes?: number; gzip?: StreamCodec; signal?: AbortSignal; budget?: StreamObjectBudget; whenBudgetFull?: "refuse" | "wait" }
/** Each block carries the unchanged serialized logical envelope, independent of transport framing. */
/** Count UTF-8 without first allocating another full-object byte buffer. */
const utf8Length = (text: string, limit: number): number => {
  let bytes = 0
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code < 0x80) bytes++
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length && text.charCodeAt(index + 1) >= 0xdc00 && text.charCodeAt(index + 1) <= 0xdfff) { bytes += 4; index++ }
    else bytes += 3
    if (bytes > limit) refusal("resource-limit", "Stream object exceeded its decoded byte limit.")
  }
  return bytes
}
export async function* encodeStreamObject(value: unknown, options: EncodeStreamObjectOptions = {}): AsyncGenerator<Uint8Array> {
  abortCheck(options.signal)
  let json: string | undefined = JSON.stringify(value)
  if (json === undefined) refusal("malformed-transfer", "Stream object is not JSON serializable.")
  const limit = options.maxObjectBytes ?? STREAM_CHAT_MAX_BYTES
  if (json.length > limit) refusal("resource-limit", "Stream object exceeded its decoded byte limit.")
  const size = utf8Length(json, limit)
  if (size < STREAM_COMPRESSION_THRESHOLD) { yield utf8.encode(json + "\n"); return }
  // A block subarray keeps its entire object alive, including while awaiting
  // compression admission. Reserve that object until the generator retires.
  const budget = options.budget ?? sharedEncodeBudget
  const release = options.whenBudgetFull === "wait"
    ? await budget.reservePatient(size, options.signal)
    : budget.reserve(size)
  try {
    const bytes = utf8.encode(json)
    json = undefined
    const transferId = crypto.randomUUID()
    const base = { streamObjectVersion: STREAM_OBJECT_VERSION, transferId }
    const blocks = Math.ceil(bytes.length / STREAM_BLOCK_BYTES)
    yield frame({ ...base, type: "begin", decodedBytes: bytes.length, blocks })
    for (let index = 0; index < blocks; index++) {
      abortCheck(options.signal)
      const raw = bytes.subarray(index * STREAM_BLOCK_BYTES, (index + 1) * STREAM_BLOCK_BYTES)
      const metadata = { ...base, type: "block", index, rawBytes: raw.length }
      let encoded: Uint8Array | undefined
      if (options.gzip && raw.length >= STREAM_COMPRESSION_THRESHOLD) {
        const compressed = await options.gzip(raw, { maxOutputBytes: STREAM_RECORD_MAX_BYTES, ...(options.signal ? { signal: options.signal } : {}) })
        abortCheck(options.signal)
        if (compressed.length < raw.length) {
          const candidate = frame({ ...metadata, encoding: "gzip", data: encodeBase64(compressed) })
          const identityBytes = frame({ ...metadata, encoding: "identity", data: "" }).length + 4 * Math.ceil(raw.length / 3)
          if (candidate.length < identityBytes) encoded = candidate
        }
      }
      yield encoded ?? frame({ ...metadata, encoding: "identity", data: encodeBase64(raw) })
    }
    abortCheck(options.signal)
    yield frame({ ...base, type: "end", decodedBytes: bytes.length, blocks })
  } finally { release() }
}

export type StreamObjectConsumerOptions = {
  maxObjectBytes?: number
  /** Live EOF is transport loss; finite RPC bodies must end with a complete answer. */
  allowTruncatedClose?: boolean
  transferTimeoutMs?: number
  gunzip?: StreamCodec
  budget?: StreamObjectBudget
  onObject(value: unknown): void | Promise<void>
  onFailure(error: StreamObjectError): void
  onClosed?(): void
}
export type StreamObjectConsumer = { receive(bytes: Uint8Array): Promise<void> | void; closed(): Promise<void> | void; cancel(): void }
/** One active assembly, one bounded input queue, and no decoded event queue. */
export const createStreamObjectConsumer = (options: StreamObjectConsumerOptions): StreamObjectConsumer => {
  const limit = options.maxObjectBytes ?? STREAM_CHAT_MAX_BYTES
  const budget = options.budget ?? sharedBudget
  const gunzip = options.gunzip ?? (typeof DecompressionStream === "undefined" ? undefined : platformGunzip)
  const abort = new AbortController()
  let stopped = false, ending = false, lineLength = 0, queuedBytes = 0
  let transferTimer: ReturnType<typeof setTimeout> | undefined
  const clearTransferTimer = () => { if (transferTimer !== undefined) clearTimeout(transferTimer); transferTimer = undefined }
  let line: Uint8Array | undefined
  let active: { id: string; bytes: Uint8Array; offset: number; index: number; blocks: number; release: () => void } | undefined
  const queue: { bytes: Uint8Array; offset: number }[] = []
  let working = false
  let completion: ReturnType<typeof Promise.withResolvers<void>> | undefined
  const cleanup = () => { stopped = true; clearTransferTimer(); abort.abort(); active?.release(); active = undefined; queue.length = 0; queuedBytes = 0; line = undefined; lineLength = 0 }
  const fail = (error: unknown) => {
    if (stopped) return
    cleanup()
    if (error instanceof StreamObjectError && error.code === "resource-busy" && options.allowTruncatedClose) options.onClosed?.()
    else options.onFailure(error instanceof StreamObjectError ? error : new StreamObjectError("malformed-transfer", error instanceof Error ? error.message : "Invalid stream object."))
  }
  const expireTransfer = () => {
    if (stopped) return
    if (options.allowTruncatedClose) { cleanup(); options.onClosed?.() }
    else fail(new StreamObjectError("malformed-transfer", "The stream object stalled before completion."))
  }
  const armTransferTimer = () => {
    clearTransferTimer()
    transferTimer = setTimeout(expireTransfer, Math.max(1, Math.min(options.transferTimeoutMs ?? STREAM_TRANSFER_IDLE_MS, STREAM_TRANSFER_IDLE_MS)))
  }
  const decoder = new TextDecoder("utf-8", { fatal: true })
  const parse = (bytes: Uint8Array) => JSON.parse(decoder.decode(bytes)) as unknown
  const integer = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0
  const process = (value: unknown, recordBytes: number): void | Promise<void> => {
    if (typeof value !== "object" || value === null || !("streamObjectVersion" in value)) {
      if (recordBytes > limit) refusal("resource-limit", "Stream object exceeded its decoded byte limit.")
      // Controls are allowed between transfer blocks, but cannot replace the assembly.
      return options.onObject(value)
    }
    const r = value as Record<string, unknown>
    if (r.streamObjectVersion !== STREAM_OBJECT_VERSION) refusal("unsupported-protocol", "Unsupported stream object version.")
    if (r.type === "failure") {
      if (!isFailureCode(r.code) || typeof r.message !== "string" || r.message.length === 0 || r.message.length > 1024) refusal("malformed-transfer", "Invalid stream failure record.")
      refusal(r.code, r.message)
    }
    if (typeof r.transferId !== "string" || r.transferId.length === 0 || r.transferId.length > 128) refusal("malformed-transfer", "Invalid stream transfer identity.")
    if (r.type === "begin") {
      if (active) refusal("malformed-transfer", "A stream transfer began before the previous transfer finished.")
      if (!integer(r.decodedBytes) || r.decodedBytes === 0 || !integer(r.blocks) || r.blocks !== Math.ceil(r.decodedBytes / STREAM_BLOCK_BYTES)) refusal("malformed-transfer", "Invalid stream transfer totals.")
      if (r.decodedBytes > limit) refusal("resource-limit", "Stream object exceeded its decoded byte limit.")
      const release = budget.reserve(r.decodedBytes)
      try { active = { id: r.transferId, bytes: new Uint8Array(r.decodedBytes), offset: 0, index: 0, blocks: r.blocks, release } } catch (e) { release(); throw e }
      armTransferTimer()
      return
    }
    const transfer = active
    if (!transfer || transfer.id !== r.transferId) refusal("malformed-transfer", "Stream record has no matching active transfer.")
    if (r.type === "end") {
      if (r.decodedBytes !== transfer.bytes.length || r.blocks !== transfer.blocks || transfer.offset !== transfer.bytes.length || transfer.index !== transfer.blocks) refusal("malformed-transfer", "Stream transfer ended with incomplete totals.")
      const object = parse(transfer.bytes)
      active = undefined; clearTransferTimer(); transfer.release(); return options.onObject(object)
    }
    if (r.type !== "block" || r.index !== transfer.index || transfer.index >= transfer.blocks || !integer(r.rawBytes) || r.rawBytes !== Math.min(STREAM_BLOCK_BYTES, transfer.bytes.length - transfer.offset)) refusal("malformed-transfer", "Invalid stream block order or length.")
    if (r.encoding !== "identity" && r.encoding !== "gzip") refusal("unsupported-codec", "Unsupported stream block encoding.")
    if (typeof r.data !== "string" || r.data.length > Math.ceil(STREAM_BLOCK_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(r.data)) refusal("malformed-transfer", "Invalid stream block bytes.")
    const input = decodeBase64(r.data)
    const append = (decoded: Uint8Array) => {
      if (stopped || active !== transfer) return
      if (decoded.length !== r.rawBytes) refusal("malformed-transfer", "Decoded stream block length does not match its declaration.")
      transfer.bytes.set(decoded, transfer.offset); transfer.offset += decoded.length; transfer.index++; armTransferTimer()
    }
    if (r.encoding === "identity") { append(input); return }
    if (!gunzip) refusal("unsupported-codec", "Gzip decoding is unavailable.")
    return gunzip(input, { maxOutputBytes: r.rawBytes, signal: abort.signal }).then(append)
  }
  const finish = () => {
    if (stopped) return
    if ((lineLength || active) && !options.allowTruncatedClose) { fail(new StreamObjectError("malformed-transfer", "The stream ended with an incomplete object or record.")); return }
    cleanup(); options.onClosed?.()
  }
  const drain = (): void | Promise<void> => {
    try {
      while (!stopped && queue.length) {
        const first = queue[0]!
        while (first.offset < first.bytes.length) {
          const newline = first.bytes.indexOf(10, first.offset)
          const end = newline === -1 ? first.bytes.length : newline
          const length = end - first.offset
          if (lineLength + length >= STREAM_RECORD_MAX_BYTES) refusal("resource-limit", "Stream record exceeded its byte limit.")
          if (length) {
            line ??= new Uint8Array(STREAM_RECORD_MAX_BYTES)
            line.set(first.bytes.subarray(first.offset, end), lineLength)
            lineLength += length
            if (active) armTransferTimer()
          }
          first.offset = newline === -1 ? end : end + 1
          if (newline === -1 || !lineLength) continue
          const recordBytes = lineLength
          const value = parse(line!.subarray(0, lineLength)); lineLength = 0
          const work = process(value, recordBytes)
          if (work) return work.then(() => drain(), error => { fail(error) })
          if (stopped) return
        }
        queuedBytes -= first.bytes.length; queue.shift()
      }
      if (ending) finish()
    } catch (error) { fail(error) }
  }
  return {
    receive(bytes) {
      if (stopped || ending) return
      if (bytes.length > STREAM_INPUT_MAX_BYTES - queuedBytes) { fail(new StreamObjectError("resource-limit", "Stream input exceeded its queued byte limit.")); return }
      queuedBytes += bytes.length; queue.push({ bytes: bytes.slice(), offset: 0 })
      if (working) { completion ??= Promise.withResolvers<void>(); return completion.promise }
      working = true
      let work: void | Promise<void>
      try { work = drain() }
      catch (error) {
        working = false
        completion?.reject(error); completion = undefined
        throw error
      }
      if (work) {
        completion ??= Promise.withResolvers<void>()
        const done = completion
        void work.then(() => { working = false; completion = undefined; done.resolve() }, error => { working = false; completion = undefined; done.reject(error) })
        return done.promise
      }
      working = false; completion?.resolve(); completion = undefined
    },
    closed() {
      if (stopped) return
      ending = true
      if (working) { completion ??= Promise.withResolvers<void>(); return completion.promise }
      finish()
    },
    cancel: cleanup,
  }
}

export const STREAM_OBJECT_CONTENT_TYPE = "application/x-tend-objects"
export const STREAM_OBJECT_ACCEPT = `application/json, ${STREAM_OBJECT_CONTENT_TYPE}`
export const isStreamObjectContentType = (value: string | null | undefined): boolean =>
  value?.split(";")[0]?.trim().toLowerCase() === STREAM_OBJECT_CONTENT_TYPE
export const acceptsStreamObjects = (value: string | null): boolean =>
  value?.split(",").some(part => isStreamObjectContentType(part) && !/;\s*q=0(?:\.0*)?\s*(?:;|$)/.test(part)) === true
/** Finite RPC bodies contain exactly one logical answer, including its semantic wrapper. */
export const decodeStreamObjectBytes = async (bytes: Uint8Array, options: { maxObjectBytes?: number; signal?: AbortSignal } = {}): Promise<unknown> => {
  let result: unknown, count = 0, failure: StreamObjectError | undefined
  const consumer = createStreamObjectConsumer({
    ...options,
    onObject(value) { count++; if (count > 1) throw new StreamObjectError("malformed-transfer", "An object response contained multiple answers."); result = value },
    onFailure(error) { failure = error },
  })
  const abort = () => consumer.cancel()
  options.signal?.addEventListener("abort", abort, { once: true })
  try {
    options.signal?.throwIfAborted()
    for (let offset = 0; offset < bytes.length && !failure; offset += STREAM_BLOCK_BYTES) {
      options.signal?.throwIfAborted()
      await consumer.receive(bytes.subarray(offset, offset + STREAM_BLOCK_BYTES))
    }
    options.signal?.throwIfAborted()
    await consumer.closed()
    options.signal?.throwIfAborted()
    if (failure) throw failure
    if (count !== 1) refusal("malformed-transfer", "An object response contained no complete answer.")
    return result
  } finally { options.signal?.removeEventListener("abort", abort); consumer.cancel() }
}


export const decodeStreamObjectText = (text: string, options: { maxObjectBytes?: number; signal?: AbortSignal } = {}): Promise<unknown> =>
  decodeStreamObjectBytes(utf8.encode(text), options)
