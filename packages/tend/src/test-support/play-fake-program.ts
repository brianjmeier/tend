/**
 * The transport tape tests' one harness: a deterministic stand-in program
 * spawned for real, its stdout read line by line through the transport's
 * `decode`, every reply the adapter owes written straight back, and the
 * events kept in order for the test's script to wait on. The scratch
 * directory is removed whatever the script does.
 */

import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ChildTransport, ConversationEvent } from "../index"

export type FakeProgramSession = {
  /** One frame to the program, as its own line. */
  write(frame: unknown): void
  /** Answers once the events seen so far satisfy the predicate — a fact
   *  about the whole tape, so one that landed before the call counts. */
  until(predicate: (seen: readonly ConversationEvent[]) => boolean): Promise<void>
  /** Every event decoded so far, in order. */
  readonly seen: readonly ConversationEvent[]
  /** The fold's memo as `decode` last left it. */
  memo(): unknown
}

export type FakeProgramLaunch<Launched> = {
  readonly argv: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  /** Whatever the script needs of the launch (a state directory, roots). */
  readonly launched: Launched
}

export const playFakeProgram = async <Launched>(options: {
  /** The scratch directory's name prefix. */
  readonly prefix: string
  readonly transport: ChildTransport
  /** The launch, in the scratch directory the harness made for it. */
  readonly launch: (directory: string) => FakeProgramLaunch<Launched>
  readonly script: (session: FakeProgramSession, launched: Launched) => Promise<void>
}): Promise<{ readonly events: ConversationEvent[]; readonly launched: Launched }> => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), options.prefix)))
  try {
    const launch = options.launch(directory)
    const child = Bun.spawn([...launch.argv], {
      cwd: launch.cwd ?? directory,
      ...(launch.env === undefined ? {} : { env: launch.env }),
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
    })
    const write = (frame: unknown): void => { child.stdin.write(`${JSON.stringify(frame)}\n`) }
    const events: ConversationEvent[] = []
    let memo: unknown = options.transport.memo0
    const waiters: { predicate: (seen: readonly ConversationEvent[]) => boolean; resolve: () => void }[] = []
    const reading = (async () => {
      let buffered = ""
      for await (const chunk of child.stdout) {
        buffered += new TextDecoder().decode(chunk)
        let newline = buffered.indexOf("\n")
        while (newline !== -1) {
          const line = buffered.slice(0, newline)
          buffered = buffered.slice(newline + 1)
          const decoded = options.transport.decode(JSON.parse(line), memo)
          memo = decoded.memo
          for (const frame of decoded.reply ?? []) write(frame)
          for (const event of decoded.events) {
            events.push(event)
            for (const waiter of waiters.splice(0)) (waiter.predicate(events) ? waiter.resolve() : waiters.push(waiter))
          }
          newline = buffered.indexOf("\n")
        }
      }
    })()
    const until = (predicate: (seen: readonly ConversationEvent[]) => boolean) => new Promise<void>((resolve, reject) => {
      if (predicate(events)) { resolve(); return }
      /* The guard turns a hang into a failure that names what was seen. */
      const timer = setTimeout(() => reject(new Error(`the awaited event never arrived; seen: ${events.map(event => event.kind).join(" ")}`)), 10_000)
      waiters.push({ predicate, resolve: () => { clearTimeout(timer); resolve() } })
    })
    try {
      await options.script({ write, until, seen: events, memo: () => memo }, launch.launched)
    } finally {
      child.stdin.end()
      await Promise.race([reading, new Promise(resolve => setTimeout(resolve, 5_000))])
      child.kill()
      await child.exited
    }
    return { events, launched: launch.launched }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
