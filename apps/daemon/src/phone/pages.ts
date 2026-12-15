import type { PageRead, PhonePage } from "../../../../packages/protocol/src/index"
import { htmlTitleOf } from "../../../../packages/view/src/page-title"

export const phonePageOf = ({ revision, body }: PageRead): PhonePage => (body.kind === "scripted" ? { kind: "notCrossed", revision, title: htmlTitleOf(body.html) } : { kind: "crossed", revision, body })
