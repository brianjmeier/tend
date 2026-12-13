import { list, struct, text, type Json } from "tend"

import type { Facts } from "./intake"

export type Authors = { readonly listed: readonly string[]; readonly seen: readonly string[] }

export const authors = struct<Authors>({ listed: list(text), seen: list(text) })

export const NO_AUTHORS: Authors = { listed: [], seen: [] }

export const authorsKey = (lookout: string): string => `${lookout}/authors`.toLowerCase()

export const sameLogin = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase()

export const isListed = (record: Authors, login: string): boolean => record.listed.some((one) => sameLogin(one, login))

export const withSeen = (record: Authors, logins: readonly string[]): Authors => ({ ...record, seen: [...record.seen, ...logins.filter((login, at) => !record.seen.some((one) => sameLogin(one, login)) && logins.findIndex((other) => sameLogin(other, login)) === at)].sort() })

export const GROUPS = { listed: "On your list", others: "Others here" } as const

const openWords = (count: number): string => {
  if (count === 0) return "No pull request open now"
  return count === 1 ? "1 pull request open now" : `${count} pull requests open now`
}

const rowOf = (record: Authors, open: readonly Facts[], login: string): Json => {
  const on = isListed(record, login)
  return {
    id: "",
    title: login,
    end: openWords(open.filter((one) => sameLogin(one.author.login, login)).length),
    word: null,
    tone: "plain",
    press: on ? { label: `Take ${login} off`, tool: "reviewers.removeAuthor", input: { author: login }, open: [], glyph: "off" } : { label: `Add ${login}`, tool: "reviewers.addAuthor", input: { author: login }, open: [], glyph: "on" },
    also: null,
    address: null,
    opens: null,
    asks: on
      ? { question: `Take ${login} off the list?`, says: "Their approvals post by themselves again, unless a Reviewer holds one." }
      : { question: `Give ${login} the closer look?`, says: "Every approval of their pull requests waits for you, and their Reviewers read each against its ticket and for security more strictly." },
    group: on ? GROUPS.listed : GROUPS.others,
    tags: [],
    progress: null,
  }
}

export const authorsBoard = (record: Authors, open: readonly Facts[]): Json => ({
  from: "Closer look",
  groups: [
    { name: GROUPS.listed, waits: false },
    { name: GROUPS.others, waits: false },
  ],
  items: record.seen.map((login) => rowOf(record, open, login)),
})
