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

  test("desk-pairing stages the pairing example's view, three sessions and the agent's cue", () => {
    const state = getVisualState("desk-pairing")
    const contexts = state.snapshot?.contexts ?? []
    const pairing = contexts.find((entry) => entry.id === "pairing")

    /* The Stage 2 world stands beside it, and it is pinned like the rest. */
    expect(contexts.map((entry) => entry.id)).toEqual(["workers", "prs", "planner", "shells", "toolwrights", "pairing"])
    expect(state.snapshot?.machinePins?.find((pin) => pin.contextId === "pairing")).toEqual({ contextId: "pairing", pinned: "local", declared: "local" })
    expect(pairing?.title).toBe("Pairing")
    expect(pairing?.view?.href).toBe("/fixture-views/pairing.js")
    expect(pairing?.sessions.map((session) => [session.id, session.alive, session.machine])).toEqual([
      ["p-focus", true, "local"],
      ["p-prefetch", false, "local"],
      ["p-idle", true, "local"],
    ])

    const draw = pairing?.draw as {
      roots: unknown
      lsp: unknown
      reveal: Record<string, { path: string; note?: string; by: string; revision?: string; range?: { start: { line: number }; end: { line: number } } }>
    }
    expect(draw.roots).toEqual([{ name: "project", label: "monorepo" }])
    expect(draw.lsp).toEqual({ kind: "on" })
    const cue = draw.reveal["p-focus"]
    expect(cue?.path).toBe("apps/dashboard/lib/notification-center/focus.ts")
    expect([cue?.range?.start.line, cue?.range?.end.line]).toEqual([127, 130])
    expect(cue?.note).toBe("this is the race")
    expect(cue?.by).toBe("agent")
    expect(cue?.revision).toMatch(/^[a-f0-9]{64}$/)
  })

  test("desk-workers stages Brian's Workers view over the roster draw with the Extract Worker's files entry and cue, its sessions on this machine", () => {
    const state = getVisualState("desk-workers")
    const contexts = state.snapshot?.contexts ?? []
    const workers = contexts.find((entry) => entry.id === "workers")

    /* The Stage 2 world, the Workers context wearing Brian's own view and pinned local. */
    expect(contexts.map((entry) => entry.id)).toEqual(["workers", "prs", "planner", "shells", "toolwrights"])
    expect(state.snapshot?.machinePins?.find((pin) => pin.contextId === "workers")).toEqual({ contextId: "workers", pinned: "local", declared: "local" })
    expect(workers?.view?.href).toBe("/fixture-views/brian-workers.js")
    expect(new Set(workers?.sessions.map((session) => session.machine))).toEqual(new Set(["local"]))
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
      /* The pairing example's root is not a Worker's, and another context is not this harness's. */
      await expect(dispatch("workers", "filesList", { sessionId: "w-extract", root: "project", path: "" })).rejects.toThrow('The file root "project" is not configured.')
      await expect(dispatch("pairing", "filesList", { sessionId: "p-focus", root: "project", path: "" })).rejects.toThrow("workers context's actions only")
    }
  })

  test("the desk-pairing states answer the pairing actions from the drawn tree", async () => {
    const focus = { sessionId: "p-focus", machine: "local", root: "project", path: "apps/dashboard/lib/notification-center/focus.ts" }
    for (const name of ["desk-pairing", "desk-pairing-dark"]) {
      const options = getVisualClientOptions(name)
      expect(options?.chat).toBeDefined()
      expect(options?.fetchViewBundle).toBeDefined()
      const dispatch = options!.dispatchAction!

      /* The root as the X1 Files drawing lists it, then the folder of the race. */
      const root = (await dispatch("pairing", "filesList", { sessionId: "p-focus", root: "project", path: "" })) as {
        root: string; path: string; entries: { name: string; kind: string }[]; truncated: boolean; limit: number
      }
      expect(root.entries.map((entry) => [entry.name, entry.kind])).toEqual([
        ["apps", "directory"],
        ["test", "directory"],
        ["pred-eng", "directory"],
        ["src", "directory"],
      ])
      expect([root.root, root.path, root.truncated, root.limit]).toEqual(["project", "", false, 200])
      const center = (await dispatch("pairing", "filesList", { sessionId: "p-focus", root: "project", path: "apps/dashboard/lib/notification-center" })) as { entries: { name: string }[] }
      expect(center.entries.map((entry) => entry.name)).toEqual(["focus.ts", "gc-case-focus-surface.ts", "notification-deep-link-prefetch.ts"])

      /* focus.ts holds the drawing's lines where the drawing has them. */
      const read = (await dispatch("pairing", "filesRead", focus)) as { revision: string; text: string }
      expect(read.revision).toMatch(/^[a-f0-9]{64}$/)
      const lines = read.text.split("\n")
      expect(lines[117]).toBe("export function isThreadScopedNotificationFocusReady(")
      expect(lines[129]).toBe("  if (surface.isFetching(scope)) return false")
      expect(lines[147]).toBe("}")

      /* A save at the saved revision bumps it and keeps the text; a stale one conflicts. */
      const saved = (await dispatch("pairing", "filesSave", { ...focus, expectedRevision: read.revision, text: `${read.text}// edited\n` })) as { kind: string; revision: string }
      expect(saved.kind).toBe("saved")
      expect(saved.revision).not.toBe(read.revision)
      const again = (await dispatch("pairing", "filesRead", focus)) as { revision: string; text: string }
      expect(again.revision).toBe(saved.revision)
      expect(again.text.endsWith("// edited\n")).toBe(true)
      const stale = (await dispatch("pairing", "filesSave", { ...focus, expectedRevision: read.revision, text: "" })) as { kind: string; saved: { revision: string } }
      expect([stale.kind, stale.saved.revision]).toEqual(["conflict", saved.revision])

      expect(await dispatch("pairing", "filesComplete", { ...focus, editorId: "e1", version: 4, text: "", line: 1, column: 0 })).toEqual({ version: 4, items: [] })

      /* Anything else is refused in a sentence. */
      await expect(dispatch("pairing", "filesReveal", {})).rejects.toThrow('not "filesReveal"')
      await expect(dispatch("workers", "filesList", {})).rejects.toThrow("the pairing context's actions only")
      await expect(dispatch("pairing", "filesRead", { ...focus, path: "apps/nowhere.ts" })).rejects.toThrow("There is no file at apps/nowhere.ts")
    }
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
