import { isBelowFloor } from "../../packages/protocol/src/build-version"

export const WIRE_VOCABULARY_PATH = "packages/protocol/src/wire-vocabulary.ts"
export const RUST_FLOOR_ANCHOR_PATH = "native/tend-shell/src/desktop/wire_vocabulary.rs"

const DECLARED = /^export const TEND_CUTOVER_FLOOR = "([^"]+)"/m
const PINNED = /tend_cutover_floor\(\), "([^"]+)"\)/

export type FloorSources = Readonly<{ vocabulary: string; anchor: string; version: string }>

export const cutoverFloorRefusal = ({ vocabulary, anchor, version }: FloorSources): string | undefined => {
  const floor = DECLARED.exec(vocabulary)?.[1]
  if (floor === undefined) return `${WIRE_VOCABULARY_PATH} declares no TEND_CUTOVER_FLOOR`
  const pinned = PINNED.exec(anchor)?.[1]
  if (pinned === undefined) return `${RUST_FLOOR_ANCHOR_PATH} pins no tend_cutover_floor()`
  if (pinned !== floor) return `TEND_CUTOVER_FLOOR is ${floor} but the Rust anchor tend_cutover_floor() in ${RUST_FLOOR_ANCHOR_PATH} pins ${pinned}; set the anchor to the floor`
  if (isBelowFloor(version, floor)) return `TEND_CUTOVER_FLOOR is ${floor}, above the release ${version} itself; lower it to a version this release reaches`
  return undefined
}

export const cutoverFloorRefusalAt = async (read: (path: string) => Promise<string | undefined>, version: string): Promise<string | undefined> => {
  const [vocabulary, anchor] = await Promise.all([read(WIRE_VOCABULARY_PATH), read(RUST_FLOOR_ANCHOR_PATH)])
  return cutoverFloorRefusal({ vocabulary: vocabulary ?? "", anchor: anchor ?? "", version })
}
