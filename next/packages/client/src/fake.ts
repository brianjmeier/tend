import type { InputOf, ProcedureName } from "../../protocol/src/index"
import type { Data } from "../../view/src/index"
import { answerOf, refusal, WAITS_STATUS, type Client, type WireError } from "./index"

export type Frame = { readonly kind: "answer"; readonly body: unknown } | { readonly kind: "error"; readonly status: number; readonly error: WireError } | { readonly kind: "waits"; readonly id: string; readonly machine: string }

export type Script = { readonly [N in ProcedureName]?: (input: InputOf<N>) => Frame }

export type Scene = { readonly reachable: boolean; readonly script: Script; readonly stream: readonly Data[] }

export type Called = { readonly name: ProcedureName; readonly input: unknown }

export type FakeClient = Client & {
  readonly calls: readonly Called[]
  readonly dials: () => number
  readonly reaches: (reachable: boolean) => void
  readonly show: (data: Data) => void
  readonly breaks: (why: string) => void
  readonly ends: () => void
  readonly holds: () => () => void
}

export const answered = (body: unknown): Frame => ({ kind: "answer", body })

export const failed = (status: number, kind: string, why: string): Frame => ({ kind: "error", status, error: { kind, why } })

export const waiting = (id: string, machine: string): Frame => ({ kind: "waits", id, machine })

const UNREACHABLE = "nothing answers at the daemon's address"

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

type Watcher = { readonly seen: (data: Data) => void; readonly broke: (why: string) => void; readonly ended: () => void }

export const fakeClient = (scene: Scene): FakeClient => {
  const calls: Called[] = []
  const watchers = new Set<Watcher>()
  const lines: Data[] = [...scene.stream]
  let reachable = scene.reachable
  let dials = 0
  let held: Promise<void> = Promise.resolve()
  return {
    calls,
    dials: () => dials,
    reaches: (now) => {
      reachable = now
    },
    call: async (name, input) => {
      calls.push({ name, input })
      await held
      if (!reachable) return refusal("unreachable", UNREACHABLE)
      const scripted = scene.script[name] as ((input: unknown) => Frame) | undefined
      if (scripted === undefined) return answerOf(name, 404, { error: { kind: "unknown", why: `no procedure ${name}` } })
      const frame = scripted(wire(input))
      if (frame.kind === "error") return answerOf(name, frame.status, { error: frame.error })
      if (frame.kind === "waits") return answerOf(name, WAITS_STATUS, { waits: { id: frame.id, machine: frame.machine } })
      return answerOf(name, 200, wire(frame.body))
    },
    data: (signal, seen) =>
      new Promise<void>((resolve, reject) => {
        dials += 1
        if (!reachable) {
          reject(new Error(UNREACHABLE))
          return
        }
        const watcher: Watcher = {
          seen,
          broke: (why) => {
            watchers.delete(watcher)
            reject(new Error(why))
          },
          ended: () => {
            watchers.delete(watcher)
            resolve()
          },
        }
        watchers.add(watcher)
        signal.addEventListener("abort", () => {
          watchers.delete(watcher)
          resolve()
        })
        lines.forEach((data) => seen(data))
      }),
    show: (data) => {
      lines.push(data)
      watchers.forEach((watcher) => watcher.seen(data))
    },
    breaks: (why) => [...watchers].forEach((watcher) => watcher.broke(why)),
    ends: () => [...watchers].forEach((watcher) => watcher.ended()),
    holds: () => {
      const { promise, resolve } = Promise.withResolvers<void>()
      held = promise
      return () => {
        held = Promise.resolve()
        resolve()
      }
    },
  }
}
