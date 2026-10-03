
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ChildTransport, ConversationEvent } from "../index"

export type FakeProgramSession = {
  write(frame: unknown): void
  until(predicate: (seen: readonly ConversationEvent[]) => boolean): Promise<void>
  readonly seen: readonly ConversationEvent[]
  memo(): unknown
}

export type FakeProgramLaunch<Launched> = {
  readonly argv: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly launched: Launched
}

export const playFakeProgram = async <Launched>(options: {
  readonly prefix: string
  readonly transport: ChildTransport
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
