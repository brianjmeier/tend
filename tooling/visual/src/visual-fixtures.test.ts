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
})

describe("the client options", () => {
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
})
