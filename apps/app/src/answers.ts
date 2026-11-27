import { isRefused, isWaits, type Call, type Called } from "../../../packages/client/src/index"
import { REPOSITORY } from "../../../packages/protocol/src/index"
import { openFieldsOf, type OpenFields, type PressShown } from "../../../packages/view/src/index"
import type { Answering, PressAnswer, TellAnswer } from "./descriptions/acts"
import { toldOf } from "./outcome"

const pressAnswerOf = (called: Called<"boards.press">): PressAnswer => {
  if (isRefused(called)) return { kind: "refused", words: called.why }
  if (isWaits(called)) return { kind: "refused", words: `It waits until ${called.machine} can be reached, and did not run.` }
  if (called.kind === "refused") return { kind: "refused", words: called.refusal.why }
  if (called.kind === "queued") return { kind: "waits", waitsFor: called.condition.waitsFor }
  return { kind: "ran" }
}

const unreadWords = (tool: string, why: string): string => `The daemon that hosts this board could not say what ${tool}'s fields take, so this press cannot be filled in: ${why}`

const fieldsOf = (press: PressShown, read: Called<"boards.fields">): OpenFields => {
  if (isRefused(read)) return { kind: "unread", words: unreadWords(press.tool, read.why) }
  if (isWaits(read)) return { kind: "unread", words: unreadWords(press.tool, `it waits until ${read.machine} can be reached`) }
  return openFieldsOf(press, read)
}

const tellAnswerOf = (called: Called<"boards.tell">, words: string): TellAnswer => {
  if (isRefused(called)) return { kind: "refused", why: called.why }
  if (isWaits(called)) return { kind: "refused", why: `It waits until ${called.machine} can be reached, and was not sent.` }
  if (called.kind === "refused") return { kind: "refused", why: called.refusal.why }
  if (called.kind === "queued") return { kind: "waiting", words, waitsFor: called.condition.waitsFor }
  return { kind: "sent", words }
}

export const answersOn = (call: Call): Answering => ({
  pressBoard: ({ on, press, input }) => call("boards.press", { board: on.board, region: on.region, at: press.at, label: press.label, tool: press.tool, input }).then(pressAnswerOf),
  readFields: ({ on, press }) => call("boards.fields", { board: on.board, tool: press.tool }).then((read) => fieldsOf(press, read)),
  tellBoard: ({ on, words }) => call("boards.tell", { board: on.board, region: on.region, words }).then((called) => tellAnswerOf(called, words)),
  setRepository: ({ garden, value }) => call("settings.write", { tendy: garden, id: REPOSITORY, path: [], value }).then((called) => toldOf(called, "The repository")),
  browseFolders: ({ garden, at }) => call("folders.list", { on: { kind: "garden", garden }, at }),
})
