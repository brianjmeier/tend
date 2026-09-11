/**
 * The visual harness is only useful while every state it advertises is a
 * state it can actually put on screen, and while those states speak the wire
 * the app decodes. This holds both lines.
 */

import { describe, expect, test } from "bun:test"

import { FRAME_KINDS } from "../../../packages/protocol/src/wire-vocabulary"
import {
  getVisualClientOptions,
  getVisualState,
  visualStateNames,
} from "./visual-fixtures"

describe("the advertised states", () => {
  test("every name the harness lists answers a state", () => {
    expect(visualStateNames.length).toBeGreaterThan(0)
    for (const name of visualStateNames) {
      expect(getVisualState(name).status).toMatch(
        /^(connecting|ready|unavailable)$/,
      )
    }
  })

  test("a name nobody serves says which name it was", () => {
    expect(() => getVisualState("nonesuch")).toThrow(
      'There is no visual state named "nonesuch".',
    )
  })

  test("every dark twin is the same world in the other appearance", () => {
    const twins = visualStateNames.filter((name) => name.endsWith("-dark"))
    expect(twins.length).toBeGreaterThan(0)
    for (const twin of twins) {
      const light = getVisualState(twin.slice(0, -"-dark".length))
      const dark = getVisualState(twin)
      expect(light.settings?.appearance).toBe("light")
      expect(dark.settings?.appearance).toBe("dark")
      expect(dark.status).toBe(light.status)
      expect(dark.snapshot?.contexts ?? []).toEqual(
        light.snapshot?.contexts ?? [],
      )
    }
  })
})

describe("the states themselves", () => {
  test("archived holds a restorable closed board for a live conversation", async () => {
    const state = getVisualState("archived")
    const options = getVisualClientOptions("archived")
    const owner = state.snapshot?.contexts
      .flatMap((context) => context.sessions)
      .find((session) => session.id === "sess-plan")

    expect(owner?.conversation).toBeDefined()
    expect(await options?.boardArchive?.archived("sess-plan")).toEqual([
      {
        sessionId: "sess-plan",
        boardId: "cycle-26-priorities",
        name: "Cycle 26 Priorities",
      },
    ])
    await options?.boardArchive?.restore(
      "sess-plan",
      "cycle-26-priorities",
    )
    expect(await options?.boardArchive?.archived("sess-plan")).toEqual([])
  })

  test("populated is a ready board of three contexts", () => {
    const state = getVisualState("populated")

    expect(state.status).toBe("ready")
    expect(state.snapshot?.contexts).toHaveLength(3)
    expect(state.snapshot?.contexts.map((context) => context.title)).toEqual([
      "PR Babysitters",
      "Workers",
      "Planner",
    ])
  })

  test("empty is ready with nothing on it", () => {
    const state = getVisualState("empty")

    expect(state.status).toBe("ready")
    expect(state.snapshot?.contexts).toEqual([])
  })

  test("frames puts a frame Tend can speak on every region", () => {
    const contexts = getVisualState("frames").snapshot?.contexts ?? []

    expect(contexts.length).toBeGreaterThan(0)
    for (const context of contexts) {
      expect(context.frame).not.toBeNull()
      expect(FRAME_KINDS).toContain(context.frame!.kind)
      expect(context.frame!.detail.length).toBeGreaterThan(0)
    }
  })

  test("connecting has neither settings nor a board yet", () => {
    const state = getVisualState("connecting")

    expect(state.status).toBe("connecting")
    expect(state.snapshot).toBeUndefined()
    expect(state.settings).toBeUndefined()
  })

  test("build-skew is an outage nobody should retry", () => {
    const state = getVisualState("build-skew")

    expect(state.status).toBe("unavailable")
    expect(state.status === "unavailable" && state.issue.code).toBe(
      "daemon-build-skew",
    )
  })

  test("stale keeps the last board standing behind the outage", () => {
    const state = getVisualState("stale")

    expect(state.status).toBe("unavailable")
    expect(state.snapshot?.contexts).toEqual(
      getVisualState("populated").snapshot?.contexts ?? [],
    )
  })

  test("cards exercises both slots: print, the hand, a dead card, a foreign shape", () => {
    const contexts = getVisualState("cards").snapshot?.contexts ?? []
    const sessions = contexts.flatMap((context) => context.sessions)

    const drawnContextSlots = sessions.filter(
      (session) =>
        typeof session.card.context === "object" &&
        session.card.context !== null,
    )
    const drawnAgentSlots = sessions.filter(
      (session) =>
        typeof session.card.agent === "object" && session.card.agent !== null,
    )
    expect(drawnContextSlots.length).toBeGreaterThan(0)
    expect(drawnAgentSlots.length).toBeGreaterThan(0)

    /* One slot must carry a shape the default card does not speak. */
    expect(
      sessions.some((session) => {
        const slot = session.card.context as Record<string, unknown> | null
        return slot !== null && typeof slot === "object" && "headline" in slot
      }),
    ).toBe(true)

    /* And one card must be dead, so the revive affordance shows. */
    expect(sessions.some((session) => !session.alive)).toBe(true)
  })

  test("machines stages every reach: held, adrift, out of reach, and a stub", () => {
    const contexts = getVisualState("machines").snapshot?.contexts ?? []
    const pins = getVisualState("machines").snapshot?.machinePins ?? []
    const byId = new Map(contexts.map((entry) => [entry.id, entry]))

    /* Every context on the board wears a pin, so no state is unlabelled. */
    expect(new Set(pins.map((pin) => pin.contextId))).toEqual(
      new Set(contexts.map((entry) => entry.id)),
    )
    expect(pins.some((pin) => pin.declared !== pin.pinned)).toBe(true)

    /* Out of reach with work still running: keeps its column. */
    const builders = byId.get("builders")
    expect(builders?.frame?.kind).toBe("reconnecting")
    expect(builders?.sessions.some((entry) => entry.alive)).toBe(true)

    /* Out of reach with nothing running: the stubs. More than one, because
       the finding was five columns printing one sentence. */
    const stubs = contexts.filter(
      (entry) =>
        entry.frame?.kind === "reconnecting" &&
        !entry.sessions.some((session) => session.alive),
    )
    expect(stubs.map((entry) => entry.id)).toEqual([
      "toolwrights",
      "pr-medics",
      "reviewers",
    ])
  })

  test("dense stands wide columns beside resting ones", () => {
    const contexts = getVisualState("dense").snapshot?.contexts ?? []
    const alive = (entry: (typeof contexts)[number]) =>
      entry.sessions.some((session) => session.alive)

    expect(contexts.some(alive)).toBe(true)
    /* And every context still holds cards — the difference is liveness,
       not emptiness, which is the whole point of the comparison. */
    expect(contexts.filter((entry) => !alive(entry)).length).toBeGreaterThan(0)
    expect(contexts.every((entry) => entry.sessions.length > 0)).toBe(true)
  })

  test("mail stages an unread card, a quiet one, and a mailbox never spoken to", () => {
    const sessions = (getVisualState("mail").snapshot?.contexts ?? []).flatMap(
      (context) => context.sessions,
    )

    expect(sessions.map((session) => session.mail)).toEqual([
      { revision: 4, count: 4 },
      { revision: 1, count: 1 },
      { revision: 0, count: 0 },
    ])
  })

  test("desk-workers stages Brian's Workers view over the roster draw with the Extract Worker's files entry and cue, its sessions on the pinned devbox", () => {
    const state = getVisualState("desk-workers")
    const contexts = state.snapshot?.contexts ?? []
    const workers = contexts.find((entry) => entry.id === "workers")

    /* The Stage 2 world, the Workers context wearing Brian's own view and
       pinned to the devbox. The view scopes by the example's profile
       selection — Work since the live sync — which hides every `local`
       session; the desk only stands while no session is on `local`. */
    expect(contexts.map((entry) => entry.id)).toEqual(["workers", "prs", "planner", "shells", "toolwrights"])
    expect(state.snapshot?.machinePins?.find((pin) => pin.contextId === "workers")).toEqual({ contextId: "workers", pinned: "dev-brian", declared: "dev-brian" })
    expect(workers?.view?.href).toBe("/fixture-views/brian-workers.js")
    for (const name of ["desk-workers", "desk-workers-remembered", "desk-workers-dropped", "workers-mixed"]) {
      const sessions = getVisualState(name).snapshot?.contexts.find((entry) => entry.id === "workers")?.sessions ?? []
      expect(sessions.length).toBeGreaterThan(0)
      expect(new Set(sessions.map((session) => session.machine))).toEqual(new Set(["dev-brian"]))
    }
    expect(workers?.sessions.find((session) => session.id === "w-extract")?.displayName).toBe("Extract Sprint Grooming Action Items")

    const draw = workers?.draw as {
      workers: { slot: string; sessionId: string | null; workspace?: { mode: string; cwd?: string } }[]
      files: Record<string, { root: string; label: string; lsp: { kind: string } }>
      reveal: Record<string, { root: string; path: string; note?: string; by: string }>
    }
    /* The roster's projection stands under the pairing facts. */
    expect(draw.workers.find((worker) => worker.sessionId === "w-extract")?.workspace).toMatchObject({ mode: "isolated", cwd: "/home/brian/tend/s-extract" })
    expect(draw.files).toEqual({ "w-extract": { root: "worker:s-extract", label: "monorepo · main", lsp: { kind: "on" } } })
    expect(draw.reveal["w-extract"]).toMatchObject({ root: "worker:s-extract", path: "apps/dashboard/lib/notification-center/focus.ts", note: "this is the race", by: "agent" })
  })

  test("prs-desk lays the desk's facts over Brian's #3075 — the Next line, a tone on every hollow mark, auto merge armed and the kept report — and leaves the other rows as the draw published them", () => {
    const state = getVisualState("prs-desk")
    const board = state.snapshot?.contexts.find((entry) => entry.id === "prs")?.draw as {
      yours: { pr: number; next?: string; landing: { kind: string }; steps: { id: string; state: string; tone?: string; facts: { text: string; tone?: string }[] }[]; fixReport?: { verdict: string; fold: string; questions: string[]; verified: boolean; sha: string } | null }[]
    }
    const desk = board.yours.find((row) => row.pr === 3075)!
    /* PR-05: the first failing predicate, the conflict before CI; each step's mark wears its gate's tone. */
    expect(desk.next).toBe("rebase onto main — conflict")
    expect(desk.steps.map((step) => [step.id, step.state, step.tone])).toEqual([
      ["ci", "hollow", "bad"],
      ["review", "hollow", "ok"],
      ["rebase", "hollow", "bad"],
      ["land", "hollow", "ok"],
    ])
    expect(desk.steps.find((step) => step.id === "ci")?.facts[0]).toEqual({ text: "✕ ADR Approval Gate", tone: "error" })
    expect(desk.steps.find((step) => step.id === "review")?.facts).toEqual([{ text: "approved ×3", tone: "positive" }])
    expect(desk.landing).toEqual({ kind: "armed" })
    /* PR-06: the kept report, verified at its head, with the worker's questions. */
    expect(desk.fixReport).toMatchObject({ verdict: "needs-brian", fold: "Rebase · conflict", verified: true })
    expect(desk.fixReport?.questions).toHaveLength(2)
    expect(desk.fixReport?.sha).toHaveLength(40)
    /* The stack sibling keeps the generated draw's shape: no overlay leaks onto it. */
    const sibling = board.yours.find((row) => row.pr === 3131)!
    expect(sibling.next).toBeUndefined()
    expect(sibling.fixReport).toBeUndefined()
    /* The world around the desk is the Stage 2 shell's, its Workers on their devbox. */
    expect(state.snapshot?.contexts.map((entry) => entry.id)).toEqual(["workers", "prs", "planner", "shells", "toolwrights"])
    expect(getVisualClientOptions("prs-desk")?.fetchViewBundle).toBeDefined()
  })
})

describe("the client options", () => {
  test("the desk-workers states answer the Workers context's file actions from the drawn tree under the Extract Worker's own root, and nothing else", async () => {
    for (const name of ["desk-workers", "desk-workers-dark"]) {
      const options = getVisualClientOptions(name)
      expect(options?.chat).toBeDefined()
      expect(options?.fetchViewBundle).toBeDefined()
      const dispatch = options!.dispatchAction!
      const root = (await dispatch("workers", "filesList", { sessionId: "w-extract", root: "worker:s-extract", path: "" })) as { root: string; entries: { name: string }[] }
      expect(root.root).toBe("worker:s-extract")
      expect(root.entries.map((entry) => entry.name)).toEqual(["apps", "test", "pred-eng", "src"])
      const read = (await dispatch("workers", "filesRead", { sessionId: "w-extract", machine: "local", root: "worker:s-extract", path: "apps/dashboard/lib/notification-center/focus.ts" })) as { text: string }
      expect(read.text.split("\n")[129]).toBe("  if (surface.isFetching(scope)) return false")
      /* A root that is not this Worker's, and another context, are both refused. */
      await expect(dispatch("workers", "filesList", { sessionId: "w-extract", root: "project", path: "" })).rejects.toThrow('The file root "project" is not configured.')
      await expect(dispatch("files", "filesList", { sessionId: "w-extract", root: "worker:s-extract", path: "" })).rejects.toThrow("workers context's actions only")
    }
  })

  /* The save, the conflict, the completion shape and the refused verb: the
     desk-pairing states used to be where these were exercised, and DK-07
     deleted them. The harness's one dispatcher answers for the Worker now,
     so the coverage moves here rather than leaving with the states. */
  test("the Worker desk's dispatcher saves at the expected revision, reports a conflict without overwriting, answers completion and refuses a verb it does not serve", async () => {
    const dispatch = getVisualClientOptions("desk-workers")!.dispatchAction!
    const file = { sessionId: "w-extract", machine: "local", root: "worker:s-extract", path: "test/focus.test.ts" }
    const before = (await dispatch("workers", "filesRead", file)) as { revision: string; text: string }

    /* A save at a revision the file no longer stands at is a conflict that
       hands back the saved copy and writes nothing. */
    const conflict = (await dispatch("workers", "filesSave", { ...file, expectedRevision: "not-the-revision", text: "clobbered\n" })) as {
      kind: string
      saved: { text: string }
    }
    expect(conflict.kind).toBe("conflict")
    expect(conflict.saved.text).toBe(before.text)

    /* At the revision it was read at, the save lands and the revision moves. */
    const saved = (await dispatch("workers", "filesSave", { ...file, expectedRevision: before.revision, text: `${before.text}// touched\n` })) as {
      kind: string
      revision: string
    }
    expect(saved.kind).toBe("saved")
    expect(saved.revision).not.toBe(before.revision)
    expect(((await dispatch("workers", "filesRead", file)) as { text: string }).text.endsWith("// touched\n")).toBe(true)

    /* Completion answers the version it was asked at, with no items — the
       harness serves no language server. */
    expect(await dispatch("workers", "filesComplete", { ...file, version: 7, position: { line: 1, column: 0 } })).toEqual({ version: 7, items: [] })

    /* The cue is the context's own action, not the harness's. */
    await expect(dispatch("workers", "filesReveal", { sessionId: "w-extract", root: "worker:s-extract", path: "test/focus.test.ts" })).rejects.toThrow(
      'not "filesReveal"',
    )
  })

  test("the archived states answer the drawer's read with entries", async () => {
    for (const name of ["archived", "archived-dark"]) {
      const options = getVisualClientOptions(name)
      expect(options?.sessions).toBeDefined()
      const entries = await options!.sessions!.archived()
      expect(entries.length).toBeGreaterThan(0)
      for (const entry of entries) {
        expect(typeof entry.contextId).toBe("string")
        expect(typeof entry.id).toBe("string")
        expect(typeof entry.displayName).toBe("string")
      }
    }
  })

  test("the mail states answer the drawer's read, ascending and paged", async () => {
    for (const name of ["mail", "mail-dark"]) {
      const verbs = getVisualClientOptions(name)?.sessions
      expect(verbs).toBeDefined()

      const whole = await verbs!.messages("sess-w1", 0)
      expect(whole.messages.map((message) => message.revision)).toEqual([
        1, 2, 3, 4,
      ])
      /* All three author kinds, so both themes can be eyeballed at once. */
      expect(
        new Set(whole.messages.map((message) => message.from.kind)),
      ).toEqual(new Set(["user", "agent", "context"]))
      expect(whole.nextRevision).toBe(4)

      const rest = await verbs!.messages("sess-w1", whole.nextRevision)
      expect(rest.messages).toEqual([])
      expect((await verbs!.messages("sess-w3", 0)).messages).toEqual([])
    }
  })

  test("a state with no staged verbs has no options", () => {
    expect(getVisualClientOptions("populated")).toBeUndefined()
  })

  /* UX-09: each failed-view state carries a Workers view the fake daemon
     answers with exactly that failure, and serves every other page's
     built bundle the usual way. */
  test("the failed-view states answer the Workers bundle with the failure they name", async () => {
    const workersView = (name: string) =>
      getVisualState(name).snapshot?.contexts.find((context) => context.id === "workers")?.view
    const bundle = (name: string) => getVisualClientOptions(name)!.fetchViewBundle!

    for (const name of ["view-fetch-failed", "view-fetch-failed-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).rejects.toThrow(
        "The Tend daemon no longer serves this view bundle.",
      )
    }
    for (const name of ["view-invalid", "view-invalid-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).resolves.toBe("export default 42")
      /* A reload the person can watch: held, never answered. */
      expect(getVisualClientOptions(name)?.reloadContext).toBeDefined()
    }
    for (const name of ["view-crashed", "view-crashed-dark"]) {
      await expect(bundle(name)(workersView(name)!.href)).resolves.toContain("props.draw.stacks.length")
    }
    /* Three different hrefs: the loader caches one import per href for the
       app's lifetime, so one href must never mean two failures. */
    expect(new Set(["view-fetch-failed", "view-invalid", "view-crashed"].map((name) => workersView(name)!.href)).size).toBe(3)
  })

  /* UX-09-4: the recovery states stage the five cases the header slot
     promises, each pressed through by the harness (`ui=press:<verb>`). */
  test("the recovery states stage a failure the person's verb really recovers from", async () => {
    const workersOf = (name: string) => getVisualState(name).snapshot?.contexts.find((context) => context.id === "workers")
    const bundle = (name: string) => getVisualClientOptions(name)!.fetchViewBundle!

    /* (1) The fetch refuses once; the Retry's fetch is answered another way. */
    for (const name of ["view-fetch-retried", "view-fetch-retried-dark"]) {
      const href = workersOf(name)!.view!.href
      const first = await bundle(name)(href).then(() => null, (error: Error) => error.message)
      expect(first).toBe("The Tend daemon answered 503 for this view bundle. Retry when it is back.")
      const second = await bundle(name)(href).then(() => null, (error: Error) => error.message)
      expect(second).not.toBe(first)
    }
    /* (3) Every draw crashes, and says which draw it was. */
    for (const name of ["view-crashed-again", "view-crashed-again-dark"]) {
      const source = await bundle(name)(workersOf(name)!.view!.href)
      expect(source).toContain("props.draw.stacks.length")
      expect(source).toContain("draw ${draws.count}")
    }
    /* (4) Not a component, with the authored fix waiting as the pending
       version and a daemon whose reload lands it. */
    for (const name of ["view-reload-fixed", "view-reload-fixed-dark"]) {
      await expect(bundle(name)(workersOf(name)!.view!.href)).resolves.toBe("export default 42")
      expect(workersOf(name)!.pendingVersion).toEqual({ fingerprint: "fixture-workers" })
      expect(getVisualClientOptions(name)?.reloadContext).toBeDefined()
    }
    /* (5) The daemon went away behind the crashed view: the same board,
       the same failing bundle, the outage the shell says once. */
    for (const name of ["view-crashed-daemon-lost", "view-crashed-daemon-lost-dark"]) {
      const state = getVisualState(name)
      expect(state.status).toBe("unavailable")
      expect(workersOf(name)!.view).toEqual(workersOf(name.replace("-daemon-lost", ""))!.view)
      await expect(bundle(name)(workersOf(name)!.view!.href)).resolves.toContain("props.draw.stacks.length")
    }
    /* Each recovery is its own href: one href never means two bundles. */
    const hrefs = ["view-fetch-failed", "view-invalid", "view-crashed", "view-fetch-retried", "view-crashed-again", "view-reload-fixed"].map(
      (name) => workersOf(name)!.view!.href,
    )
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })
})
