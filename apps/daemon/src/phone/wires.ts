import type { Served } from "../../../../packages/world/src/index"
import { MARK_0_1_77, preBoardWire, preCodecsWire, preNotesWire, preQuietWire, preSkipWire, preSnoozeWire, preStallWire, preSwitchWire, PROVEN_ON, WIRE_0_1_76 } from "./wire-0-1-76"

export type PhoneWire = { served(path: string, served: Served): Served }

export const BEFORE_PUSH = "n6jqaehej3aug"

export const BEFORE_MEDIA = "enliaz2yywdp6"

const BEFORE_BOARD = "t44dgbbybswtk"

export const BEFORE_SKIPS = "s2nkxhvxy2ckw"

export const BEFORE_PICKER = "kirhyd4acn2pa"

export const BEFORE_SWITCHES = "qa5v5jqls4bee"

export const BEFORE_STALLS = "ktgluz45dh4p4"

export const BEFORE_NOTES = "m67cherbcrvye"

export const BEFORE_QUIET = "wsrdwdiqkgui2"

export const BEFORE_CODECS = "tdnup7yhc6tka"

const BEFORE_SNOOZES = [MARK_0_1_77, "5safrvgzu66na", "xpzxd3suzlxtm"] as const

export const PRIOR_MARKS = [...BEFORE_SNOOZES, BEFORE_PUSH, BEFORE_MEDIA, BEFORE_BOARD, BEFORE_SKIPS, BEFORE_PICKER, BEFORE_SWITCHES, BEFORE_STALLS, BEFORE_NOTES, BEFORE_QUIET, BEFORE_CODECS] as const

export type PriorMark = (typeof PRIOR_MARKS)[number]

export const isPriorMark = (mark: string): mark is PriorMark => (PRIOR_MARKS as readonly string[]).includes(mark)

export const PICKING_MARKS: readonly string[] = [BEFORE_SWITCHES, BEFORE_STALLS, BEFORE_NOTES, BEFORE_QUIET, BEFORE_CODECS]

const priorOn = (mark: PriorMark): PhoneWire => {
  if (mark === BEFORE_CODECS) return preCodecsWire(mark)
  if (mark === BEFORE_QUIET) return preQuietWire(mark)
  if (mark === BEFORE_NOTES) return preNotesWire(mark)
  if (mark === BEFORE_STALLS) return preStallWire(mark)
  if (mark === BEFORE_SWITCHES || mark === BEFORE_PICKER) return preSwitchWire(mark)
  if (mark === BEFORE_SKIPS) return preSkipWire(mark)
  if (BEFORE_SNOOZES.some((earlier) => earlier === mark)) return preSnoozeWire(mark)
  return preBoardWire(mark)
}

export type PhoneWires = { prior(mark: PriorMark): PhoneWire; readonly asked: PhoneWire; readonly unasked: PhoneWire }

const THIS_WIRE: PhoneWire = { served: (_path, served) => served }

export const phoneWires = (current: string): PhoneWires => ({
  prior: (mark) => (current === PROVEN_ON ? priorOn(mark) : THIS_WIRE),
  asked: THIS_WIRE,
  unasked: current === PROVEN_ON ? WIRE_0_1_76 : THIS_WIRE,
})
