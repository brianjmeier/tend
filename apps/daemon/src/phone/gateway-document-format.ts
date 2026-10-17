import { isDeepStrictEqual } from "node:util"

import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export const encodeGatewayDocument = (document: object): string => `${JSON.stringify(document, null, 2)}\n`

const PROJECTION_KEYS = ["enabled", "port", "devices", "grantRevision"] as const

export type PublishedMachineGateway =
  | Readonly<{ kind: "unsealed" }>
  | Readonly<{ kind: "sealed"; seal: unknown }>
  | Readonly<{ kind: "refused" }>

const parse = (text: string): unknown => {
  try { return JSON.parse(text) } catch { return undefined }
}

export const publishedMachineGateway = (published: string, projection: string): PublishedMachineGateway => {
  const standing = parse(published), expected = parse(projection)
  if (!isRecord(standing) || !isRecord(expected) || !hasExactKeys(expected, PROJECTION_KEYS)) return { kind: "refused" }
  const sealed = hasExactKeys(standing, [...PROJECTION_KEYS, "seal"])
  if (!sealed && !hasExactKeys(standing, PROJECTION_KEYS)) return { kind: "refused" }
  const { seal, ...publicFields } = standing
  if (!isDeepStrictEqual(publicFields, expected)) return { kind: "refused" }
  return sealed ? { kind: "sealed", seal } : { kind: "unsealed" }
}
