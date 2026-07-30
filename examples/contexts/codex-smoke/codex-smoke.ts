import { access, constants } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { Effect } from "effect"
import type {
  ContextDefinition,
  ContextToolkit,
  SessionApi,
  SessionLaunch,
  SessionView,
} from "tend"

export const CODEX_SMOKE_CONTEXT_ID = "codex-smoke"

// Action identities. Both ride the context action rails: the presentation
// exposes them as buttons, and the board's own `button` names WRAP_UP_ACTION_ID
// so pressing it dispatches the same archive handler (board-api.md §3).
export const START_SESSION_ACTION_ID = "start-session"
export const WRAP_UP_ACTION_ID = "wrap-up"

// ── What this context is ───────────────────────────────────────────────────────
//
// The smallest possible devbox smoke test for the remote-daemon + board work.
// It runs *on* a remote home's daemon (local execution — no `sessionExecution`
// ssh; that model is being retired), starts codex sessions scoped to a single
// test clone, and keeps a context board naming the live ones, so both halves of
// what survives the vocabulary — a drawn surface and a typed control — are
// exercised end to end against a real home.
//
// Nothing here is domain-specific and nothing is installed by default; copy the
// directory into a home's `~/.tend/contexts/` to activate it.

// The one line of handwriting the board always carries.
export const SMOKE_NOTE =
  "codex smoke — sessions run on the codex subscription, scoped to the test clone"

/** Minimal view of a started session the board needs to render a reference. */
export interface SmokeSessionRef {
  readonly id: string
  readonly displayName?: string
}

// The ordered component list `toolkit.setBoard` compiles, without importing the
// (unexported) BoardInputComponent type.
type BoardComponents = Parameters<ContextToolkit["setBoard"]>[0]
type DrawnElement = Readonly<
  Record<string, NonNullable<BoardComponents[number]["properties"]>[string]>
>

const INK = "#1a1a1a"
const LINE_HEIGHT = 26
// A drawing holds at most 256 elements and refuses rather than truncates, so the
// lines are bounded here and the remainder is said out loud.
const MAXIMUM_DRAWN_SESSIONS = 24

const line = (y: number, text: string, mono = false): DrawnElement => ({
  kind: "text",
  x: 24,
  y,
  text,
  size: 14,
  color: INK,
  author: "agent",
  ...(mono ? { mono: true } : {}),
})

/**
 * Compile the board: one drawn surface — the handwriting the board always
 * carries, then one line per live smoke session with its id printed in the
 * machine's voice (or a placeholder line when none are running yet) — and one
 * `button`, because wrapping up is a control code consumes, not a mark. Pure —
 * unit-tested directly.
 */
export const buildCodexSmokeBoard = (
  refs: readonly SmokeSessionRef[],
): BoardComponents => {
  const drawn = refs.slice(0, MAXIMUM_DRAWN_SESSIONS)
  const elements: DrawnElement[] = [line(34, SMOKE_NOTE)]
  let y = 34
  const next = (): number => (y += LINE_HEIGHT)
  if (drawn.length === 0) {
    elements.push(line(next(), "no codex sessions yet — start one"))
  }
  for (const ref of drawn) {
    const row = next()
    elements.push(line(row, ref.displayName ?? "codex session"))
    elements.push({ ...line(row, ref.id, true), x: 320 })
  }
  if (refs.length > drawn.length) {
    elements.push(
      line(next(), `…and ${refs.length - drawn.length} more running, not drawn`),
    )
  }
  return [
    {
      type: "canvas",
      properties: {
        elements,
        label: "codex sessions",
        width: 800,
        height: Math.max(200, y + LINE_HEIGHT),
      },
    },
    {
      type: "button",
      properties: { label: "all good — wrap up", actionId: WRAP_UP_ACTION_ID },
    },
  ]
}

// ── Context definition ─────────────────────────────────────────────────────────

export interface CreateCodexSmokeContextDefinitionOptions {
  /**
   * Working directory codex sessions run in. Same repo-path parameter pattern
   * as pr-medics' `repository`. Required: the entry file passes
   * `join(tend.stateDirectory("codex-smoke"), "repo")` — the kit provisions
   * the test clone there.
   */
  readonly repoPath: string
  /**
   * Preferred codex executable. Resolution prefers this path when it exists and
   * is executable, otherwise falls back to `codex` on the daemon's PATH.
   * Defaults to `~/.tend/bin/codex`.
   */
  readonly codexBin?: string
}

const liveSmokeSessions = (
  sessions: SessionApi,
): Effect.Effect<readonly SessionView[], unknown> =>
  sessions
    .inspect()
    .pipe(
      Effect.map((inventory) =>
        inventory.sessions.filter(
          (session) =>
            session.contextId === CODEX_SMOKE_CONTEXT_ID && !session.archived,
        ),
      ),
    )

export const createCodexSmokeContextDefinition = ({
  repoPath,
  codexBin = join(homedir(), ".tend", "bin", "codex"),
}: CreateCodexSmokeContextDefinitionOptions): ContextDefinition => {
  const sessionDisplayName = `codex · ${basename(repoPath)}`

  // Prefer the kit-installed binary; fall back to PATH codex. Never fails —
  // an unresolved preferred path just yields the PATH name.
  const resolveCodexExecutable = (): Effect.Effect<string, never> =>
    Effect.promise(async () => {
      try {
        await access(codexBin, constants.X_OK)
        return codexBin
      } catch {
        return "codex"
      }
    })

  const refreshBoard = (
    toolkit: ContextToolkit,
  ): Effect.Effect<void, unknown> =>
    liveSmokeSessions(toolkit.sessions).pipe(
      Effect.flatMap((sessions) =>
        toolkit.setBoard(
          buildCodexSmokeBoard(
            sessions.map((session) => ({
              id: session.id,
              displayName: session.displayName,
            })),
          ),
        ),
      ),
    )

  const startSession = (
    toolkit: ContextToolkit,
  ): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const executable = yield* resolveCodexExecutable()
      const launch: SessionLaunch = { executable, args: [], cwd: repoPath }
      const created = yield* toolkit.sessions.create({
        contextId: CODEX_SMOKE_CONTEXT_ID,
        launch,
      })
      yield* toolkit.sessions.setDisplayName({
        sessionId: created.id,
        displayName: sessionDisplayName,
      })
      yield* refreshBoard(toolkit)
    })

  const wrapUp = (toolkit: ContextToolkit): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      const sessions = yield* liveSmokeSessions(toolkit.sessions)
      yield* Effect.forEach(
        sessions,
        (session) => toolkit.sessions.archive({ sessionId: session.id }),
        { discard: true },
      )
      yield* refreshBoard(toolkit)
    })

  return {
    id: CODEX_SMOKE_CONTEXT_ID,
    title: "Codex Smoke",
    setup: (toolkit) =>
      Effect.gen(function* () {
        const actions = [
          {
            id: START_SESSION_ACTION_ID,
            label: "Start codex session",
            run: () => startSession(toolkit),
          },
          {
            id: WRAP_UP_ACTION_ID,
            label: "all good — wrap up",
            run: () => wrapUp(toolkit),
          },
        ]
        yield* toolkit.setPresentation({
          status: { text: "ready — codex on the test clone", tone: "neutral" },
          actions,
        })
        yield* refreshBoard(toolkit)
      }),
  }
}
