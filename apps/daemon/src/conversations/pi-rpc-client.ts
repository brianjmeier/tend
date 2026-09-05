/**
 * One `pi --mode rpc` child, held properly: spawn custody, the LF-only
 * JSONL splitter, request/response correlation, event fan-out, and the
 * version probe that refuses speakably rather than limping on an old pi.
 *
 * The shapes here are typed locally, on purpose. pi ships TypeScript
 * libraries; importing them would let a pi upgrade reach into the daemon's
 * type graph. Tend types what it sends exactly and reads what arrives
 * tolerantly — events carry fields we do not know, and that is pi's right.
 * This is the opposite posture from Tend's own wire, where unknown keys are
 * refused: pi's side of the boundary is somebody else's protocol.
 *
 * Framing law (M0, do not relitigate): `\n` is the ONLY delimiter — Node
 * readline also splits U+2028/U+2029, which are legal inside JSON strings —
 * with an optional trailing `\r` stripped and a 32 MiB bound per line.
 * An oversized line is a stream that lost its framing: the child is killed
 * rather than resynchronized by guesswork.
 */

/* One JSON event per line. A resumed session replays its whole transcript,
   and one tool result in it can run past a megabyte — that is a big line,
   not a corrupt stream. The bound is for a stream that has lost its framing
   (no newline ever comes), so it sits far above any honest event. */
const MAX_STREAM_LINE_BYTES = 32 * 1024 * 1024
const STDERR_TAIL_BYTES = 2_000
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
/* Generous, because an agent program may stand slowly for honest reasons —
 * a devbox agent evaluates a Nix dev shell before pi even boots. A ready
 * agent answers the probe the moment it stands, and a dead one settles the
 * race through its exit — the timeout only bounds a truly hung child. */
const PROBE_TIMEOUT_MS = 120_000
const KILL_ESCALATION_MS = 2_000
const REPLAY_CAP = 1_000

/** The read-only commands the probe requires — every read the daemon's
 *  verbs and the panel's floor depend on. `get_entries` marks the modern
 *  surface (it arrived with `agent_settled` and the durable cursor); a pi
 *  that lacks any of these cannot host a Tend conversation, and finding
 *  that out at spawn beats finding it out mid-conversation. Mutating
 *  commands are deliberately not probed: a probe must not change anything. */
export const REQUIRED_PI_COMMANDS = Object.freeze([
  "get_state",
  "get_entries",
  "get_session_stats",
  "get_commands",
  "get_available_models",
  "get_available_thinking_levels",
] as const)

// ---------------------------------------------------------------------------
// What Tend says to pi — exact.
// ---------------------------------------------------------------------------

export type PiImage = { type: "image"; data: string; mimeType: string }

export type PiCommand =
  | {
      type: "prompt"
      message: string
      images?: PiImage[]
      /** Required by pi when a turn is already streaming. */
      streamingBehavior?: "steer" | "followUp"
    }
  | { type: "steer"; message: string }
  | { type: "follow_up"; message: string }
  | { type: "abort" }
  | { type: "get_state" }
  | { type: "get_messages" }
  | { type: "get_entries"; since?: string }
  | { type: "get_session_stats" }
  | { type: "get_commands" }
  | { type: "get_available_models" }
  | { type: "get_available_thinking_levels" }
  | { type: "set_model"; provider: string; modelId: string }
  | { type: "cycle_model" }
  | { type: "set_thinking_level"; level: string }
  | { type: "cycle_thinking_level" }
  | { type: "compact" }
  | { type: "set_session_name"; name: string }
  | { type: "get_tree" }
  | { type: "bash"; command: string }
  | { type: "abort_bash" }
  | { type: "fork"; entryId: string }
  | { type: "switch_session"; sessionPath: string }

/** Dialog answers are fire-and-forget: pi owns the dialog's lifetime and
 *  timeouts, so there is no response to wait for. Exactly one of the three
 *  shapes — a value, a verdict, or a cancellation. */
export type PiNotification =
  | { type: "extension_ui_response"; id: string; value: unknown }
  | { type: "extension_ui_response"; id: string; confirmed: boolean }
  | { type: "extension_ui_response"; id: string; cancelled: true }

// ---------------------------------------------------------------------------
// What pi says back — read tolerantly.
// ---------------------------------------------------------------------------

export type PiResponse = {
  id: string
  command: string
  success: boolean
  /** pi's own sentence when success is false. */
  error?: string
  data?: unknown
}

/** Every non-response line pi prints: agent_start/settled, message deltas,
 *  tool executions, extension-UI requests — plus whatever pi adds next
 *  month. The known names are in the plan (§4); consumers narrow by
 *  `type` and must survive strangers. */
export type PiEvent = { type: string } & Record<string, unknown>

export type PiRpcExit = {
  code: number | null
  /** The last bytes of stderr — the honest note a dead child leaves. */
  stderrTail: string
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export type PiRpcSpawn = {
  executable: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
}

export type PiRpcClient = {
  request(
    command: PiCommand,
    options?: { timeoutMs?: number },
  ): Promise<PiResponse>
  notify(notification: PiNotification): void
  /** Fan-out of every event line. Answers a disposer. */
  events(listener: (event: PiEvent) => void): () => void
  /** Resolves exactly once, however the child ends. */
  readonly exited: Promise<PiRpcExit>
  kill(): void
}

/** A pi that cannot host a conversation — wrong version, dead at boot,
 *  corrupt stream. The message is the user-facing sentence. */
export class PiRpcRefusal extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Spawns the child and probes it before answering: every command in
 * `REQUIRED_PI_COMMANDS` must succeed, or the child is killed and the
 * refusal names what to do about it. A resolved promise is a usable pi.
 */
export const spawnPiRpc = async (
  spawn: PiRpcSpawn,
  options?: { probeTimeoutMs?: number },
): Promise<PiRpcClient> => {
  const stderrChunks: string[] = []
  let stderrBytes = 0

  let resolveExit: (exit: PiRpcExit) => void
  const exited = new Promise<PiRpcExit>((resolve) => {
    resolveExit = resolve
  })

  let child: Bun.Subprocess<"pipe", "pipe", "pipe">
  try {
    child = Bun.spawn([spawn.executable, ...spawn.args], {
      cwd: spawn.cwd,
      env: spawn.env,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      onExit(_proc, exitCode) {
        settleExit(exitCode)
      },
    })
  } catch (error) {
    throw new PiRpcRefusal(
      `The agent program could not start: ${error instanceof Error ? error.message : String(error)}.`,
    )
  }

  const waiters = new Map<
    string,
    {
      command: string
      resolve: (response: PiResponse) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  const listeners = new Set<(event: PiEvent) => void>()
  /** Events that arrive before anyone subscribes — pi speaks during boot
   *  (extension errors, even blocking dialogs) and the probe runs before
   *  the host can attach. Replayed whole to the first listener; bounded so
   *  a subscriber that never comes cannot become a leak. */
  let replay: PiEvent[] | null = []
  let requestCounter = 0
  let exitSettled = false
  let escalation: ReturnType<typeof setTimeout> | null = null

  const stderrTail = (): string => stderrChunks.join("").slice(-STDERR_TAIL_BYTES)

  const settleExit = (code: number | null): void => {
    if (exitSettled) return
    exitSettled = true
    if (escalation !== null) clearTimeout(escalation)
    const exit: PiRpcExit = { code, stderrTail: stderrTail() }
    /* The exit resolves FIRST: anyone racing a request against `exited`
       must see the death, not a fabricated non-answer. */
    resolveExit(exit)
    for (const [id, waiter] of waiters) {
      clearTimeout(waiter.timer)
      waiter.resolve({
        id,
        command: waiter.command,
        success: false,
        error: `pi exited (${String(code)}) before answering.`,
      })
    }
    waiters.clear()
  }

  const kill = (): void => {
    try {
      child.kill()
    } catch {
      /* already gone — onExit settles */
    }
    /* Custody is bounded: a child that shrugs at TERM meets KILL. */
    if (escalation === null && !exitSettled) {
      escalation = setTimeout(() => {
        try {
          child.kill(9)
        } catch {
          /* already gone */
        }
      }, KILL_ESCALATION_MS)
      ;(escalation as { unref?: () => void }).unref?.()
    }
  }

  const receive = (line: string): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      /* pi's side of the boundary: an unparseable line is skipped, not
         fatal — a partial write at exit must not take the transcript. */
      return
    }
    if (!isRecord(parsed) || typeof parsed.type !== "string") return
    if (parsed.type === "response" && typeof parsed.id === "string") {
      const waiter = waiters.get(parsed.id)
      if (waiter !== undefined) {
        waiters.delete(parsed.id)
        clearTimeout(waiter.timer)
        waiter.resolve({
          id: parsed.id,
          command: typeof parsed.command === "string" ? parsed.command : "",
          success: parsed.success === true,
          ...(typeof parsed.error === "string" ? { error: parsed.error } : {}),
          ...(Object.hasOwn(parsed, "data") ? { data: parsed.data } : {}),
        })
        return
      }
      /* An uncorrelated response falls through as an event: pi answering
         someone else's id is a fact worth seeing, not a line to eat. */
    }
    const event = parsed as PiEvent
    if (listeners.size === 0) {
      if (replay !== null && replay.length < REPLAY_CAP) replay.push(event)
      return
    }
    for (const listener of [...listeners]) {
      try {
        listener(event)
      } catch {
        /* A listener's bug is the listener's; it must not tear the stream
           for every other consumer — or strand the child unread. */
      }
    }
  }

  /* The splitter — LF only, optional trailing CR, bounded per line. The
     bound applies to a single line (complete or still-partial), never to
     the whole buffer: several short lines in one chunk are innocent. On
     overflow the stream is corrupt — kill, and read nothing further. */
  void (async () => {
    const decoder = new TextDecoder()
    const reader = child.stdout.getReader()
    let buffered = ""
    let corrupt = false
    const corrupted = (): void => {
      corrupt = true
      stderrChunks.push("[tend] a stream line exceeded 32 MiB; killing pi")
      kill()
    }
    try {
      read: for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffered += decoder.decode(value, { stream: true })
        let newline = buffered.indexOf("\n")
        while (newline !== -1) {
          let line = buffered.slice(0, newline)
          buffered = buffered.slice(newline + 1)
          if (line.endsWith("\r")) line = line.slice(0, -1)
          if (Buffer.byteLength(line) > MAX_STREAM_LINE_BYTES) {
            corrupted()
            break read
          }
          if (line !== "") receive(line)
          newline = buffered.indexOf("\n")
        }
        if (Buffer.byteLength(buffered) > MAX_STREAM_LINE_BYTES) {
          corrupted()
          break
        }
      }
      if (!corrupt) {
        buffered += decoder.decode()
        if (buffered !== "" && Buffer.byteLength(buffered) <= MAX_STREAM_LINE_BYTES) {
          receive(buffered)
        }
      }
    } catch {
      /* stream torn by exit — onExit carries the verdict */
    }
  })()

  void (async () => {
    const decoder = new TextDecoder()
    const reader = child.stderr.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const text = decoder.decode(value, { stream: true })
        stderrChunks.push(text)
        stderrBytes += text.length
        while (stderrBytes > STDERR_TAIL_BYTES * 4 && stderrChunks.length > 1) {
          stderrBytes -= stderrChunks.shift()!.length
        }
      }
    } catch {
      /* same */
    }
  })()

  const write = (payload: Record<string, unknown>): void => {
    try {
      child.stdin.write(`${JSON.stringify(payload)}\n`)
      void child.stdin.flush()
    } catch {
      /* a dead stdin settles through onExit */
    }
  }

  const request = (
    command: PiCommand,
    requestOptions?: { timeoutMs?: number },
  ): Promise<PiResponse> => {
    const id = `tend-rpc-${(requestCounter += 1)}`
    return new Promise<PiResponse>((resolve) => {
      if (exitSettled) {
        resolve({
          id,
          command: command.type,
          success: false,
          error: "pi has exited.",
        })
        return
      }
      const timeoutMs = requestOptions?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
      const timer = setTimeout(() => {
        waiters.delete(id)
        resolve({
          id,
          command: command.type,
          success: false,
          error: `pi did not answer "${command.type}" within ${String(Math.round(timeoutMs / 1000))} seconds.`,
        })
      }, timeoutMs)
      waiters.set(id, { command: command.type, resolve, timer })
      write({ ...command, id })
    })
  }

  const client: PiRpcClient = {
    request,
    notify: (notification) => {
      write({ ...notification })
    },
    events: (listener) => {
      const buffered = replay
      replay = null
      listeners.add(listener)
      if (buffered !== null) {
        /* Boot-time events reach the first subscriber whole, in order. */
        for (const event of buffered) {
          try {
            listener(event)
          } catch {
            /* same isolation as live delivery */
          }
        }
      }
      return () => {
        listeners.delete(listener)
      }
    },
    exited,
    kill,
  }

  /* The probe. Sequential on purpose: a pi that dies on the first command
     should be reported dead, not doubly refused. */
  for (const probe of REQUIRED_PI_COMMANDS) {
    const answer = await Promise.race([
      request({ type: probe }, { timeoutMs: options?.probeTimeoutMs ?? PROBE_TIMEOUT_MS }),
      exited.then((exit) => exit),
    ])
    if ("stderrTail" in answer || exitSettled) {
      /* A pi that died during the probe is dead, not old — auth failures
         and broken configs must not masquerade as version skew. */
      const exit = "stderrTail" in answer ? answer : await exited
      throw new PiRpcRefusal(
        `The agent program exited (${String(exit.code)}) before it could be probed.` +
          (exit.stderrTail === "" ? "" : ` It said: ${exit.stderrTail.slice(-300)}`),
      )
    }
    if (!answer.success) {
      kill()
      throw new PiRpcRefusal(
        `This pi does not speak the RPC surface Tend requires ("${probe}" failed: ${answer.error ?? "no answer"}). ` +
          "Upgrade to @earendil-works/pi-coding-agent 0.84 or newer.",
      )
    }
  }

  return client
}
