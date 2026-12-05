import { regionOf, regionWords, shownRegions, type Answer, type BoardChanged, type Proposal, type Region, type TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { Boards } from "../boards/index"
import type { Choice, Source } from "./index"

export type Garden = { readonly id: TendyId; readonly name: string }

export const WENT_WITH_EARLIER = (region: string): string => `The change to “${region}” applies only after the proposals waiting before it, and one of those was dropped, so it went with it.`

const quoted = (names: readonly string[]): string => {
  const each = names.map((name) => `“${name}”`)
  return each.length < 2 ? each.join("") : `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`
}

const answerOf = (changed: BoardChanged, proposal: string): Answer => (changed.kind === "changed" ? done("proposal", proposal) : refused("invalid", changed.reasons.join(" ")))

const said = (proposal: Proposal, garden: string, name: string, named: (id: string) => string): Pick<Choice, "question" | "yes" | "no"> => {
  const edit = proposal.edit
  if (edit.kind === "add")
    return {
      question: `Add “${name}” to ${garden}'s board?\nThe board draws it as it would stand.`,
      yes: { label: "Keep", consequence: `“${name}” stays on the board.` },
      no: { label: "Drop", consequence: `“${name}” goes from the board.` },
    }
  if (edit.kind === "move")
    return {
      question: [`Move “${name}” on ${garden}'s board?`, "The board draws it where it would stand.", ...(edit.displaced.length === 0 ? [] : [`It moves ${quoted(edit.displaced.map((one) => named(one.region)))} down.`])].join("\n"),
      yes: { label: "Keep", consequence: `“${name}” stays where it is drawn.` },
      no: { label: "Drop", consequence: `“${name}” goes back where it was.` },
    }
  return {
    question: `Remove “${name}” from ${garden}'s board?`,
    yes: { label: "Keep", consequence: `“${name}” goes from the board.` },
    no: { label: "Drop", consequence: `“${name}” stays.` },
  }
}

export const regionsProposed =
  (layouts: Pick<Boards, "kept" | "keep" | "drop">, gardens: () => readonly Garden[]): Source =>
  async (tendy) =>
    gardens().flatMap((garden) => {
      const board = layouts.kept(garden.id)
      if (board === null) return []
      const regions: readonly Region[] = shownRegions(board)
      const named = (id: string): string => {
        const found = regions.find((one) => one.id === id)
        return found === undefined ? id : regionWords(found)
      }
      const subject = { kind: "tendy", tendy: garden.id } as const
      const waits = (id: string): boolean => layouts.kept(garden.id)?.proposals.some((one) => one.id === id) ?? false
      return board.proposals
        .filter((proposal) => proposal.by.kind === "tendy" && proposal.by.tendy === tendy)
        .map((proposal): Choice => {
          const name = proposal.edit.kind === "add" ? regionWords(proposal.edit.region) : named(regionOf(proposal.edit))
          return {
            ...said(proposal, garden.name, name, named),
            decide: async (yes) => {
              if (waits(proposal.id)) return answerOf(yes ? await layouts.keep(subject, proposal.id) : await layouts.drop(subject, proposal.id), proposal.id)
              return yes ? refused("invalid", WENT_WITH_EARLIER(name)) : done("proposal", proposal.id)
            },
          }
        })
    })
