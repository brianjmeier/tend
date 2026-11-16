import type { Answer, RoleId } from "../../protocol/src/index"
import { refused } from "./answers"
import type { CallName, ListenerId } from "./ids"

declare const REPORT: unique symbol

export type Report = string & { readonly [REPORT]: true }

export const REPORT_CHARS = 2000

export const report = (words: string): Report => [...words].slice(0, REPORT_CHARS).join("") as Report

export type Work = { readonly title: string; readonly brief: string; readonly report: Report | null }

const WORD = /[A-Za-z0-9.:_-]+/g

export const briefNames = (brief: string, call: string): boolean => {
  if (brief.includes(`\`${call}\``)) return true
  if (/^[a-z]+$/.test(call)) return false
  return (brief.match(WORD) ?? []).some((word) => word.replace(/[.:_-]+$/, "") === call)
}

export const briefRefusal = (calls: readonly CallName[], picked: readonly CallName[], to: RoleId, brief: string): Answer | null => {
  const foreign = calls.filter((call) => !picked.includes(call) && briefNames(brief, call))
  if (foreign.length === 0) return null
  return refused("invalid", `the brief names ${foreign.map((call) => `\`${call}\``).join(", ")}, which ${to} does not pick`)
}

export type ListenerSource = { readonly id: ListenerId; readonly every: number; readonly when: string; readonly then: string }
