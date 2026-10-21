
import { describe, expect, test } from "bun:test"

import type { TendBoardSession } from "../../../protocol/src/client"
import { fitLine, glanceOf, GLANCE_CHAR_PX } from "./glance"

const session = (
  status: "idle" | "failed" | "running" | "waiting",
  statusLine?: string,
): TendBoardSession =>
  ({
    id: "sess-w1",
    displayName: "rank worker",
    alive: true,
    machine: "local",
    terminal: "rpc",
    mail: { revision: 0, count: 0 },
    card: { station: null, agent: null },
    conversation: {
      program: "pi",
      status,
      revision: 1,
      epoch: 1,
      pendingRequests: status === "waiting" ? 1 : 0,
      asks: { waiting: 0, open: 0 },
      ...(statusLine === undefined ? {} : { statusLine }),
    },
  }) as unknown as TendBoardSession

describe("the glance", () => {
  test("carries a subtitle only from a session that is actually present", () => {
    expect(glanceOf("sess-w1", { ...session("idle"), subtitle: "Rank the release feed" }, undefined).subtitle).toBe("Rank the release feed")
    expect(glanceOf("sess-w1", undefined, "rank worker").subtitle).toBeUndefined()
  })
  test("prints the state word and the agent's hand line, in the state's tone", () => {
    expect(glanceOf("sess-w1", session("running", "ranking the feed"), undefined)).toEqual({
      tone: "running",
      name: "rank worker",
      line: "working · ranking the feed",
      beneath: "rank worker · working",
      word: "working",
      hand: "ranking the feed",
      eyebrow: "working",
      gone: false,
      program: "pi",
    })
    expect(glanceOf("sess-w1", session("waiting"), undefined).tone).toBe("needs-you")
    expect(glanceOf("sess-w1", session("idle"), undefined).line).toBe("settled")
    expect(glanceOf("sess-w1", session("failed"), undefined)).toMatchObject({ tone: "failed", word: "failed" })
    expect(JSON.stringify(glanceOf("sess-w1", session("running"), undefined))).not.toMatch(/mail/)
  })

  test("the eyebrow says where the session is — `working · Review` — unless the linked shape's own text already says so", () => {
    expect(glanceOf("sess-w1", session("running"), undefined, "Review").eyebrow).toBe("working · Review")
    expect(glanceOf("sess-w1", session("running"), undefined, "Review", "Review").eyebrow).toBe("working")
    expect(glanceOf("sess-w1", session("running"), undefined, "Review", " Review ").eyebrow).toBe("working")
    expect(glanceOf("sess-w1", session("running"), undefined, "Review", "Build").eyebrow).toBe("working · Review")
    expect(glanceOf("sess-w1", session("running"), undefined, undefined, "Review").eyebrow).toBe("working")
  })

  test("a gone session prints the last name seen and `gone`; never seen, the word alone — not the join key (TDA-14)", () => {
    expect(glanceOf("sess-r9", undefined, "first reviewer")).toEqual({
      tone: "gone",
      name: "first reviewer",
      line: "first reviewer · gone",
      beneath: "first reviewer · gone",
      word: "gone",
      eyebrow: "gone",
      gone: true,
    })
    const unseen = glanceOf("sess-r9", undefined, undefined)
    expect(unseen.name).toBe("")
    expect(unseen.line).toBe("gone")
    expect(unseen.beneath).toBe("gone")
    expect(JSON.stringify(unseen)).not.toContain("sess-r9")
  })

  test("carries what runs in it as the program face shows it: mark, short model, effort; a terminal session has none", () => {
    const claude = { ...session("running"), conversation: { ...session("running").conversation!, program: "claude-code", programLabel: "Claude Code", model: "anthropic/claude-opus-5", thinkingLevel: "high" } } as TendBoardSession
    expect(glanceOf("sess-w1", claude, undefined)).toMatchObject({ program: "claude-code", programLabel: "Claude Code", model: "claude-opus-5", effort: "high" })
    const { conversation: _, ...terminal } = session("idle")
    expect(glanceOf("sess-w1", terminal as TendBoardSession, undefined).program).toBeUndefined()
  })

  test("the eyebrow says where the session is: the word alone, or `word · <owned station title>` when its station is a session's own — the subtitle untouched", () => {
    const held = { ...session("running", "reviewing the diff"), subtitle: "Kimi K3 · xhigh" }
    const placed = glanceOf("sess-w1", held, undefined, "Review")
    expect(placed.eyebrow).toBe("working · Review")
    expect(placed.word).toBe("working")
    expect(placed.subtitle).toBe("Kimi K3 · xhigh")
    expect(placed.hand).toBe("reviewing the diff")
    expect(glanceOf("sess-w1", held, undefined).eyebrow).toBe("working")
    expect(glanceOf("sess-w1", held, undefined, "").eyebrow).toBe("working")
    expect(glanceOf("sess-w1", { ...held, conversation: { ...held.conversation!, status: "waiting", pendingRequests: 1 } }, undefined, "Review").eyebrow).toBe("needs you · Review")
    expect(glanceOf("sess-r9", undefined, "first reviewer", "Review").eyebrow).toBe("gone")
  })

  test("a line is cut to its width with an ellipsis", () => {
    expect(fitLine("running", GLANCE_CHAR_PX * 10)).toBe("running")
    expect(fitLine("running · ranking the feed", GLANCE_CHAR_PX * 10)).toBe("running ·…")
    expect(fitLine("running", GLANCE_CHAR_PX)).toBe("…")
    expect(fitLine("running", 0)).toBe("…")
  })
})

describe("the glance and the asks a session waits on", () => {
  const withAsks = (waiting: number, open: number): TendBoardSession => {
    const base = session("idle")
    return { ...base, conversation: { ...base.conversation!, asks: { waiting, open } } }
  }
  test("says needs you only while an ask waits for the person", () => {
    expect(glanceOf("sess-w1", withAsks(1, 1), undefined).word).toBe("needs you")
    expect(glanceOf("sess-w1", withAsks(0, 1), undefined).word).toBe("settled")
  })
})
