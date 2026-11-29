import { decodeWith, HEALTH_PATH, type LineMethod, type ProcedureName } from "../../protocol/src/index"
import { LINE_REQUEST_BYTES_BOUND } from "../../protocol/src/phone"
import type { WireOurs } from "../../protocol/src/wire"
import type { Clock, KeyPair } from "../../world/src/index"
import { answerOf, dataReader, errorFrame, followedOf, lineError, parsedJson, refusal, type Client } from "./index"
import { LINE_DOWN, openLine, UNANSWERED, wholeOf, type Down, type Opening, type Place, type Reach, type SealedLine, type Stage } from "./sealed"

export const FIRST_RUNG_MS = 1_000
export const LAST_RUNG_MS = 30_000
export const CHECK_MS = 5_000
export const STEADY_MS = 10_000

export type Sealed = Place & { readonly key: KeyPair }

export type RelayState =
  | { readonly kind: "dialling"; readonly attempt: number }
  | { readonly kind: "sealing"; readonly attempt: number }
  | { readonly kind: "proving"; readonly attempt: number }
  | { readonly kind: "up" }
  | { readonly kind: "waiting"; readonly down: Exclude<Down, { readonly kind: "unpaired" | "outdated" }>; readonly attempt: number; readonly again: number }
  | Extract<Down, { readonly kind: "unpaired" | "outdated" }>
  | { readonly kind: "stopped" }

export type RelayClient = Client & {
  state(): RelayState
  watch(seen: (state: RelayState) => void): () => void
  again(): void
  stop(): void
}

export type RelayReach = Reach & { readonly clock: Clock }

const onItsWay = (state: RelayState): boolean => state.kind === "dialling" || state.kind === "sealing" || state.kind === "proving"

export const rungOf = (failures: number): number => Math.min(FIRST_RUNG_MS * 2 ** (failures - 1), LAST_RUNG_MS)

const encoded = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

const refusedWords = (what: string, status: number, body: string): string => {
  const parsed = parsedJson(body)
  const frame = parsed.kind === "parsed" ? decodeWith(errorFrame, parsed.value) : null
  if (frame?.kind === "decoded") return `${what} was refused: ${frame.value.error.why}`
  return `${what} answered ${status}`
}

type Read = { readonly kind: "read" } | { readonly kind: "broken"; readonly error: Error }

export const relayClient = (sealed: Sealed, reach: RelayReach, ours: WireOurs, tooBig: string): RelayClient => {
  const { clock } = reach
  const watchers = new Set<(state: RelayState) => void>()
  let state: RelayState = { kind: "dialling", attempt: 1 }
  let current: SealedLine | null = null
  let failures = 0
  let timer: unknown = null
  let opening = new AbortController()
  let steadying: unknown = null

  const steady = (): void => {
    if (steadying !== null) clock.clearTimeout(steadying)
    steadying = null
    failures = 0
  }

  const unsteady = (): void => {
    if (steadying !== null) clock.clearTimeout(steadying)
    steadying = null
  }

  const become = (next: RelayState): void => {
    state = next
    for (const seen of [...watchers]) seen(next)
  }

  const settled = (): Promise<SealedLine | null> =>
    new Promise((resolve) => {
      if (!onItsWay(state)) return resolve(current)
      const seen = (next: RelayState): void => {
        if (onItsWay(next)) return
        watchers.delete(seen)
        resolve(current)
      }
      watchers.add(seen)
    })

  const fall = (down: Down): void => {
    current = null
    unsteady()
    if (state.kind === "stopped") return
    if (down.kind === "unpaired" || down.kind === "outdated") return become(down)
    failures += 1
    const delay = rungOf(failures)
    timer = clock.setTimeout(() => {
      timer = null
      dial()
    }, delay)
    become({ kind: "waiting", down, attempt: failures, again: clock.now() + delay })
  }

  const dial = (): void => {
    const attempt = failures + 1
    const mine = new AbortController()
    opening = mine
    become({ kind: "dialling", attempt })
    const staged = (stage: Stage): void => {
      if (opening === mine && state.kind !== "stopped") become({ kind: stage, attempt })
    }
    const threw = (): Opening => ({ kind: "down", down: { kind: "refused", refusal: "failed" } })
    void openLine(reach, sealed, sealed.key, { kind: "prove" }, ours, staged, mine.signal).catch(threw).then((opened) => {
      if (opening !== mine) return opened.kind === "open" ? opened.line.close() : undefined
      if (opened.kind === "denied") return fall({ kind: "unpaired", why: opened.why })
      if (opened.kind === "down") return fall(opened.down)
      if (state.kind === "stopped") return opened.line.close()
      current = opened.line
      steadying = clock.setTimeout(steady, STEADY_MS)
      become({ kind: "up" })
      void opened.line.ended.then((down) => {
        if (current === opened.line) fall(down)
      })
    })
  }

  const check = (line: SealedLine): void => {
    const late = clock.setTimeout(() => line.close(), CHECK_MS)
    void wholeOf(line, "GET", HEALTH_PATH, new Uint8Array()).then(() => clock.clearTimeout(late))
  }

  const followed = async (what: string, method: LineMethod, path: string, body: Uint8Array, signal: AbortSignal, read: (text: string) => Read): Promise<void> => {
    const line = await settled()
    if (signal.aborted) return
    if (line === null) throw new Error(LINE_DOWN)
    if (body.length > LINE_REQUEST_BYTES_BOUND) throw new Error(tooBig)
    return new Promise<void>((resolve, reject) => {
      const decoder = new TextDecoder()
      let status: number | null = null
      let held = ""
      let broken: Error | null = null
      const stop = line.ask(method, path, body, {
        status: (said) => {
          status = said
        },
        bytes: (bytes) => {
          if (broken !== null) return
          const text = held + decoder.decode(bytes, { stream: true })
          if (status !== 200) {
            held = text
            return
          }
          const cut = text.lastIndexOf("\n") + 1
          held = text.slice(cut)
          for (const one of text.slice(0, cut).split("\n").filter((said) => said.trim().length > 0)) {
            const done: Read | null = broken === null ? read(one) : null
            if (done?.kind === "broken") broken = done.error
          }
          if (broken !== null) {
            stop()
            reject(broken)
          }
        },
        end: () => {
          if (broken !== null) return
          if (status === null) return reject(new Error(UNANSWERED))
          if (status !== 200) return reject(new Error(refusedWords(what, status, held)))
          if (signal.aborted) return resolve()
          reject(new Error(`the Mac ended ${what}`))
        },
        lost: (why) => {
          if (broken !== null) return
          if (signal.aborted) return resolve()
          reject(new Error(why))
        },
      })
      signal.addEventListener(
        "abort",
        () => {
          stop()
          resolve()
        },
        { once: true },
      )
    })
  }

  dial()

  return {
    call: async <N extends ProcedureName>(name: N, input: unknown) => {
      const line = await settled()
      if (line === null) return refusal("unreachable", LINE_DOWN)
      const body = encoded(input)
      if (body.length > LINE_REQUEST_BYTES_BOUND) return refusal("invalid", tooBig)
      const answered = await wholeOf(line, "POST", `/v1/rpc/${name}`, body)
      if (answered.kind === "lost") return refusal("unreachable", answered.why)
      if (line === current) steady()
      const parsed = parsedJson(new TextDecoder().decode(answered.body))
      if (parsed.kind === "broken") return refusal("undecodable", `${name}: ${parsed.why}`)
      return answerOf(name, answered.status, parsed.value)
    },
    data: (signal, seen) => {
      const read = dataReader()
      return followed("the data stream", "GET", "/v1/data/stream", new Uint8Array(), signal, (text) => {
        const line = read(text)
        if (line.kind === "broken") return { kind: "broken", error: lineError(line) }
        seen(line.data)
        return { kind: "read" }
      })
    },
    live: (ask, signal, seen) =>
      followed("the line of changes", "POST", "/v1/live", encoded(ask), signal, (text) => {
        const line = followedOf(text)
        if (line.kind === "broken") return { kind: "broken", error: new Error(line.why) }
        seen(line.line)
        return { kind: "read" }
      }),
    state: () => state,
    watch: (seen) => {
      watchers.add(seen)
      return () => watchers.delete(seen)
    },
    again: () => {
      if (state.kind === "up" && current !== null) return check(current)
      if (state.kind !== "waiting" && state.kind !== "outdated" && !onItsWay(state)) return
      opening.abort()
      if (timer !== null) clock.clearTimeout(timer)
      timer = null
      dial()
    },
    stop: () => {
      opening.abort()
      unsteady()
      if (timer !== null) clock.clearTimeout(timer)
      timer = null
      become({ kind: "stopped" })
      current?.close()
      current = null
    },
  }
}
