import type { PageRead, PhonePage } from "../../../../packages/protocol/src/index"

export const phonePageOf = (read: PageRead, most: number): PhonePage => ({ kind: "notCrossed", revision: read.revision, why: { kind: "scripted" } })
