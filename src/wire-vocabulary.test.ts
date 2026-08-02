import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"
import { Either, Schema } from "effect"

import { CanvasIssueSchema } from "./model"
import { DaemonStatusIssueSchema } from "./protocol"
import {
  SessionIssueSchema,
  SessionOperationError,
  SessionOperationErrorCodeSchema,
  companionUnavailableIssue,
} from "./session"
import {
  ARTIFACT_ERROR_WIRE_MESSAGES,
  COMPILED_ROOT_COMPONENTS,
  CONTEXT_ISSUE_WIRE_MESSAGES,
  isContextIssueDetail,
  CONTEXT_ROUTE_ERROR_WIRE_MESSAGES,
  DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
  MAXIMUM_INTAKE_COMPONENTS,
  MAXIMUM_PRESENTATION_COMPONENTS,
  MUTATION_WIRE_MESSAGES,
  SESSION_ISSUE_WIRE_MESSAGES,
  SESSION_OPERATION_WIRE_MESSAGES,
} from "./wire-vocabulary"

/* The wire vocabulary is the one table both worlds check against, so this suite
   guards the two things that make it worth having: that it stays importable
   from both worlds, and that the exact bytes in it are the bytes the daemon
   actually writes.

   The literals below are spelled out longhand on purpose. Deriving them from
   the module would make this file agree with any rewording, which is precisely
   the failure it exists to catch — the renderer accepts a message only when it
   matches byte for byte, so rewording one daemon-side has to go red somewhere,
   and this is that somewhere. */

const entriesOf = (
  table: Record<string, string>,
): ReadonlyArray<readonly [string, string]> => Object.entries(table)

const codesOf = <Table extends Record<string, string>>(
  table: Table,
): ReadonlyArray<keyof Table & string> =>
  Object.keys(table) as ReadonlyArray<keyof Table & string>

/* Each table's literal types make a decoded issue a narrow union, so the
   assertions below compare through `unknown` — the pairing is what is under
   test, not TypeScript's ability to tell which member it landed on. */
const decoded = <A, I>(schema: Schema.Schema<A, I>, value: unknown): unknown =>
  Schema.decodeUnknownSync(schema)(value)

const source = readFileSync(
  new URL("./wire-vocabulary.ts", import.meta.url),
  "utf8",
)

/* The module's own prose discusses imports, so the ratchet reads the code rather
   than the file: comments come out first, and what is left must contain no
   module-loading syntax of any shape.

   An earlier version of this matched `import … from` line by line, which is
   narrower than the property it claimed — a multi-line `import {\n pipe,\n}
   from "effect"` and a bare `import "effect"` both walked straight past it. */
const code = source
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^[ \t]*\/\/.*$/gm, "")

describe("the shared vocabulary stays dependency-free", () => {
  // A shared module is only safe to import from both worlds while it drags
  // neither along: one `effect` import here and the renderer bundle grows a
  // schema library; one `node:*` import and it stops building at all. Nothing
  // else gates this — both tsconfigs resolve `effect` happily and no gate
  // inspects the bundle — so an evader here reaches production.
  test("it declares no imports, in any shape", () => {
    // `import x from`, `import {…} from` on any number of lines, and the bare
    // side-effect `import "…"` all begin a line with the keyword.
    expect(code).not.toMatch(/^\s*import\b/m)
    // A re-export is a dependency too, and `export {…} from` can straddle lines
    // the same way. Every module specifier carries a quote right after `from`.
    expect(code).not.toMatch(/\bfrom\s*["']/)
    expect(code).not.toMatch(/\brequire\s*\(/)
    expect(code).not.toMatch(/\bimport\s*\(/)
  })
})

describe("the exact bytes on the wire", () => {
  test("a context issue", () => {
    expect(CONTEXT_ISSUE_WIRE_MESSAGES).toEqual({
      "duplicate-context-id": "Multiple contexts declare the same identity.",
      "context-discovery-failed": "The contexts directory could not be read.",
      "context-reload-failed": "The latest context version could not start.",
      "context-runtime-failed": "Context behavior stopped unexpectedly.",
    })
  })

  test("a session issue", () => {
    expect(SESSION_ISSUE_WIRE_MESSAGES).toEqual({
      "zellij-unavailable": "Zellij state is unavailable.",
      "companion-unavailable": "A companion agent could not answer.",
    })
  })

  test("a daemon status issue", () => {
    expect(DAEMON_STATUS_ISSUE_WIRE_MESSAGES).toEqual({
      "contexts-unavailable": "The contexts directory is unavailable.",
      "daemon-unavailable": "The Tend daemon is unavailable.",
      "registry-unavailable": "The session registry is unavailable.",
    })
  })

  test("a failed session operation", () => {
    expect(SESSION_OPERATION_WIRE_MESSAGES).toEqual({
      "invalid-session-input": "The session request is invalid.",
      "identity-unavailable": "A unique session identity is unavailable.",
      "context-unavailable": "The destination context is unavailable.",
      "session-not-found": "The session does not exist.",
      "session-preparation-failed": "The session could not be prepared.",
      "session-revive-unavailable": "The session cannot be revived.",
      "session-arrival-refused":
        "The destination context refused this session.",
      "context-builder-unavailable":
        "No Context Builder program is installed.",
      "context-builder-load-failed":
        "The Context Builder program could not be loaded.",
      "program-input-failed": "The session program could not accept input.",
      "program-close-failed": "The session program could not close.",
      "session-cleanup-failed": "The session cleanup could not complete.",
      "registry-unavailable": "The session registry is unavailable.",
      "zellij-unavailable": "Zellij is unavailable.",
      "daemon-unavailable": "The Tend daemon is unavailable.",
      "protocol-unavailable": "The Tend protocol is unavailable.",
    })
  })

  test("a failed artifact request", () => {
    expect(ARTIFACT_ERROR_WIRE_MESSAGES).toEqual({
      "artifact-request-invalid": "The Tend artifact request is invalid.",
      "artifact-already-exists": "The Tend artifact already exists.",
      "artifact-not-found": "The Tend artifact is unavailable.",
      "artifact-revision-conflict": "The Tend artifact revision has changed.",
      "artifact-archived": "The Tend artifact is archived.",
      "artifact-store-unavailable": "The Tend artifact store is unavailable.",
    })
  })

  test("a failed context route", () => {
    expect(CONTEXT_ROUTE_ERROR_WIRE_MESSAGES).toEqual({
      "context-action-unavailable":
        "The requested context action is unavailable.",
      "context-action-invalid": "The context action request is invalid.",
      "context-action-failed": "The context action could not complete.",
      "context-board-unavailable": "The context board is unavailable.",
      "context-view-unavailable": "The context view is unavailable.",
    })
  })

  // The renderer's decoder takes the union, so a code that lands in a
  // daemon-side table and not in the union would be reported to the person as
  // "invalid response" instead of as whatever actually went wrong.
  test("every failure code the daemon can raise is one the renderer can name", () => {
    expect(Object.keys(MUTATION_WIRE_MESSAGES).sort()).toEqual(
      [
        ...Object.keys(SESSION_OPERATION_WIRE_MESSAGES),
        ...Object.keys(ARTIFACT_ERROR_WIRE_MESSAGES),
        ...Object.keys(CONTEXT_ROUTE_ERROR_WIRE_MESSAGES),
      ].sort(),
    )
  })
})

describe("the daemon's schemas are built from the vocabulary", () => {
  const rejects = <A, I>(schema: Schema.Schema<A, I>, value: unknown) =>
    Either.isLeft(Schema.decodeUnknownEither(schema)(value))

  test("a session issue is accepted only with its own sentence", () => {
    for (const [code, message] of entriesOf(SESSION_ISSUE_WIRE_MESSAGES)) {
      expect(decoded(SessionIssueSchema, { code, message })).toEqual({ code, message })
      expect(
        rejects(SessionIssueSchema, { code, message: `${message} Really.` }),
      ).toBe(true)
    }
  })

  test("a context issue is accepted only with its own sentence", () => {
    for (const [code, message] of entriesOf(CONTEXT_ISSUE_WIRE_MESSAGES)) {
      expect(decoded(CanvasIssueSchema, { code, message })).toEqual({ code, message })
      expect(
        rejects(CanvasIssueSchema, { code, message: `${message} Really.` }),
      ).toBe(true)
    }
  })

  test("a daemon status issue is accepted only with its own sentence", () => {
    for (const [code, message] of entriesOf(DAEMON_STATUS_ISSUE_WIRE_MESSAGES)) {
      expect(decoded(DaemonStatusIssueSchema, { code, message })).toEqual({ code, message })
      expect(
        rejects(DaemonStatusIssueSchema, {
          code,
          message: `${message} Really.`,
        }),
      ).toBe(true)
    }
  })

  test("the session operation codes are exactly the vocabulary's", () => {
    for (const code of codesOf(SESSION_OPERATION_WIRE_MESSAGES)) {
      expect(decoded(SessionOperationErrorCodeSchema, code)).toBe(code)
    }
    expect(rejects(SessionOperationErrorCodeSchema, "context-action-failed")).toBe(
      true,
    )
  })

  test("a session operation failure derives its sentence from its code", () => {
    for (const code of codesOf(SESSION_OPERATION_WIRE_MESSAGES)) {
      expect(new SessionOperationError(code).message).toBe(
        SESSION_OPERATION_WIRE_MESSAGES[code],
      )
    }
  })

  test("a companion that could not answer says so in the vocabulary's words", () => {
    expect(companionUnavailableIssue).toEqual({
      code: "companion-unavailable",
      message: SESSION_ISSUE_WIRE_MESSAGES["companion-unavailable"],
    })
  })
})

describe("the document caps", () => {
  // The daemon caps what a context authored; the renderer counts what arrived,
  // which is the same components wrapped in the compiler's root stack. One
  // number, one documented allowance, two ends.
  test("the compiler adds exactly one component of its own", () => {
    expect(COMPILED_ROOT_COMPONENTS).toBe(1)
  })

  test("a presentation and an intake are capped where they were", () => {
    expect(MAXIMUM_PRESENTATION_COMPONENTS).toBe(24)
    expect(MAXIMUM_INTAKE_COMPONENTS).toBe(16)
  })
})


/* The detail beside a context issue is the only place a sentence written in a
   context file reaches the canvas. The code still drives the copy and the
   chrome — the detail is additive, and this is the bound that lets it be shown
   at all. Same discipline as `agentStatus`, for the same reason. */
test("a context issue detail is bounded, single-line and trimmed", () => {
  expect(isContextIssueDetail("commands[0].id is missing")).toBe(true)
  expect(isContextIssueDetail("x".repeat(240))).toBe(true)

  expect(isContextIssueDetail("")).toBe(false)
  expect(isContextIssueDetail(" padded ")).toBe(false)
  expect(isContextIssueDetail("x".repeat(241))).toBe(false)
  expect(isContextIssueDetail(undefined)).toBe(false)
  expect(isContextIssueDetail(42)).toBe(false)
  // The characters that would let an author's sentence break the line it is
  // rendered on, or carry a terminal escape onto the canvas.
  for (const character of ["\n", "\r", "\u0000", "\u001b", "\u007f", "\u0085", "\u2028", "\u2029"]) {
    expect(isContextIssueDetail(`before${character}after`)).toBe(false)
  }
  // Bounded in bytes too, so a line of astral-plane characters cannot be long
  // in memory while short in code points.
  expect(isContextIssueDetail("🙂".repeat(240))).toBe(false)
})
