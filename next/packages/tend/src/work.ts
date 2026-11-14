import type { ListenerId } from "./ids"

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

export type ListenerSource = { readonly id: ListenerId; readonly every: number; readonly when: string; readonly then: string }
