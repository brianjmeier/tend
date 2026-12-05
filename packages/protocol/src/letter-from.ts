import { ABOUT_NOTHING, type MailAbout } from "./comments"
import { union } from "./decode"
import type { Hand } from "./answer"
import { PageId, RegionId, TendyId } from "./ids"

export type LetterFrom =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "tend" }
  | { readonly kind: "comments" }
  | { readonly kind: "reply" }
  | { readonly kind: "page"; readonly page: PageId; readonly region: RegionId }

export const letterFromCodec = union<LetterFrom>({ person: {}, tendy: { tendy: TendyId }, tend: {}, comments: {}, reply: {}, page: { page: PageId, region: RegionId } })

export type Naming = { readonly person: string; readonly tendy: (tendy: TendyId) => string }

export const aboutKept = (from: Hand, about: MailAbout): MailAbout => (from.kind === "tend" || about.kind === "fyi" ? about : ABOUT_NOTHING)

export const letterFrom = (from: Hand, about: MailAbout): LetterFrom => {
  const kept = aboutKept(from, about)
  if (kept.kind === "nothing" || kept.kind === "fyi" || kept.kind === "answer") return from
  if (kept.kind === "page") return { kind: "page", page: kept.page, region: kept.region }
  return { kind: kept.kind }
}

export const letterFromWords = (from: LetterFrom, naming: Naming): string => {
  switch (from.kind) {
    case "person":
      return naming.person
    case "tendy":
      return naming.tendy(from.tendy)
    case "tend":
      return "Tend"
    case "comments":
      return "Tend, with comments on a page"
    case "reply":
      return "Tend, with a reply on a comment"
    case "page":
      return `the script of the page "${from.page}" in ${from.region}`
  }
}
