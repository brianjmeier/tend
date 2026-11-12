import { describe, expect, test } from "bun:test"

import { wireVerbs as wireVerbsWith, type ProcedureCall } from "./shared-verbs"
import { createRideOut, SustainedAway, type RideOut } from "../../../protocol/src/ride-out"
import { TransientFailure } from "../../../protocol/src/connection-state"
import { testClock } from "../../../protocol/src/test-clock"
import type { TendStation } from "../../../protocol/src/client"
import { WORKERS_SETTINGS } from "../../../../examples/stations/brian/stations/workers/settings"

const wireVerbs = (call: ProcedureCall) =>
  wireVerbsWith(call, createRideOut({ clock: testClock({ startsAt: 0 }), mintInvocationId: () => "inv-1" }))

describe("an action a person takes carries one invocation id and rides a machine's absence out", () => {
  test("a station press refused transiently is pressed again under the same id until the machine answers", async () => {
    const clock = testClock({ startsAt: 0 })
    let minted = 0
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbsWith(async (name, body) => {
      calls.push({ name, body })
      if (calls.length < 3) throw new TransientFailure('The machine "dev-brian" is unreachable.')
      return { pressed: true }
    }, createRideOut({ clock, mintInvocationId: () => `inv-${++minted}` }))
    const pressed = ports.pressAction("prs", "refresh", {}, "PRs")
    await clock.whenPending(pending => pending.length > 0)
    await clock.next()
    await clock.whenPending(pending => pending.length > 0)
    await clock.next()
    await expect(pressed).resolves.toEqual({ pressed: true })
    expect(calls).toEqual(Array.from({ length: 3 }, () => ({ name: "stations.press", body: { stationId: "prs", action: "refresh", input: {}, page: "PRs", invocationId: "inv-1" } })))
  })

  const memoisingDaemon = () => {
    const applied: string[] = []
    const answered = new Map<string, unknown>()
    let isAnswerLost = true
    const call: ProcedureCall = async (name, body) => {
      const { invocationId, ...input } = body as { invocationId: string }
      if (!answered.has(invocationId)) {
        applied.push(JSON.stringify([name, input]))
        answered.set(invocationId, name === "stations.press" ? { pressed: true } : null)
      }
      if (isAnswerLost) throw new TransientFailure('The machine "dev-brian" is unreachable.')
      return answered.get(invocationId)
    }
    let minted = 0
    const awayAtOnce: RideOut = async (attempt) => {
      try {
        return await attempt(`inv-${++minted}`)
      } catch (error) {
        if (error instanceof TransientFailure) throw new SustainedAway(error.message, { cause: error })
        throw error
      }
    }
    return { ports: wireVerbsWith(call, awayAtOnce), applied, answerArrives: () => { isAnswerLost = false } }
  }

  test("a press pressed again hours after its answers were lost while the machine stayed away is a new press, and applies again", async () => {
    const daemon = memoisingDaemon()
    await expect(daemon.ports.pressAction("prs", "refresh", { pr: 7 }, "PRs")).rejects.toThrow("unreachable")
    daemon.answerArrives()
    await expect(daemon.ports.pressAction("prs", "refresh", { pr: 7 }, "PRs")).resolves.toEqual({ pressed: true })
    const refresh = JSON.stringify(["stations.press", { stationId: "prs", action: "refresh", input: { pr: 7 }, page: "PRs" }])
    expect(daemon.applied).toEqual([refresh, refresh])
  })

  test("moves pressed quickly to planner, workers and planner again each apply, in order, so the session ends on planner", async () => {
    const applied: string[] = []
    const running = new Map<string, Promise<unknown>>()
    const gates: Array<() => void> = []
    const call: ProcedureCall = (_name, body) => {
      const { invocationId, ...input } = body as { invocationId: string; stationId: string }
      const joined = running.get(invocationId)
      if (joined !== undefined) return joined
      const applying = new Promise<void>((open) => { gates.push(open) }).then(() => { applied.push(input.stationId); return null })
      running.set(invocationId, applying)
      return applying
    }
    let minted = 0
    const ports = wireVerbsWith(call, createRideOut({ clock: testClock({ startsAt: 0 }), mintInvocationId: () => `inv-${++minted}` }))
    const moves = ["planner", "workers", "planner"].map((station) => ports.sessions.move("sess-1", station))
    for (const open of gates) open()
    await Promise.all(moves)
    expect(applied).toEqual(["planner", "workers", "planner"])
  })

  test("a retry names the invocation id of the attempt it retries, so a timed-out reply that applied is not applied twice", async () => {
    const daemon = memoisingDaemon()
    const reply = { session: "sess-plan", board: "review", comment: "bc-1", body: "Thanks" }
    await expect(daemon.ports.boardComments.reply(reply, "inv-reply")).rejects.toThrow("unreachable")
    daemon.answerArrives()
    await daemon.ports.boardComments.reply(reply, "inv-reply")
    expect(daemon.applied).toEqual([JSON.stringify(["board.comments.reply", reply])])
  })

  test("reads stay plain calls without an invocation id", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return { sessions: [] }
    })
    await ports.sessions.archived().catch(() => undefined)
    expect(calls).toEqual([{ name: "sessions.archived", body: {} }])
  })
})

describe("the closed-board archive port", () => {
  test("reads summaries and restores through the ordinary board patch", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return name === "boards.archived"
        ? {
            boards: [
              {
                sessionId: "sess-plan",
                boardId: "cycle-26-priorities",
                name: "Cycle 26 Priorities",
              },
            ],
          }
        : {}
    })

    expect(await ports.boardArchive.archived("sess-plan")).toEqual([
      {
        sessionId: "sess-plan",
        boardId: "cycle-26-priorities",
        name: "Cycle 26 Priorities",
      },
    ])
    await ports.boardArchive.restore("sess-plan", "cycle-26-priorities")
    await ports.boardArchive.delete("sess-plan", "cycle-25-priorities")

    expect(calls).toEqual([
      { name: "boards.archived", body: { session: "sess-plan" } },
      {
        name: "board.patch",
        body: {
          session: "sess-plan",
          board: "cycle-26-priorities",
          ops: [{ op: "restore" }],
        },
      },
      { name: "boards.delete", body: { session: "sess-plan", board: "cycle-25-priorities" } },
    ])
  })

  test("refuses a malformed archive answer before the drawer sees it", async () => {
    const ports = wireVerbs(async () => ({
      boards: [{ sessionId: "sess-plan", boardId: 26 }],
    }))

    await expect(ports.boardArchive.archived("sess-plan")).rejects.toThrow(
      /malformed archived-boards list/,
    )
  })
})

describe("the person's board comments port", () => {
  test("each hand rides its own board.comments procedure whole; a draft answers its id, a send the ids it marked sent", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      if (name === "board.comments.draft") return { comment: "bc-1" }
      if (name === "board.comments.send") return { sent: ["bc-1"] }
      return null
    })
    const at = { session: "sess-plan", board: "review" }
    const target = { shape: "page", element: { selector: "#title", text: "Hi" }, at: { x: 12, y: 30 } }
    expect(await ports.boardComments.draft({ ...at, id: "bc-1", target, body: "Bigger" }, "inv-1")).toEqual({ comment: "bc-1" })
    expect(await ports.boardComments.send({ ...at, to: "sess-plan" }, "inv-1")).toEqual({ sent: ["bc-1"], kept: [] })
    await ports.boardComments.reply({ ...at, comment: "bc-1", body: "Thanks" }, "inv-1")
    await ports.boardComments.resolve({ ...at, comment: "bc-1", resolved: false }, "inv-1")
    await ports.boardComments.delete({ ...at, comment: "bc-1" }, "inv-1")
    expect(calls).toEqual([
      { name: "board.comments.draft", body: { ...at, id: "bc-1", target, body: "Bigger", invocationId: "inv-1" } },
      { name: "board.comments.send", body: { ...at, to: "sess-plan", invocationId: "inv-1" } },
      { name: "board.comments.reply", body: { ...at, comment: "bc-1", body: "Thanks", invocationId: "inv-1" } },
      { name: "board.comments.resolve", body: { ...at, comment: "bc-1", resolved: false, invocationId: "inv-1" } },
      { name: "board.comments.delete", body: { ...at, comment: "bc-1", invocationId: "inv-1" } },
    ])
  })

  test("a comment rides the invocation id its owner names through every automatic retry, and the owner's retry names it again", async () => {
    const clock = testClock({ startsAt: 0 })
    let isAway = true
    const calls: Array<{ name: string; body: Record<string, unknown> }> = []
    const ports = wireVerbsWith(async (name, body) => {
      calls.push({ name, body: body as Record<string, unknown> })
      if (isAway) throw new TransientFailure('The machine "brian_theoai_ai@dev-brian" is unreachable.')
      return { comment: "bc-1" }
    }, createRideOut({ clock, mintInvocationId: () => "inv-ride" }))
    const comment = { session: "sess-plan", board: "review", id: "bc-1", target: { shape: "page", at: { x: 12, y: 30 } }, body: "Bigger" }
    let isSettled = false
    const first = ports.boardComments.draft(comment, "inv-own").finally(() => { isSettled = true })
    first.catch(() => undefined)
    for (let rung = 0; rung < 40 && !isSettled; rung += 1) {
      await clock.next()
      await new Promise(resolve => setImmediate(resolve))
    }
    await expect(first).rejects.toThrow("unreachable")
    isAway = false
    expect(await ports.boardComments.draft(comment, "inv-own")).toEqual({ comment: "bc-1" })
    expect(new Set(calls.map((call) => call.body.invocationId))).toEqual(new Set(["inv-own"]))
    expect(calls.length).toBeGreaterThan(2)
  })

  const sendInput = { session: "sess-plan", board: "review", to: "sess-plan", comments: ["bc-1"] }
  const deadline = () => new TransientFailure("brian_theoai_ai@dev-brian didn't answer board.comments.send within 5 s; it may have been done — retry with the same requestId")

  test("a send whose answer was lost to the deadline and whose retry answers 'already sent' ends as sent, under one invocation id", async () => {
    const clock = testClock({ startsAt: 0 })
    const calls: Array<Record<string, unknown>> = []
    const ports = wireVerbsWith(async (_name, body) => {
      calls.push(body as Record<string, unknown>)
      if (calls.length === 1) throw deadline()
      throw new Error('The comment "bc-1" was already sent.')
    }, createRideOut({ clock, mintInvocationId: () => "inv-ride" }))
    const sending = ports.boardComments.send(sendInput, "inv-own")
    await clock.whenPending(pending => pending.length > 0)
    await clock.next()
    await expect(sending).resolves.toEqual({ sent: ["bc-1"], kept: [] })
    expect(calls.map((body) => body.invocationId)).toEqual(["inv-own", "inv-own"])
  })

  test("a send refused for a real reason ends as not sent with that reason, asked once", async () => {
    let asked = 0
    const ports = wireVerbs(async () => {
      asked += 1
      throw new Error('The session "sess-gone" does not exist here; your drafts are kept.')
    })
    await expect(ports.boardComments.send({ ...sendInput, to: "sess-gone" }, "inv-own")).rejects.toThrow('The session "sess-gone" does not exist here; your drafts are kept.')
    expect(asked).toBe(1)
  })

  test("a send keeps asking under its invocation id while the machine stays away, until the machine answers", async () => {
    const invocations: unknown[] = []
    let rides = 0
    const awayAtOnce: RideOut = async (attempt) => {
      rides += 1
      try {
        return await attempt(`inv-${rides}`)
      } catch (error) {
        if (error instanceof TransientFailure) throw new SustainedAway(error.message, { cause: error })
        throw error
      }
    }
    const ports = wireVerbsWith(async (_name, body) => {
      invocations.push((body as { invocationId: string }).invocationId)
      if (invocations.length < 3) throw deadline()
      return { sent: ["bc-1"] }
    }, awayAtOnce)
    await expect(ports.boardComments.send(sendInput, "inv-own")).resolves.toEqual({ sent: ["bc-1"], kept: [] })
    expect(invocations).toEqual(["inv-own", "inv-own", "inv-own"])
  })

  test("a rewrite of a comment already sent stays a refusal, not a send", async () => {
    const ports = wireVerbs(async () => {
      throw new Error('The comment "bc-1" was already sent; a sent comment is replied to, resolved or deleted — never rewritten.')
    })
    await expect(ports.boardComments.send(sendInput, "inv-own")).rejects.toThrow("never rewritten")
  })

  test("twenty rewrites of one draft while its autosave hangs ask the daemon twice, and the latest words land", async () => {
    const bodies: string[] = []
    const gates: Array<() => void> = []
    const ports = wireVerbs((_name, body) => {
      bodies.push((body as { body: string }).body)
      return new Promise((open) => { gates.push(() => open({ comment: "bc-1" })) })
    })
    const at = { session: "sess-plan", board: "review", comment: "bc-1" }
    const saves = Array.from({ length: 20 }, (_, index) => ports.boardComments.draft({ ...at, body: `words ${index}` }, `inv-${index}`))
    await new Promise(resolve => setImmediate(resolve))
    gates.shift()!()
    await new Promise(resolve => setImmediate(resolve))
    gates.shift()!()
    await expect(Promise.all(saves)).resolves.toEqual(Array.from({ length: 20 }, () => ({ comment: "bc-1" })))
    expect(bodies).toEqual(["words 0", "words 19"])
  })

  test("an autosave lost to the deadline is asked again with the latest words, and nobody hears the lost one fail", async () => {
    const clock = testClock({ startsAt: 0 })
    const bodies: string[] = []
    const ports = wireVerbsWith(async (_name, body) => {
      bodies.push((body as { body: string }).body)
      if (bodies.length === 1) throw deadline()
      return { comment: "bc-1" }
    }, createRideOut({ clock, mintInvocationId: () => "inv-ride" }))
    const at = { session: "sess-plan", board: "review", comment: "bc-1" }
    const first = ports.boardComments.draft({ ...at, body: "Big" }, "inv-a")
    const latest = ports.boardComments.draft({ ...at, body: "Bigger" }, "inv-b")
    await clock.whenPending(pending => pending.length > 0)
    await clock.next()
    await expect(first).resolves.toEqual({ comment: "bc-1" })
    await expect(latest).resolves.toEqual({ comment: "bc-1" })
    expect(bodies).toEqual(["Big", "Bigger"])
  })

  test("drafts of different comments never wait on each other", async () => {
    const bodies: string[] = []
    const ports = wireVerbs((_name, body) => {
      bodies.push((body as { body: string }).body)
      return new Promise(() => undefined)
    })
    const at = { session: "sess-plan", board: "review" }
    void ports.boardComments.draft({ ...at, comment: "bc-1", body: "one" }, "inv-1")
    void ports.boardComments.draft({ ...at, comment: "bc-2", body: "two" }, "inv-2")
    await new Promise(resolve => setImmediate(resolve))
    expect(bodies).toEqual(["one", "two"])
  })

  test("refuses an answer it cannot read rather than guessing an id", async () => {
    const ports = wireVerbs(async () => ({ comment: 7, sent: "bc-1" }))
    const at = { session: "sess-plan", board: "review" }
    await expect(ports.boardComments.draft({ ...at, id: "bc-1", target: { shape: "a", at: { x: 0, y: 0 } }, body: "x" }, "inv-1")).rejects.toThrow(/board\.comments\.draft/)
    await expect(ports.boardComments.send({ ...at, to: "sess-plan" }, "inv-1")).rejects.toThrow(/board\.comments\.send/)
  })
})

describe("a session's composer draft", () => {
  test("twenty edits while one save hangs ask the daemon twice, and the latest words land", async () => {
    const drafts: string[] = []
    const gates: Array<() => void> = []
    const ports = wireVerbs((name, body) => {
      if (name === "sessions.draft") drafts.push((body as { draft: string }).draft)
      return new Promise((open) => { gates.push(() => open({})) })
    })
    const saves = Array.from({ length: 20 }, (_, index) => ports.chatVerbs.draft("sess-a1", `words ${index}`))
    await new Promise(resolve => setImmediate(resolve))
    gates.shift()!()
    await new Promise(resolve => setImmediate(resolve))
    gates.shift()!()
    await Promise.all(saves)
    expect(drafts).toEqual(["words 0", "words 19"])
  })

  test("a save lost to the deadline is saved again with the latest words, and the lost one does not fail", async () => {
    const clock = testClock({ startsAt: 0 })
    const drafts: string[] = []
    const ports = wireVerbsWith(async (_name, body) => {
      drafts.push((body as { draft: string }).draft)
      if (drafts.length === 1) throw new TransientFailure("dev-brian didn't answer sessions.draft within 5 s; it may have been done — retry with the same requestId")
      return {}
    }, createRideOut({ clock, mintInvocationId: () => "inv-ride" }))
    const first = ports.chatVerbs.draft("sess-a1", "Hel")
    const latest = ports.chatVerbs.draft("sess-a1", "Hello")
    await clock.whenPending(pending => pending.length > 0)
    await clock.next()
    await expect(first).resolves.toBeUndefined()
    await expect(latest).resolves.toBeUndefined()
    expect(drafts).toEqual(["Hel", "Hello"])
  })
})

describe("the desk a session was left on", () => {
  test("goes to the daemon exactly as the desk wrote it, and null forgets it", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {}
    })
    const bytes = 'not json { "opened": \u27e8desk\u27e9'
    await ports.sessions.desk("sess-a1", bytes)
    await ports.sessions.desk("sess-a1", null)
    expect(calls).toEqual([
      { name: "sessions.desk", body: { id: "sess-a1", desk: bytes } },
      { name: "sessions.desk", body: { id: "sess-a1", desk: null } },
    ])
  })
})

describe("the machine file upload", () => {
  const hostedNotes = {
    type: "file" as const,
    machine: "dev@host",
    id: "hosted-notes.txt",
    name: "notes.txt",
    mimeType: "text/plain",
    sizeBytes: 5,
  }
  const answerUpload = (name: string): unknown =>
    name === "machines.upload.begin" ? { upload: "u-1" } : name === "machines.upload.complete" ? hostedNotes : null

  test("an upload the machine refuses transiently starts over until the machine answers", async () => {
    const clock = testClock({ startsAt: 0 })
    const names: string[] = []
    let refusals = 1
    const ports = wireVerbsWith(async (name) => {
      names.push(name)
      if (name === "machines.upload.append" && refusals > 0) {
        refusals -= 1
        throw new TransientFailure('The machine "dev@host" is unreachable.')
      }
      return answerUpload(name)
    }, createRideOut({ clock, mintInvocationId: () => "inv-1" }))
    const uploading = ports.machineFiles.upload("dev@host", { name: "notes.txt", mimeType: "text/plain", content: new Blob(["notes"]), note: null })
    await clock.whenPending(pending => pending.length > 0)
    await clock.next()
    await expect(uploading).resolves.toEqual(hostedNotes)
    expect(names).toEqual(["machines.upload.begin", "machines.upload.append", "machines.upload.begin", "machines.upload.append", "machines.upload.complete"])
  })

  test("uploads bytes to the named machine and decodes its opaque handle", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return answerUpload(name)
    })

    await expect(
      ports.machineFiles.upload("dev@host", {
        name: "notes.txt",
        mimeType: "text/plain",
        content: new Blob(["notes"]),
        note: "Read it first.",
      }),
    ).resolves.toEqual(hostedNotes)
    expect(calls).toEqual([
      {
        name: "machines.upload.begin",
        body: { machine: "dev@host", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, note: "Read it first." },
      },
      { name: "machines.upload.append", body: { machine: "dev@host", upload: "u-1", offset: 0, data: "bm90ZXM=" } },
      { name: "machines.upload.complete", body: { machine: "dev@host", upload: "u-1" } },
    ])
  })

  test("a file larger than one request goes in consecutive pieces that rebuild it exactly", async () => {
    const appended: Array<{ offset: number; bytes: Buffer }> = []
    const ports = wireVerbs(async (name, body) => {
      if (name === "machines.upload.append") {
        const { offset, data } = body as { offset: number; data: string }
        appended.push({ offset, bytes: Buffer.from(data, "base64") })
      }
      return answerUpload(name)
    })
    const bytes = new Uint8Array(20 * 1024 * 1024 + 3).map((_, index) => index % 251)

    await ports.machineFiles.upload("dev@host", { name: "big.bin", mimeType: "application/octet-stream", content: new Blob([bytes]), note: null })

    expect(appended.map(({ offset }) => offset)).toEqual([0, 8 * 1024 * 1024, 16 * 1024 * 1024])
    expect(Buffer.concat(appended.map(({ bytes: piece }) => piece)).equals(Buffer.from(bytes))).toBe(true)
  })

  test("discards an uploaded handle on its owning machine", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return null
    })
    const uploaded = {
      type: "file" as const,
      machine: "dev@host",
      id: "hosted-notes.txt",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    }

    await ports.machineFiles.discard(uploaded)

    expect(calls).toEqual([{ name: "machines.discard", body: { ...uploaded, invocationId: "inv-1" } }])
  })
})

describe("the user's hand on stations.load (CB-01)", () => {
  const request = {
    requestId: "new-station-1",
    source: { machine: "local" as const, directory: "/Users/sample/src/tend/examples/stations/station-builder" },
    destinationName: "station-builder",
    operation: { kind: "create" as const },
  }

  test("rides stations.load whole and decodes the receipt", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {
        requestId: "new-station-1",
        stationId: "station-builder",
        sourceDigest: "a".repeat(64),
        destinationName: "station-builder",
        activation: { machine: "local", fingerprint: "fp-1", revision: 1 },
        viewStatus: "absent",
      }
    })

    expect(await ports.loadStation(request)).toEqual({
      requestId: "new-station-1",
      stationId: "station-builder",
      destinationName: "station-builder",
      activation: { machine: "local", fingerprint: "fp-1", revision: 1 },
      viewStatus: "absent",
    })
    expect(calls).toEqual([{ name: "stations.load", body: request }])
  })

  test("refuses a malformed receipt before the page opens anything", async () => {
    const ports = wireVerbs(async () => ({ stationId: "station-builder" }))
    await expect(ports.loadStation(request)).rejects.toThrow(/malformed station load receipt/)
  })
})

describe("the user's hand on stations", () => {
  const rows: readonly TendStation[] = [
    {
      name: "workers",
      origin: "native",
      stationId: "workers",
      title: "Workers",
    },
    { name: "pr-babysitters", origin: "native" },
  ]

  test("reads the stations the daemon lists", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return { directory: "/Users/brian/stations", stations: rows }
    })

    expect(await ports.listStations()).toEqual({ directory: "/Users/brian/stations", stations: rows })
    expect(calls).toEqual([{ name: "stations.list", body: {} }])
  })

  test("refuses a list that does not say where its stations are read from", async () => {
    const ports = wireVerbs(async () => ({ stations: rows }))

    await expect(ports.listStations()).rejects.toThrow(
      "The daemon answered stations.list with an unknown shape.",
    )
  })

  test("admits a declared settings schema and a needs-setup sentence", async () => {
    const ports = wireVerbs(async () => ({
      directory: "/stations",
      stations: [
        {
          name: "alpha",
          origin: "written",
          settings: {
            schema: {
              login: { kind: "text", title: "Login" },
              machine: { kind: "machine", title: "Where" },
            },
            values: { login: "me" },
            file: "/stations/alpha/settings.json",
          },
        },
        { name: "beta", origin: "written", needsSetup: 'The setting "login" of "beta" is not set.' },
      ],
    }))

    expect((await ports.listStations()).stations).toEqual([
      {
        name: "alpha",
        origin: "written",
        settings: {
          schema: {
            login: { kind: "text", title: "Login" },
            machine: { kind: "machine", title: "Where" },
          },
          values: { login: "me" },
          file: "/stations/alpha/settings.json",
        },
      },
      { name: "beta", origin: "written", needsSetup: 'The setting "login" of "beta" is not set.' },
    ])
  })

  test("admits a switch setting — the shipped Workers declares two, and one refused field used to fail the whole list", async () => {
    const settings = {
      schema: {
        repositories: { kind: "list" as const, title: "Repositories" },
        tunnels: { kind: "switch" as const, title: "Port forwarding", default: false },
      },
      values: { repositories: [], tunnels: false },
      file: "/stations/workers/settings.json",
    }
    const ports = wireVerbs(async () => ({
      directory: "/stations",
      stations: [{ name: "workers", origin: "native", stationId: "workers", title: "Workers", settings }],
    }))

    expect((await ports.listStations()).stations).toEqual([
      { name: "workers", origin: "native", stationId: "workers", title: "Workers", settings },
    ])
  })

  test("decodes the shipped Workers schema itself, whose two switches carry no default, and a switch that carries one (ST-27)", async () => {
    const settings = {
      schema: { ...WORKERS_SETTINGS, telemetry: { kind: "switch" as const, title: "Telemetry", default: true } },
      values: { machine: "local", repositories: [] },
      file: "/stations/workers/settings.json",
    }
    expect(settings.schema.gcloudAuth).toEqual({ kind: "switch", title: "Google Cloud sign-in for workers" })
    expect("default" in settings.schema.tunnels).toBe(false)
    const ports = wireVerbs(async () => ({
      directory: "/stations",
      stations: [{ name: "workers", origin: "native", stationId: "workers", title: "Workers", settings }],
    }))

    expect((await ports.listStations()).stations).toEqual([
      { name: "workers", origin: "native", stationId: "workers", title: "Workers", settings },
    ])
  })

  test("refuses a station whose settings field has no known kind", async () => {
    const ports = wireVerbs(async () => ({
      directory: "/stations",
      stations: [
        {
          name: "alpha",
          origin: "written",
          settings: { schema: { login: { kind: "ghost", title: "Login" } }, values: {}, file: "x" },
        },
      ],
    }))

    await expect(ports.listStations()).rejects.toThrow(
      "The daemon answered stations.list with an unknown shape.",
    )
  })

  test("admits a declared switch and refuses a secret, which no station can declare", async () => {
    const station = (kind: string) => ({
      directory: "/stations",
      stations: [{ name: "alpha", origin: "written", settings: { schema: { field: { kind, title: "Field" } }, values: {}, file: "x" } }],
    })

    expect((await wireVerbs(async () => station("switch")).listStations()).stations[0]?.settings?.schema.field).toEqual({ kind: "switch", title: "Field" })
    await expect(wireVerbs(async () => station("secret")).listStations()).rejects.toThrow(
      "The daemon answered stations.list with an unknown shape.",
    )
  })

  test("refuses a malformed declared setting before Settings renders it", async () => {
    const ports = wireVerbs(async () => ({
      directory: "/stations",
      stations: [{ name: "alpha", origin: "written", settings: {
        schema: { files: { kind: "list", title: "Files", default: 7 } }, values: {}, file: "x",
      } }],
    }))
    await expect(ports.listStations()).rejects.toThrow("The daemon answered stations.list with an unknown shape.")
  })

  test("starting a Tendy reads the id the daemon minted, and refuses an answer that names none", async () => {
    const started = (answer: unknown) => wireVerbs(async () => answer).gardens.start({ role: "workers", name: "Tidy the README", parent: "home" })

    await expect(started({ id: "sprout" })).resolves.toEqual({ id: "sprout" })
    await expect(started({})).rejects.toThrow("The daemon answered sessions.spawn with an unknown shape.")
    await expect(started({ id: 7 })).rejects.toThrow("The daemon answered sessions.spawn with an unknown shape.")
    await expect(started(null)).rejects.toThrow("The daemon answered sessions.spawn with an unknown shape.")
  })

  test("refuses an unknown station shape", async () => {
    const ports = wireVerbs(async () => ({
      directory: "/stations",
      stations: [{ name: "workers", origin: "ghost", on: true }],
    }))

    await expect(ports.listStations()).rejects.toThrow(
      "The daemon answered stations.list with an unknown shape.",
    )
  })

  test("customizes a shipped station by name", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {}
    })

    await ports.customizeStation("shells")
    expect(calls).toEqual([{ name: "stations.customize", body: { name: "shells" } }])
  })

  test("configures a station's values by name", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {}
    })

    await ports.configureStation("alpha", { login: "me" })
    expect(calls).toEqual([
      { name: "stations.configure", body: { name: "alpha", values: { login: "me" } } },
    ])
  })

  test("lists every host's credentials as names and entered, and enters a value on this host by name", async () => {
    const calls: Array<{ name: string; body: object }> = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      if (name !== "credentials.list") return {}
      return {
        hosts: [{ machine: "local", local: true, credentials: [{ name: "JEV_KEY", entered: false, value: "x", stations: [{ id: "jev", writable: false }] }] }],
        unreachable: [],
      }
    })

    expect(await ports.listCredentials()).toEqual({
      hosts: [{ machine: "local", local: true, credentials: [{ name: "JEV_KEY", entered: false, stations: [{ id: "jev", writable: false }] }] }],
      unreachable: [],
    })
    await ports.enterCredential("JEV_KEY", "jev-secret")
    expect(calls).toEqual([
      { name: "credentials.list", body: {} },
      { name: "credentials.enter", body: { name: "JEV_KEY", value: "jev-secret" } },
    ])
  })
})

test("redialing the machines re-arms the daemon's connections by hand", async () => {
  const calls: { name: string; body: unknown }[] = []
  await wireVerbs(async (name, body) => {
    calls.push({ name, body })
    return { reason: "manual" }
  }).redialMachines()
  expect(calls).toEqual([{ name: "connections.rearm", body: { reason: "manual" } }])
})

describe("stations.history from the page", () => {
  const change = {
    at: "2026-09-18T09:12:00.000Z", requestId: "replace-2", stationId: "prs", from: "a".repeat(64), to: "b".repeat(64),
    files: { added: ["lib/review-retry.ts"], changed: ["station.ts"], removed: [], omitted: 0 },
    author: { kind: "session" as const, id: "wf-review", machine: "brian@dev-brian" }, subject: "Retry a review the agent seat refused", body: "Why: the seat refused once.",
  }

  test("asks the daemon for one station and decodes the entries it answers", async () => {
    const calls: { name: string; body: unknown }[] = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return { stationId: "prs", changes: [change, { ...change, requestId: "reload-1", from: null, author: { kind: "user" }, subject: "Reloaded from disk", body: "" }] }
    })
    const history = await ports.stationHistory("prs")
    expect(history.map((entry) => entry.requestId)).toEqual(["replace-2", "reload-1"])
    expect(history[0]).toEqual(change)
    expect(history[1]?.author).toEqual({ kind: "user" })
    expect(calls).toEqual([{ name: "stations.history", body: { stationId: "prs" } }])
  })

  test("decodes the carried tree a change landed in", async () => {
    const carried = { ...change, requestId: "carry-back", carried: { slot: "setup", path: "pi/agent", from: "/Users/brian/dev/ai-sharing/brian-setup" } }
    const history = await wireVerbs(async () => ({ stationId: "prs", changes: [carried] })).stationHistory("prs")
    expect(history).toEqual([carried])
  })

  test("refuses a malformed entry rather than drawing it", async () => {
    for (const bad of [{ ...change, author: { kind: "session", id: "s" } }, { ...change, files: { added: [1], changed: [], removed: [], omitted: 0 } }, { ...change, subject: 4 }, { ...change, carried: { slot: "setup", path: "pi" } }]) {
      const ports = wireVerbs(async () => ({ stationId: "prs", changes: [bad] }))
      await expect(ports.stationHistory("prs")).rejects.toThrow(/malformed station change/)
    }
    await expect(wireVerbs(async () => ({ stationId: "prs" })).stationHistory("prs")).rejects.toThrow(/malformed station history/)
  })
})

describe("the requests read (SDK-08)", () => {
  const pending = { id: "req-1", from: { kind: "station", stationId: "backlog" }, to: "workers", kind: "delegate", input: { goal: "g" }, openedAt: "2026-09-23T10:00:00.000Z", outcome: { state: "pending" } }

  test("asks the daemon for one station's requests and carries kind, input and result verbatim", async () => {
    const calls: { name: string; body: unknown }[] = []
    const settled = { ...pending, id: "req-2", input: [1, "two"], outcome: { state: "settled", result: { anything: null }, at: "2026-09-23T10:05:00.000Z", by: { kind: "agent", sessionId: "sess-1" } } }
    const refused = { ...pending, id: "req-3", from: { kind: "user" }, outcome: { state: "refused", refusal: "No.", at: "2026-09-23T10:06:00.000Z" } }
    const progressed = { ...pending, id: "req-4", outcome: { state: "pending", progress: "waiting for disk" } }
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return { requests: [pending, settled, refused, progressed] }
    })
    expect(await ports.listRequests("workers")).toEqual([pending, settled, refused, progressed] as never)
    expect(calls).toEqual([{ name: "requests.list", body: { stationId: "workers" } }])
  })

  test("refuses a malformed row rather than drawing it", async () => {
    for (const bad of [{ ...pending, kind: 4 }, { ...pending, from: { kind: "robot" } }, { ...pending, outcome: { state: "settled", at: "x" } }, { ...pending, outcome: { state: "later" } }, { ...pending, outcome: { state: "pending", progress: "two\nlines" } }, { ...pending, outcome: { state: "pending", progress: 4 } }, { ...pending, outcome: { state: "refused", refusal: "No.", at: "x", by: { kind: "robot" } } }]) {
      await expect(wireVerbs(async () => ({ requests: [bad] })).listRequests("workers")).rejects.toThrow("The daemon answered a malformed request list.")
    }
    const { input: _input, ...noInput } = pending
    await expect(wireVerbs(async () => ({ requests: [noInput] })).listRequests("workers")).rejects.toThrow(/malformed request list/)
    await expect(wireVerbs(async () => ({})).listRequests("workers")).rejects.toThrow(/malformed request list/)
  })

  test("Refuse by hand rides requests.settle with the person's one-line reason and the station it was read among, and nothing else", async () => {
    const calls: { name: string; body: unknown }[] = []
    const ports = wireVerbs(async (name, body) => {
      calls.push({ name, body })
      return {}
    })
    await ports.refuseRequest("workers", "req-1", "No machine is free this week.")
    expect(calls).toEqual([{ name: "requests.settle", body: { id: "req-1", stationId: "workers", refusal: "No machine is free this week.", invocationId: "inv-1" } }])
    await expect(wireVerbs(async () => { throw new Error('Request "req-1" is already refused; a request is answered once.') }).refuseRequest("workers", "req-1", "Later."))
      .rejects.toThrow('Request "req-1" is already refused; a request is answered once.')
  })
})
