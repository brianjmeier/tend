/**
 * The glance as pure logic: the session's own words and nothing else; a
 * gone session prints the last name seen and `gone` — never its id; a line
 * is cut to the width it has.
 */

import { describe, expect, test } from "bun:test"

import type { TendBoardSession } from "../../../protocol/src/client"
import { fitLine, glanceOf, GLANCE_CHAR_PX } from "./glance"

const session = (
  status: "idle" | "running" | "waiting",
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
      program: { program: "pi" },
    })
    expect(glanceOf("sess-w1", session("waiting"), undefined).tone).toBe("needs-you")
    expect(glanceOf("sess-w1", session("idle"), undefined).line).toBe("settled")
    /* Nothing of ours: no mail count, no sentence. */
    expect(JSON.stringify(glanceOf("sess-w1", session("running"), undefined))).not.toMatch(/mail/)
  })

  test("carries what runs in it as the program face shows it: mark, short model, effort; a terminal session has none", () => {
    const claude = { ...session("running"), conversation: { ...session("running").conversation!, program: "claude-code", programLabel: "Claude Code", model: "anthropic/claude-opus-5", thinkingLevel: "high" } } as TendBoardSession
    expect(glanceOf("sess-w1", claude, undefined).program).toEqual({ program: "claude-code", label: "Claude Code", model: "claude-opus-5", effort: "high" })
    const { conversation: _, ...terminal } = session("idle")
    expect(glanceOf("sess-w1", terminal as TendBoardSession, undefined).program).toBeUndefined()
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
    expect(glanceOf("sess-w1", claude, undefined).program).toEqual({ program: "claude-code", label: "Claude Code", model: "claude-opus-5", effort: "high" })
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
    /* A gone session has no place: the word alone. */
    expect(glanceOf("sess-r9", undefined, "first reviewer", "Review").eyebrow).toBe("gone")
  })

  test("a line is cut to its width with an ellipsis", () => {
    expect(fitLine("running", GLANCE_CHAR_PX * 10)).toBe("running")
    expect(fitLine("running · ranking the feed", GLANCE_CHAR_PX * 10)).toBe("running ·…")
    expect(fitLine("running", GLANCE_CHAR_PX)).toBe("…")
    expect(fitLine("running", 0)).toBe("…")
  })
})
