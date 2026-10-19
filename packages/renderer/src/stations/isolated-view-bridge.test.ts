import "../../test-support/test-dom"
import { expect, test } from "bun:test"

import {
  decodeStageMove, decodeViewAction, MAX_STAGE_MOVES_PER_WINDOW, openIsolatedViewChannel, postIsolatedViewPort, STAGE_MOVE_WINDOW_MS,
  type IsolatedStage, type StageMove,
} from "./isolated-view-bridge"

const ignoreMoves: IsolatedStage = { sessionOwner: () => "workers", move: () => {}, now: () => 0 }

test("the real frame poster refuses a frame with no receiving window", () => {
  const frame = document.createElement("iframe")
  const channel = new MessageChannel()
  try {
    expect(frame.contentWindow).toBeNull()
    expect(() => postIsolatedViewPort(frame, channel.port2)).toThrow("The authored view frame has no receiving window.")
  } finally {
    channel.port1.close()
    channel.port2.close()
  }
})

test("an isolated view has only a bounded action message, never a signing request", () => {
  expect(decodeViewAction({ kind: "sign", audience: "home.peer-seal", nonce: "stolen" })).toBeNull()
  expect(decodeViewAction({ kind: "key", name: "phone" })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })).toEqual({ id: 1, name: "fix", input: { pr: 42 } })
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { words: "x".repeat(17_000) } })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "../sign", input: {} })).toBeNull()
})

test("an action without a station keeps pressing its own station", async () => {
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })).toEqual({ id: 1, name: "fix", input: { pr: 42 } })
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  let release!: () => void
  const acted = new Promise<void>((resolve) => { release = resolve })
  const calls: unknown[] = []
  const channel = openIsolatedViewChannel(frame, "workers", async (station, action, input) => {
    calls.push({ station, action, input }); release(); return { accepted: true }
  }, () => true, (_frame, port) => { visitor = port }, ignoreMoves)
  visitor!.postMessage({ kind: "sign", audience: "home.home-seal" })
  visitor!.postMessage({ kind: "action", id: 1, name: "fix", input: { pr: 42 } })
  await acted
  expect(calls).toEqual([{ station: "workers", action: "fix", input: { pr: 42 } }])
  channel.close()
})

test("an action may name the station it presses, so a peer view reaches another station through the parent", async () => {
  expect(decodeViewAction({ kind: "action", id: 2, name: "fix", stationId: "prs", input: { pr: 42 } })).toEqual({ id: 2, name: "fix", stationId: "prs", input: { pr: 42 } })
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  let release!: () => void
  const acted = new Promise<void>((resolve) => { release = resolve })
  const calls: unknown[] = []
  const channel = openIsolatedViewChannel(frame, "workers", async (station, action, input) => {
    calls.push({ station, action, input }); release(); return { accepted: true }
  }, () => true, (_frame, port) => { visitor = port }, ignoreMoves)
  visitor!.postMessage({ kind: "action", id: 2, name: "fix", stationId: "prs", input: { pr: 42 } })
  await acted
  expect(calls).toEqual([{ station: "prs", action: "fix", input: { pr: 42 } }])
  channel.close()
})

test("a named station must be a station id or the whole action is refused", () => {
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: "../sign", input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: "", input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: "x".repeat(81), input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: 123, input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: { id: "prs" }, input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: ["prs"], input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "action", id: 1, name: "fix", stationId: null, input: {} })).toBeNull()
  expect(decodeViewAction({ kind: "sign", audience: "home.peer-seal", nonce: "stolen", stationId: "prs" })).toBeNull()
})

test("a refused station answers the frame with the parent's refusal and the port stays usable", async () => {
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  const errorSeen = Promise.withResolvers<unknown>()
  const resultSeen = Promise.withResolvers<unknown>()
  const channel = openIsolatedViewChannel(frame, "workers", async (station, action, input) => {
    if (station === "vanished") throw new Error('The station "vanished" has no known owner.')
    return { station, action, input }
  }, () => true, (_frame, port) => {
    visitor = port
    port.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data
      if (typeof data !== "object" || data === null || !("kind" in data)) return
      if (data.kind === "action-error") errorSeen.resolve(data)
      if (data.kind === "action-result") resultSeen.resolve(data)
    }
  }, ignoreMoves)
  visitor!.postMessage({ kind: "action", id: 9, name: "run", stationId: "vanished", input: {} })
  expect(await errorSeen.promise).toEqual({ kind: "action-error", id: 9, message: 'The station "vanished" has no known owner.' })
  visitor!.postMessage({ kind: "action", id: 10, name: "run", stationId: "workers", input: { pr: 7 } })
  expect(await resultSeen.promise).toEqual({ kind: "action-result", id: 10, result: { station: "workers", action: "run", input: { pr: 7 } } })
  channel.close()
})

test("a press the frame abandoned frees its host slot while the dispatch is still in flight", async () => {
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  const dispatched: number[] = []
  const eighth = Promise.withResolvers<void>(), ninth = Promise.withResolvers<void>()
  const channel = openIsolatedViewChannel(frame, "workers", (_station, _action, input) => {
    dispatched.push((input as { index: number }).index)
    if (dispatched.length === 8) eighth.resolve()
    if (dispatched.length === 9) ninth.resolve()
    return new Promise<object>(() => {})
  }, () => true, (_frame, port) => { visitor = port }, ignoreMoves)
  for (let index = 1; index <= 9; index += 1) visitor!.postMessage({ kind: "action", id: index, name: "run", input: { index } })
  await eighth.promise
  visitor!.postMessage({ kind: "action-abandoned", id: 1 })
  visitor!.postMessage({ kind: "action", id: 10, name: "run", input: { index: 10 } })
  await ninth.promise
  expect(dispatched).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10])
  channel.close()
})

test("an action naming a station on another machine than the frame's is refused and never dispatched", async () => {
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  const errorSeen = Promise.withResolvers<unknown>()
  const resultSeen = Promise.withResolvers<unknown>()
  const calls: string[] = []
  const owners = new Map([["workers", "brian@peer"], ["prs", "brian@peer"], ["tunnels", "local"]])
  const channel = openIsolatedViewChannel(frame, "workers", async (station) => { calls.push(station); return {} },
    (left, right) => owners.get(left) !== undefined && owners.get(left) === owners.get(right),
    (_frame, port) => {
      visitor = port
      port.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data
        if (typeof data !== "object" || data === null || !("kind" in data)) return
        if (data.kind === "action-error") errorSeen.resolve(data)
        if (data.kind === "action-result") resultSeen.resolve(data)
      }
    }, ignoreMoves)
  visitor!.postMessage({ kind: "action", id: 1, name: "open", stationId: "tunnels", input: {} })
  expect(await errorSeen.promise).toEqual({ kind: "action-error", id: 1, message: 'The station "tunnels" is not on this view\'s machine.' })
  visitor!.postMessage({ kind: "action", id: 2, name: "fix", stationId: "prs", input: {} })
  expect(await resultSeen.promise).toEqual({ kind: "action-result", id: 2, result: {} })
  expect(calls).toEqual(["prs"])
  channel.close()
})

test("a frame's stage move is bounded: open a key, open a session, or close", () => {
  expect(decodeStageMove({ kind: "open", key: "session:w1", how: "tab" })).toEqual({ kind: "open", key: "session:w1", how: "tab" })
  expect(decodeStageMove({ kind: "open", key: "42", how: null })).toEqual({ kind: "open", key: "42", how: null })
  expect(decodeStageMove({ kind: "open-session", sessionId: "lead", how: "beside" })).toEqual({ kind: "open-session", sessionId: "lead", how: "beside" })
  expect(decodeStageMove({ kind: "close" })).toEqual({ kind: "close" })
  expect(decodeStageMove({ kind: "open", key: "42", how: "window" })).toBeNull()
  expect(decodeStageMove({ kind: "open", key: "", how: null })).toBeNull()
  expect(decodeStageMove({ kind: "open", key: "k".repeat(1025), how: null })).toBeNull()
  expect(decodeStageMove({ kind: "open-session", sessionId: "lead", how: null })).toBeNull()
  expect(decodeStageMove({ kind: "open", key: "42", how: null, href: "https://elsewhere" })).toBeNull()
  expect(decodeStageMove({ kind: "close", key: "42" })).toBeNull()
  expect(decodeStageMove({ kind: "open", key: "session:", how: "tab" })).toBeNull()
  expect(decodeStageMove({ kind: "open-session", sessionId: "", how: "tab" })).toBeNull()
})

const framedMoves = (stage: Omit<IsolatedStage, "move">, sharesMachine: (left: string, right: string) => boolean) => {
  let visitor: MessagePort | undefined
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  const moves: StageMove[] = []
  const pressed: string[] = []
  const probes = new Map<number, () => void>()
  let probeId = 0
  const channel = openIsolatedViewChannel(frame, "workers", async (_station, action, input) => {
    if (action === "probe") probes.get((input as { probe: number }).probe)?.()
    else pressed.push(action)
    return {}
  }, sharesMachine, (_frame, port) => { visitor = port }, { ...stage, move: move => { moves.push(move) } })
  const settle = async () => {
    probeId += 1
    const reached = Promise.withResolvers<void>()
    probes.set(probeId, reached.resolve)
    visitor!.postMessage({ kind: "action", id: probeId, name: "probe", input: { probe: probeId } })
    await reached.promise
  }
  return { post: (message: unknown) => visitor!.postMessage(message), moves, pressed, settle, close: channel.close }
}

const ticking = () => {
  let at = 0
  return () => { at += STAGE_MOVE_WINDOW_MS; return at }
}

test("a frame's stage moves reach the shell and never dispatch an action", async () => {
  const framed = framedMoves({ sessionOwner: () => "workers", now: ticking() }, () => true)
  framed.post({ kind: "open", key: "session:w1", how: "tab" })
  framed.post({ kind: "open", key: "bad", how: "window" })
  framed.post({ kind: "open", key: "session:", how: "tab" })
  framed.post({ kind: "open-session", sessionId: "lead", how: "beside" })
  framed.post({ kind: "close" })
  await framed.settle()
  expect(framed.moves).toEqual([
    { kind: "open", key: "session:w1", how: "tab" },
    { kind: "open-session", sessionId: "lead", how: "beside" },
    { kind: "close" },
  ])
  expect(framed.pressed).toEqual([])
  framed.close()
})

test("a frame opens only sessions whose station shares its machine", async () => {
  const owners = new Map([["w1", "workers"], ["lead", "prs"], ["tunnel", "tunnels"]])
  const machines = new Map([["workers", "brian@peer"], ["prs", "brian@peer"], ["tunnels", "local"]])
  const framed = framedMoves(
    { sessionOwner: id => owners.get(id) ?? null, now: ticking() },
    (left, right) => machines.get(left) !== undefined && machines.get(left) === machines.get(right),
  )
  framed.post({ kind: "open", key: "session:tunnel", how: null })
  framed.post({ kind: "open-session", sessionId: "tunnel", how: "tab" })
  framed.post({ kind: "open-session", sessionId: "unknown", how: "tab" })
  framed.post({ kind: "open", key: "session:w1", how: null })
  framed.post({ kind: "open-session", sessionId: "lead", how: "beside" })
  await framed.settle()
  expect(framed.moves).toEqual([
    { kind: "open", key: "session:w1", how: null },
    { kind: "open-session", sessionId: "lead", how: "beside" },
  ])
  framed.close()
})

test("a frame's stage moves are held to a few per window on the injected clock, and the window reopens", async () => {
  let at = 0
  const framed = framedMoves({ sessionOwner: () => "workers", now: () => at }, () => true)
  for (let index = 0; index < MAX_STAGE_MOVES_PER_WINDOW + 3; index += 1) framed.post({ kind: "open", key: `session:w${index}`, how: "tab" })
  framed.post({ kind: "close" })
  await framed.settle()
  expect(framed.moves).toEqual(Array.from({ length: MAX_STAGE_MOVES_PER_WINDOW }, (_, index) => ({ kind: "open", key: `session:w${index}`, how: "tab" })))
  at += STAGE_MOVE_WINDOW_MS
  framed.post({ kind: "open", key: "session:later", how: "tab" })
  await framed.settle()
  expect(framed.moves.at(-1)).toEqual({ kind: "open", key: "session:later", how: "tab" })
  expect(framed.moves).toHaveLength(MAX_STAGE_MOVES_PER_WINDOW + 1)
  framed.close()
})
