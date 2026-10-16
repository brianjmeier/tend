import { isBelowFloor } from "../../packages/protocol/src/build-version"

export const WIRE_VOCABULARY_PATH = "packages/protocol/src/wire-vocabulary.ts"

const DECLARED = /^export const TEND_CUTOVER_FLOOR = "([^"]+)"/m

export type FloorSources = Readonly<{ vocabulary: string; version: string }>

export const cutoverFloorRefusal = ({ vocabulary, version }: FloorSources): string | undefined => {
  const floor = DECLARED.exec(vocabulary)?.[1]
  if (floor === undefined) return `${WIRE_VOCABULARY_PATH} declares no TEND_CUTOVER_FLOOR`
  if (isBelowFloor(version, floor)) return `TEND_CUTOVER_FLOOR is ${floor}, above the release ${version} itself; lower it to a version this release reaches`
  return undefined
}

export const cutoverFloorRefusalAt = async (read: (path: string) => Promise<string | undefined>, version: string): Promise<string | undefined> =>
  cutoverFloorRefusal({ vocabulary: await read(WIRE_VOCABULARY_PATH) ?? "", version })
