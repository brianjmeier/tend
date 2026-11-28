import type { World } from "../../../../packages/world/src/index"
import type { Fetch } from "./index"

export const gitFetch = (_world: Pick<World, "processes" | "files" | "ids">, _scratch: string, _reach: () => readonly (readonly [string, string])[]): Fetch => async () => ({ kind: "refused", why: "not yet" })
