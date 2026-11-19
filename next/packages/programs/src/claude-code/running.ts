import type { Piped } from "../../../world/src/index"
import { answeredWith, book } from "../asking"
import type { Delivered, Interrupt, Launched, ProgramEvent, Running, TakenBack } from "../index"
import { controlOf, spelled, type Spelling } from "./asks"
import { compactFrame, interruptFrame, promptFrame } from "./frames"
import { lineBytes, lines } from "../lines"
import { commandsAnswer, commandsAsked, following, isInit, stopAnswer } from "./translate"

const STOP_PREFIX = "tend-stop-"

export const runningOver = (piped: Piped, launched: Launched, signal: AbortSignal): Running => {
  const queued: ProgramEvent[] = [{ kind: "launched", launched }]
  const wakes: (() => void)[] = []
  const stops = new Map<string, (interrupt: Interrupt) => void>()
  const asks = book<Spelling>()
  let written: Promise<boolean> = Promise.resolve(true)
  let ended = false
  let gone = false
  let busy = false
  let known = false
  let requests = 0

  const wake = (): void => {
    for (const woken of wakes.splice(0)) woken()
  }

  const push = (event: ProgramEvent): void => {
    queued.push(event)
    wake()
  }

  const settle = (request: string, interrupt: Interrupt): void => {
    stops.get(request)?.(interrupt)
    stops.delete(request)
  }

  const send = (line: string): Promise<boolean> => {
    const bytes = lineBytes(line)
    written = written.then(() => piped.input.write(bytes).then(() => true, () => false))
    return written
  }

  const follow = following()

  const takenBack = (because: TakenBack): void => {
    for (const event of asks.backAll(because)) push(event)
  }

  const controlled = (line: string): void => {
    const control = controlOf(line)
    if (control.kind === "asked") push(asks.raise(control.asked, control.spelling))
    if (control.kind === "back") for (const event of asks.back(control.id, "program")) push(event)
    if (control.kind === "refuse") void send(control.frame)
  }

  const fresh = (line: string, event: ProgramEvent): boolean => event.kind !== "commands" || !known || !isInit(line)

  const heard = (line: string): void => {
    const answer = stopAnswer(line)
    if (answer !== null) settle(answer.request, answer.interrupt)
    controlled(line)
    for (const event of [...commandsAnswer(line), ...follow(line)].filter((one) => fresh(line, one))) {
      if (event.kind === "turn-ended") takenBack("turn-ended")
      if (event.kind === "commands" && !isInit(line)) known = true
      push(event)
    }
  }

  const readAll = async (): Promise<void> => {
    for await (const line of lines(piped.output)) heard(line)
  }

  const finish = async (): Promise<void> => {
    await readAll().catch(() => null)
    gone = true
    for (const request of [...stops.keys()]) settle(request, { kind: "nothing-running" })
    takenBack("exited")
    const exit = await piped.group.wait()
    push({ kind: "exited", code: exit.kind === "code" ? exit.code : null })
    ended = true
    wake()
  }

  const end = (): void => {
    void piped.input.close().catch(() => null)
    void piped.group.kill()
  }

  if (signal.aborted) end()
  signal.addEventListener("abort", end, { once: true })
  void finish()
  void send(commandsAsked())

  return {
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (delivery.mode !== "prompt") return { kind: "unsupported", mode: delivery.mode }
      if (busy) return { kind: "busy" }
      const framed = promptFrame(delivery)
      if (framed.kind === "refused") return framed
      busy = true
      if (await send(framed.frame)) return { kind: "taken" }
      busy = false
      return { kind: "gone" }
    },
    events: async function* () {
      while (!ended || queued.length > 0) {
        const event = queued.shift()
        if (event === undefined) {
          await new Promise<void>((resolve) => { wakes.push(resolve) })
        } else {
          busy = busy && event.kind !== "turn-ended" && event.kind !== "exited"
          yield event
        }
      }
    },
    stop: (): Promise<Interrupt> => {
      if (gone || !busy) return Promise.resolve({ kind: "nothing-running" })
      takenBack("stopped")
      requests += 1
      const request = `${STOP_PREFIX}${requests}`
      const answered = new Promise<Interrupt>((resolve) => { stops.set(request, resolve) })
      void send(interruptFrame(request)).then((sent) => {
        if (!sent) settle(request, { kind: "refused", why: "Claude Code's input is closed" })
      })
      return answered
    },
    compact: async (): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (busy) return { kind: "busy" }
      busy = true
      if (await send(compactFrame())) return { kind: "taken" }
      busy = false
      return { kind: "gone" }
    },
    answer: (id, answer) => answeredWith("Claude Code", asks, id, answer, spelled, async (frames) => {
      const sent = await Promise.all(frames.map(send))
      return !gone && sent.every((one) => one)
    }),
  }
}
