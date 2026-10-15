import type { Plate, Press, Row } from "./view"
import { PRIORITIES } from "./sources/contract"

export const PLATES: Plate[] = ["now", "next", "later", "notNow"]
export const PLATE_LABEL: Readonly<Record<Plate, string>> = { now: "Now", next: "Next", later: "Later", notNow: "Not now" }
export const PRESS_LABEL: Readonly<Record<NonNullable<Press>, string>> = { spec: "Spec", start: "Start", open: "Open", answer: "Answer", post: "Post", stop: "Stop", unmute: "Unmute", retry: "Retry", retrySpec: "Retry" }

const band = (row: Row) => PRIORITIES.indexOf(row.priority)
const isInReview = (row: Row) => row.status === "inReview"
const nowOrder = (a: Row, b: Row) => Number(isInReview(b)) - Number(isInReview(a)) || band(a) - band(b) || b.ageHours - a.ageHours
const plateOrder = (a: Row, b: Row) => band(a) - band(b) || b.ageHours - a.ageHours
export const PLATE_ORDER: Readonly<Record<Plate, (a: Row, b: Row) => number>> = { now: nowOrder, next: plateOrder, later: plateOrder, notNow: plateOrder }

export const perPlate = <T>(of: (plate: Plate) => T) => Object.fromEntries(PLATES.map((plate) => [plate, of(plate)])) as Record<Plate, T>
