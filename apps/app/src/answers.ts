import { isRefused, isWaits, type Call, type Called, type Refused, type Waits } from "../../../packages/client/src/index"
import { REPOSITORY } from "../../../packages/protocol/src/index"
import { openFieldsOf, type OpenFields, type PressShown } from "../../../packages/view/src/index"
import type { Answer } from "../../../packages/protocol/src/index"
import { unreadWords, type Answering, type CommentAnswer, type PressAnswer, type RepositoryAnswer, type TellAnswer } from "./descriptions/acts"
import { folderAnswerOf } from "./kit/folder-picker"
import { outcomeOf } from "./outcome"

const pressAnswerOf = (called: Called<"boards.press">): PressAnswer => {
  if (isRefused(called)) return { kind: "refused", words: called.why }
  if (isWaits(called)) return { kind: "refused", words: `It waits until ${called.machine} can be reached, and did not run.` }
  if (called.kind === "refused") return { kind: "refused", words: called.refusal.why }
  if (called.kind === "queued") return { kind: "waits", waitsFor: called.condition.waitsFor }
  return { kind: "ran" }
}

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

const repositoryAnswerOf = (called: Answer | Refused | Waits): RepositoryAnswer => {
  if (isWaits(called)) return { kind: "waits", machine: called.machine }
  const outcome = outcomeOf(called)
  if (outcome.kind === "refused") return { kind: "refused", why: outcome.why }
  if (outcome.kind !== "answer") return { kind: "queued", waitsFor: outcome.waitsFor }
  if (outcome.answer.kind === "refused") return { kind: "refused", why: outcome.answer.refusal.why }
  if (outcome.answer.kind === "queued") return { kind: "queued", waitsFor: outcome.answer.condition.waitsFor }
  return { kind: "set" }
}

const commentAnswerOf = <A>(called: A | Refused | Waits): CommentAnswer => {
  const outcome = outcomeOf(called)
  return outcome.kind === "refused" ? { kind: "refused", why: outcome.why } : { kind: "done" }
}

export const answersOn = (call: Call): Answering => ({
  pressBoard: ({ on, press, input }) => call("boards.press", { board: on.board, region: on.region, at: press.at, label: press.label, tool: press.tool, input }).then(pressAnswerOf),
  readFields: ({ on, press }) => call("boards.fields", { board: on.board, tool: press.tool }).then((read) => fieldsOf(press, read)),
  tellBoard: ({ on, words }) => call("boards.tell", { board: on.board, region: on.region, words }).then((called) => tellAnswerOf(called, words)),
  setRepository: ({ garden, value }) => call("settings.write", { tendy: garden, id: REPOSITORY, path: [], value }).then(repositoryAnswerOf),
  browseFolders: ({ garden, at }) => call("folders.list", { on: { kind: "garden", garden }, at }).then((called) => folderAnswerOf(at, called)),
  replyComment: ({ thread, body }) => call("comments.reply", { thread, body }).then(commentAnswerOf),
  resolveComment: ({ thread, resolved }) => call("comments.resolve", { thread, resolved }).then(commentAnswerOf),
})
