import { isRecord, list, struct, text, type Json, type ListControl, type SettingDeclaration, type Tend } from "tend"

export const REVIEWERS = "pr.reviewers"

export const REVIEWERS_LABEL = "Who is asked to review"

export const LISTED_SOURCE = "the person's list of reviewers"

export const ANYONE_ELSE = "anyone else needs the person's own press or words, so ask the person only when this pull request really needs someone outside the list"

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\/[A-Za-z0-9._-]+)?$/

const LIST: ListControl = {
  kind: "list",
  titledBy: "login",
  shows: [],
  starts: { login: "" },
  fields: [{ path: ["login"], label: "GitHub login, or org/team for a team", control: { kind: "text", trims: true }, when: null }],
}

const loginOf = (item: Json): string | null => (isRecord(item) && typeof item["login"] === "string" ? item["login"] : null)

const reviewersRefusal = (value: Json): string | null => {
  if (!Array.isArray(value)) return "the reviewers are a list of GitHub logins"
  const wrong = value.find((item: Json) => !LOGIN.test(loginOf(item) ?? ""))
  return wrong === undefined ? null : `${JSON.stringify(loginOf(wrong) ?? wrong)} is not a GitHub login, nor org/team for a team`
}

export const REVIEWERS_SETTING: SettingDeclaration = { id: REVIEWERS, label: REVIEWERS_LABEL, default: [], control: LIST, refuses: reviewersRefusal }

export const reviewerOf = (asked: string): string => asked.trim().replace(/^@/, "")

export const sameReviewer = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase()

export type Listed = { readonly kind: "listed"; readonly logins: readonly string[] } | { readonly kind: "unread"; readonly why: string }

export const listedReviewers = (tend: Pick<Tend, "setting">): Listed => {
  const read = tend.setting(REVIEWERS, list(struct<{ readonly login: string }>({ login: text })))
  return read.kind === "value" ? { kind: "listed", logins: read.value.map((one) => reviewerOf(one.login)) } : { kind: "unread", why: read.refusal.why }
}

export const together = (logins: readonly string[]): string => (logins.length < 2 ? logins.join("") : `${logins.slice(0, -1).join(", ")} and ${logins.at(-1)!}`)
