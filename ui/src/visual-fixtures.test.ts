import { describe, expect, test } from "bun:test"

import { getVisualArtifacts, getVisualState } from "./visual-fixtures"

describe("Tend visual fixtures", () => {
  test("uses the approved prototype contexts and session labels", () => {
    const populated = getVisualState("populated")

    expect(populated.status).toBe("ready")
    expect(populated.snapshot?.contexts.map((context) => context.title)).toEqual([
      "PR Babysitters",
      "PR Reviewers",
      "Workers",
    ])
    expect(
      populated.snapshot?.contexts.map((context) =>
        context.sessions.map((session) => session.id),
      ),
    ).toEqual([
      ["PR #123 · Fix login button", "PR #124 · Add buy screen"],
      ["PR #123 · Fix login button", "PR #131 · Review checkout"],
      [
        "Add buy endpoint",
        "Add cancel button",
        "Add cancel endpoint",
        "Add buy screen",
      ],
    ])
  })

  test("merges a connected and an unreachable remote home", () => {
    const homes = getVisualState("homes")

    expect(homes.status).toBe("ready")
    expect(homes.settings?.remoteHomes).toEqual(["devbox", "ci-box"])
    expect(homes.homes).toEqual([
      { id: "ssh:devbox", host: "devbox", status: "connected" },
      {
        id: "ssh:ci-box",
        host: "ci-box",
        status: "unreachable",
        issue: {
          code: "home-daemon-unreachable",
          message: "Tend could not reach this home’s daemon. Retry to reconnect.",
        },
      },
    ])
    const remote = homes.snapshot?.contexts.find(
      (context) => context.home === "ssh:devbox",
    )
    expect(remote?.title).toBe("PR Medics")

    // The unreachable home retains its last snapshot behind the stamp, with a
    // while-you-were-away session surfaced.
    const retained = homes.snapshot?.contexts.find(
      (context) => context.home === "ssh:ci-box",
    )
    expect(retained?.unreachable).toBe(true)
    expect(retained?.attentionWhileAway).toEqual(["PR #150 · Chase down the flake"])
  })

  test("extends the approved canvas for the dense fixture", () => {
    const dense = getVisualState("dense")

    expect(dense.snapshot?.contexts.map((context) => context.title)).toEqual([
      "PR Babysitters",
      "PR Reviewers",
      "Workers",
      "Release notes",
      "Support queue with a deliberately long title",
    ])
    expect(dense.snapshot?.contexts[3]?.sessions.map((session) => session.id)).toEqual([
      "Prepare release note 1",
      "Prepare release note 2",
      "Prepare release note 3",
      "Prepare release note 4",
      "Prepare release note 5",
    ])
  })

  test("offers a bounded context-authored presentation fixture", () => {
    const presented = getVisualState("presented")

    expect(presented.snapshot?.contexts[0]?.presentation).toEqual({
      revision: 1,
      status: { text: "Ready for review", tone: "positive" },
      text: ["Two implementation sessions are ready for review."],
      actions: [{ id: "review-next", label: "Review next" }],
    })
  })

  test("offers a context-composed region surface beside the Tend-rendered one", () => {
    const presented = getVisualState("presented")
    const composed = presented.snapshot?.contexts[1]?.presentation

    expect(composed?.actions).toEqual([{ id: "start-review" }])
    expect(
      composed?.document?.components.map((component) => component.type),
    ).toEqual(["stack", "row", "note", "button"])
  })

  test("shows mutable labels separately from stable session identity", () => {
    const named = getVisualState("named")

    expect(named.snapshot?.contexts[0]?.sessions[0]).toMatchObject({
      id: "review-login",
      displayName: "Review session metadata",
    })
  })

  test("shows agent-authored meaning separately from derived activity", () => {
    const light = getVisualState("status")
    const dark = getVisualState("status-dark")

    expect(light.settings?.appearance).toBe("light")
    expect(dark.settings?.appearance).toBe("dark")
    expect(light.snapshot?.contexts[0]?.sessions).toEqual([
      expect.objectContaining({
        id: "checkout-agent",
        agentStatus: "Reconciling the payment retry path",
        activity: "running",
      }),
      expect.objectContaining({
        id: "api-agent",
        agentStatus: "Ready for review",
        activity: "idle",
      }),
      expect.objectContaining({
        id: "ci-agent",
        agentStatus: "stuck on a red check — come look",
        activity: "requires-attention",
      }),
    ])
    expect(light.snapshot?.contexts[0]?.execution).toEqual({
      kind: "ssh",
      host: "devbox",
    })
    expect(light.snapshot?.contexts[0]?.presentation?.status).toEqual({
      text: "both waiting on CI",
      tone: "warning",
    })
  })

  test("offers isolated trusted artifact fixtures in both appearances", () => {
    const light = getVisualState("artifacts")
    const dark = getVisualState("artifacts-dark")
    const session = light.snapshot?.contexts[0]?.sessions[0]

    expect(light.settings?.appearance).toBe("light")
    expect(dark.settings?.appearance).toBe("dark")
    expect(session?.artifacts).toHaveLength(2)
    expect(getVisualArtifacts("artifacts", "checkout-agent")).toHaveLength(2)
    expect(getVisualArtifacts("artifacts", "api-agent")).toEqual([])
    expect(
      getVisualArtifacts("artifacts", "checkout-agent")[0]?.document.components
        .map(({ type }) => type),
    ).toEqual(expect.arrayContaining([
      "code",
      "table",
      "text-input",
      "select",
      "checkbox",
      "button",
    ]))
  })
})
