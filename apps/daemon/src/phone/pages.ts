import type { PageRead, PhonePage } from "../../../../packages/protocol/src/index"

const encoder = new TextEncoder()

export const phonePageOf = (read: PageRead, most: number): PhonePage => {
  const { revision, body } = read
  if (body.kind === "scripted") return { kind: "notCrossed", revision, why: { kind: "scripted" } }
  const bytes = encoder.encode(JSON.stringify(body)).byteLength
  return bytes > most ? { kind: "notCrossed", revision, why: { kind: "tooLarge", bytes, most } } : { kind: "crossed", revision, body }
}
