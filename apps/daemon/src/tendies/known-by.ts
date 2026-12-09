import { decodeWith, KNOWN_BY, knownByLines, type Published, type TendyId } from "../../../../packages/protocol/src/index"
import { sourceName } from "../../../../packages/tend/src/ids"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"

export const knownBySources = (toolkits: Iterable<Toolkit>): ReadonlySet<string> =>
  new Set([...toolkits].flatMap((toolkit) => toolkit.publishes.filter((one) => one.shape === KNOWN_BY).map((one) => sourceName(toolkit.id, one.name))))

export const knownByIn =
  (published: readonly Published[], sources: ReadonlySet<string>) =>
  (tendy: TendyId): readonly string[] =>
    published
      .filter((one) => sources.has(one.name))
      .flatMap((one) => {
        const read = decodeWith(knownByLines, one.value)
        return read.kind === "decoded" ? read.value.filter((line) => line.tendy === tendy).flatMap((line) => line.knownBy) : []
      })
