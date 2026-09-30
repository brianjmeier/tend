/** Recovery over fully settled RPCs and actual daemon process replacement.
 * Does not claim resumption of a provider call or multi-generation fencing. */
import { expect, test } from "bun:test"
import { appendFile, copyFile, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBoardStreamConsumer } from "../../../../packages/renderer/src/boards/board-stream"
import type { TendBoardSnapshot } from "../../../../packages/protocol/src/client"
import type { StateDocument } from "../state/state-document"

test("a pending request survives reload and separate daemon processes, then recovers its accepted answer", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-hr-restart-")))
  const directory = join(root, "stations", "human-requests")
  const source = join(directory, "tend.station.ts")
  const socketPath = join(root, "tend.sock")
  const store = join(root, "requests.json")
  let child: ReturnType<typeof Bun.spawn> | undefined
  let errors: Promise<string> = Promise.resolve("")
  const stop = async () => {
    if (!child) return
    const current = child
    current.kill("SIGTERM")
    const watchdog = setTimeout(() => current.kill("SIGKILL"), 5_000)
    try {
      const code = await current.exited
      child = undefined
      const stderr = await errors
      if (code !== 0) throw new Error(`Proof daemon exited ${code}: ${stderr}`)
      expect(() => process.kill(current.pid, 0)).toThrow()
    } finally { clearTimeout(watchdog) }
  }
  const start = async () => {
    if (child) throw new Error("The prior daemon must exit before replacement.")
    child = Bun.spawn([process.execPath, new URL("./human-request-daemon.ts", import.meta.url).pathname, root], {
      env: { ...process.env, TEND_HR_FIXTURE_STORE: store, TEND_TEST_NO_INSTALL: "1" },
      stdout: "pipe", stderr: "pipe",
    })
    errors = new Response(child.stderr as ReadableStream<Uint8Array>).text()
    const reader = (child.stdout as ReadableStream<Uint8Array>).getReader()
    const decoder = new TextDecoder()
    let line = ""
    const watchdog = setTimeout(() => child?.kill("SIGKILL"), 10_000)
    try {
      while (!line.includes("\n")) {
        const next = await reader.read()
        if (next.done) throw new Error(`Proof daemon never became ready: ${await errors}`)
        line += decoder.decode(next.value)
      }
      expect(JSON.parse(line.split("\n")[0]!)).toEqual({ ready: true, pid: child.pid })
    } finally { clearTimeout(watchdog); reader.releaseLock() }
  }
  const rpc = async (name: string, input: object, token?: string) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      unix: socketPath, method: "POST",
      headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(input), signal: AbortSignal.timeout(5_000),
    })
    return { status: response.status, body: await response.json() as unknown }
  }
  const snapshot = async (): Promise<TendBoardSnapshot> => {
    const response = await fetch("http://tend.local/v1/board/stream", { unix: socketPath, signal: AbortSignal.timeout(5_000) })
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let held: TendBoardSnapshot | undefined
    let failure: string | undefined
    const consumer = createBoardStreamConsumer({
      onSnapshot: (value) => { held = value },
      onProtocolFailure: (detail) => { failure = detail },
      onBuildSkew: (id) => { failure = `Build skew: ${id}` },
      onClosed: () => {},
    })
    let buffered = ""
    try {
      while (held === undefined && failure === undefined) {
        const next = await reader.read()
        if (next.done) break
        buffered += decoder.decode(next.value, { stream: true })
        let newline: number
        while ((newline = buffered.indexOf("\n")) !== -1) {
          consumer.receive(JSON.parse(buffered.slice(0, newline)))
          buffered = buffered.slice(newline + 1)
        }
      }
      if (failure !== undefined) throw new Error(failure)
      if (held === undefined) throw new Error("The proof stream ended without a snapshot.")
      return held
    } finally { await reader.cancel() }
  }

  /* The request as the station's own draw carries it: the board is where the
     person sees it. `undefined` is no answer yet, and a station that has not
     drawn never reads as either state. */
  const drawn = async (question: string) => {
    const draw = (await snapshot()).stations.find((station) => station.id === "human-requests")?.draw as
      { requests?: Array<{ question: string; response?: string }> } | undefined
    const record = draw?.requests?.find((entry) => entry.question === question)
    return { drawn: record !== undefined, response: record?.response }
  }
  const waitFor = async <T>(description: string, observe: () => Promise<T>, ready: (value: T) => boolean): Promise<T> => {
    const current = child
    if (!current) throw new Error(`Cannot wait for ${description} without a proof daemon.`)
    const stderr = errors
    const daemonExit = current.exited.then(async (code) => {
      throw new Error(`Proof daemon exited ${code} while waiting for ${description}: ${await stderr}`)
    })
    while (true) {
      let value: T
      try { value = await Promise.race([observe(), daemonExit]) }
      catch (error) {
        if (current.exitCode !== null) await daemonExit
        throw error
      }
      if (ready(value)) return value
      await Promise.race([Bun.sleep(25), daemonExit])
    }
  }
  const expectDrawn = async (question: string, response: string | undefined) => {
    const now = await waitFor(
      `request ${question} to be drawn with response ${String(response)}`,
      () => drawn(question),
      (value) => value.drawn && value.response === response,
    )
    expect(now).toEqual({ drawn: true, response })
  }
  try {
    await mkdir(directory, { recursive: true })
    await copyFile(new URL("../../../../tests/acceptance/fixtures/human-requests/tend.station.ts", import.meta.url), source)
    await start()
    const spawned = await rpc("sessions.spawn", {
      stationId: "human-requests", displayName: "Restart requester", launch: { executable: "fixture" },
    })
    expect(spawned.status).toBe(200)
    const id = (spawned.body as { id: string }).id
    const state = JSON.parse(await readFile(join(root, "state", "state-document.json"), "utf8")) as StateDocument
    const token = state.stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.token
    const request = { requestId: "restart-1", question: "Which channel survives replacement?", options: ["stable", "preview"], invocationId: "registration" }
    const pending = { requestId: request.requestId, version: 1, status: "pending" }
    const accepted = { ...pending, status: "answered", response: "preview" }
    expect(await rpc("actions.human-requests.request-choice", request, token)).toEqual({ status: 200, body: pending })
    await expectDrawn(request.question, undefined)

    await appendFile(source, "\n// Reload the isolated proof's authored source.\n")
    const fingerprint = await waitFor(
      "the pending version fingerprint after the authored source changes",
      async () => (await snapshot()).stations.find((station) => station.id === "human-requests")?.pendingVersion?.fingerprint,
      (value) => value !== undefined,
    )
    expect(fingerprint).toBeDefined()
    expect((await rpc("host.reload", { stationId: "human-requests", expectedFingerprint: fingerprint })).status).toBe(200)
    await expectDrawn(request.question, undefined)
    expect(await rpc("actions.human-requests.result", { requestId: request.requestId }, token)).toEqual({ status: 200, body: pending })
    await stop()
    await start()
    await expectDrawn(request.question, undefined)
    expect(await rpc("actions.human-requests.result", { requestId: request.requestId }, token)).toEqual({ status: 200, body: pending })
    // Opt-in wall-clock run proves an unanswered record beyond Pi/CLI's 60s
    // patience; no transport or provider invocation is held during the wait.
    if (process.env.TEND_HR_LONG_WAIT === "1") await Bun.sleep(61_000)
    expect(await rpc("actions.human-requests.reply", { requestId: request.requestId, version: 1, response: "preview", invocationId: "reply" })).toEqual({ status: 200, body: accepted })
    await stop()
    await start()
    await expectDrawn(request.question, "preview")
    expect(await rpc("actions.human-requests.result", { requestId: request.requestId, invocationId: "recover" }, token)).toEqual({ status: 200, body: accepted })
    expect(await rpc("actions.human-requests.reply", { requestId: request.requestId, version: 1, response: "preview", invocationId: "retry-reply" })).toEqual({ status: 200, body: accepted })
    expect((await rpc("actions.human-requests.reply", { requestId: request.requestId, version: 1, response: "stable" })).status).toBe(400)
    expect(await rpc("actions.human-requests.request-choice", request, token)).toEqual({ status: 200, body: pending })
    expect(JSON.parse(await readFile(store, "utf8"))).toEqual([expect.objectContaining({ id: request.requestId, requesterId: id, response: "preview" })])
  } finally {
    try { await stop() }
    finally { await rm(root, { recursive: true, force: true }) }
  }
}, process.env.TEND_HR_LONG_WAIT === "1" ? 90_000 : 60_000)
