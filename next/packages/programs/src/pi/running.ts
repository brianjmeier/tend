import type { Piped } from "../../../world/src/index"
import { answerRefusal, book, notWaiting } from "../asking"
import type { AskedId, AskTaken, TakenBack, Delivered, Delivery, Interrupt, ProgramEvent, Running } from "../index"
import { attachedFileLine, FOUR_IMAGES, splitInline, withAttachmentManifest, wordsWithImages } from "../attachments"
import { lineBytes, lines } from "../lines"
import { askerOf, dialogOf, spelled, toolMark, wordsFrame, type Spelling } from "./asks"
import { commandsOf } from "../commands"
import { fieldsOf } from "../fields"
import { skillKind } from "./skills"
import { answerOf, following, STATS_COMMAND, type Answer } from "./translate"

const BUSY = ["Agent is already processing", "Cannot submit a prompt while compaction is in progress"]

const COMMAND_PREFIX = "tend-"

const STATS_PREFIX = "tend-stats-"

type Command = { readonly type: string; readonly [field: string]: unknown }

type Sent = { readonly written: Promise<boolean>; readonly answered: Promise<Answer | null> }

const COMMANDS_PREFIX = "tend-commands-"

const summaryOf = (data: unknown): string | null => {
  const said = fieldsOf(data).summary
  return typeof said === "string" && said !== "" ? said : null
}

type Worded = { readonly kind: "command"; readonly command: Command } | { readonly kind: "refused"; readonly why: string }

const wordsOf = (delivery: Delivery, type: string): Worded => {
  const split = splitInline(delivery.attachments, FOUR_IMAGES)
  if (split.kind === "refused") return split
  const images = split.images.map((image) => ({ type: "image", data: image.base64, mimeType: image.mimeType }))
  const message = withAttachmentManifest(wordsWithImages(delivery.text, images.length), split.others.map(attachedFileLine))
  return { kind: "command", command: images.length === 0 ? { type, message } : { type, message, images } }
}

const kindOf = (delivery: Delivery, busy: boolean): string => {
  if (!busy) return "prompt"
  return delivery.mode === "steer" ? "steer" : "follow_up"
}

export const runningOver = (piped: Piped, opening: readonly ProgramEvent[], handed: readonly string[], signal: AbortSignal): Running => {
  const queued: ProgramEvent[] = [...opening]
  const wakes: (() => void)[] = []
  const waiting = new Map<string, (answer: Answer | null) => void>()
  const asks = book<Spelling>()
  let tools: { readonly call: string; readonly name: string }[] = []
  let followUp: { readonly id: AskedId; readonly words: string; readonly done: (taken: AskTaken) => void } | null = null
  let written: Promise<boolean> = Promise.resolve(true)
  let ended = false
  let gone = false
  let busy = false
  let compacting = false
  let toldByAnswer = false
  let sent = 0
  let statsAsked = 0
  let listings = 0

  const wake = (): void => {
    for (const woken of wakes.splice(0)) woken()
  }

  const push = (event: ProgramEvent): void => {
    queued.push(event)
    wake()
  }

  const settle = (id: string, answer: Answer | null): void => {
    waiting.get(id)?.(answer)
    waiting.delete(id)
  }

  const send = (command: Command): Sent => {
    sent += 1
    return sendAs(`${COMMAND_PREFIX}${sent}`, command)
  }

  const sendAs = (id: string, command: Command): Sent => {
    const answered = new Promise<Answer | null>((resolve) => { waiting.set(id, resolve) })
    const bytes = lineBytes(JSON.stringify({ ...command, id }))
    written = written.then(() => piped.input.write(bytes).then(() => true, () => false))
    const wrote = written.then((ok) => {
      if (!ok) settle(id, null)
      return ok
    })
    return { written: wrote, answered }
  }

  const askStats = (): void => {
    statsAsked += 1
    void sendAs(`${STATS_PREFIX}${statsAsked}`, { type: STATS_COMMAND })
  }

  const writeLine = (line: string): Promise<boolean> => {
    const bytes = lineBytes(line)
    written = written.then(() => piped.input.write(bytes).then(() => true, () => false))
    return written
  }

  const endFollowUp = (): void => {
    const open = followUp
    followUp = null
    open?.done(notWaiting("Pi", open.id))
  }

  const takenBack = (because: TakenBack): void => {
    endFollowUp()
    for (const event of asks.backAll(because)) push(event)
  }

  const asked = (line: string): void => {
    const dialog = dialogOf(line)
    if (dialog === null) return
    const words = followUp
    if (words !== null && (dialog.method === "input" || dialog.method === "editor")) {
      followUp = null
      void writeLine(wordsFrame(dialog.asked.id, words.words)).then((ok) => words.done(ok ? { kind: "taken" } : notWaiting("Pi", words.id)))
      return
    }
    takenBack("program")
    push(asks.raise(dialog.asked, { method: dialog.method, freeform: dialog.freeform, asker: askerOf(tools) }))
  }

  const toolEnded = (line: string): void => {
    const mark = toolMark(line)
    if (mark?.kind === "started") tools = [...tools, { call: mark.call, name: mark.name }]
    if (mark?.kind !== "ended") return
    tools = tools.filter((tool) => tool.call !== mark.call)
    const closing = asks.open().filter((held) => (held.spelling.asker === null ? tools.length === 0 : held.spelling.asker === mark.call))
    for (const held of closing) for (const event of asks.back(held.asked.id, "program")) push(event)
  }

  const follow = following()

  const commandKind = skillKind(handed)

  const askCommands = (): void => {
    listings += 1
    void sendAs(`${COMMANDS_PREFIX}${listings}`, { type: "get_commands" }).answered.then((answer) => {
      const commands = answer === null || !answer.success ? null : commandsOf(fieldsOf(answer.data).commands, commandKind)
      if (commands !== null) push({ kind: "commands", commands })
    })
  }

  const heard = (line: string): void => {
    const answer = answerOf(line)
    if (answer !== null) settle(answer.id, answer)
    asked(line)
    toolEnded(line)
    for (const event of follow(line)) {
      if (event.kind === "turn-ended") {
        takenBack("turn-ended")
        tools = []
        askStats()
      }
      const over = event.kind === "context-reset" || event.kind === "compaction-failed"
      const toldAlready = over && toldByAnswer
      if (over) compacting = false
      if (over || event.kind === "compacting") toldByAnswer = false
      if (!toldAlready) push(event)
      if (event.kind === "turn-ended") askCommands()
    }
  }

  const finish = async (): Promise<void> => {
    await (async () => {
      for await (const line of lines(piped.output)) heard(line)
    })().catch(() => null)
    gone = true
    for (const id of [...waiting.keys()]) settle(id, null)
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
  askStats()
  askCommands()

  return {
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (delivery.mode === "queue") return { kind: "unsupported", mode: delivery.mode }
      if (busy && delivery.mode === "prompt") return { kind: "busy" }
      const kind = kindOf(delivery, busy)
      const worded = wordsOf(delivery, kind)
      if (worded.kind === "refused") return worded
      busy = true
      const command = send(worded.command)
      if (!(await command.written)) return { kind: "gone" }
      if (kind !== "prompt") return { kind: "taken" }
      const answer = await command.answered
      if (answer === null) return { kind: "gone" }
      if (answer.success) return { kind: "taken" }
      busy = false
      if (BUSY.some((said) => answer.error.startsWith(said))) return { kind: "busy" }
      return { kind: "refused", why: answer.error }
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
    stop: async (): Promise<Interrupt> => {
      if (gone || !busy) return { kind: "nothing-running" }
      takenBack("stopped")
      const command = send({ type: "abort" })
      if (!(await command.written)) return { kind: "refused", why: "Pi's input is closed" }
      const answer = await command.answered
      if (answer === null) return { kind: "nothing-running" }
      if (answer.success) return { kind: "accepted" }
      return { kind: "refused", why: `Pi would not abort its turn: ${answer.error}` }
    },
    compact: async (): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (busy) return { kind: "busy" }
      compacting = true
      toldByAnswer = false
      const command = send({ type: "compact" })
      if (!(await command.written)) return { kind: "gone" }
      void command.answered.then((answer) => {
        if (!compacting) return
        compacting = false
        toldByAnswer = true
        push(answer !== null && answer.success ? { kind: "context-reset", summary: summaryOf(answer.data) } : { kind: "compaction-failed" })
      })
      return { kind: "taken" }
    },
    answer: async (id, answer): Promise<AskTaken> => {
      const held = asks.held(id)
      if (held === null || gone) return notWaiting("Pi", id)
      const wrong = answerRefusal(held.asked, answer)
      if (wrong !== null) return { kind: "refused", why: wrong }
      const spoken = spelled(id, held.spelling, answer)
      if (spoken.kind === "refused") return { kind: "refused", why: spoken.why }
      asks.answered(id)
      if (spoken.kind === "spoken") return (await Promise.all(spoken.frames.map(writeLine))).every((ok) => ok) ? { kind: "taken" } : notWaiting("Pi", id)
      const second = new Promise<AskTaken>((resolve) => { followUp = { id, words: spoken.words, done: resolve } })
      if (!(await writeLine(spoken.frame))) endFollowUp()
      return second
    },
  }
}
