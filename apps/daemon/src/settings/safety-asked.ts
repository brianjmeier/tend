import type { Files } from "../../../../packages/world/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import type { Settings } from "./index"
import { GATE_SAFETY } from "./tend"

export const SAFETY_ASKED_MARK = "safety-asked-in-first-run"

const MARK_WORDS = "Safety is asked in Home's first run, and a Home that ran before kept reviewing each call\n"

export const keptReviewing = async (files: Files, under: string, home: TendyId | null, settings: Pick<Settings, "read" | "write">): Promise<string | null> => {
  const mark = `${under}/${SAFETY_ASKED_MARK}`
  if ((await files.kind(mark)).kind !== "missing") return null
  const unwritten = home !== null && (settings.read(home, GATE_SAFETY)?.chosen ?? null) === null
  const answer = unwritten ? await settings.write({ kind: "home" }, GATE_SAFETY, [], "reviewing") : null
  if (answer !== null && answer.kind === "refused") return answer.refusal.why
  await files.writePrivate(mark, new TextEncoder().encode(MARK_WORDS))
  return null
}
