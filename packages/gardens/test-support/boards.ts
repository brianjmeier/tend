import type { TendBoardSnapshot } from "../../protocol/src/client"
import { lockedBoard, type GardenBoard } from "../../protocol/src/garden-board"
import type { HomeTendy } from "../../protocol/src/garden-tree"
import { STARTER_BOARDS } from "../../protocol/src/garden-starter-boards"
import { boardsOf, gardenOf, type Garden } from "../src/snapshot-boards"
import type { Board, Tab } from "../src/views"
import { asking, idle, role, snapshotOf, tendy, working, WORLD_NOW, type Conversation, type Role } from "./world"

const ROLES: readonly Role[] = [
  role("leads", "Leads", { childRoles: ["workers", "planners"], agent: "pi", frame: null }),
  role("workers", "Workers", { childRoles: ["planners"], agent: "pi", frame: null }),
  role("planners", "Planners", { childRoles: [], agent: "pi", frame: null }),
  role("pantry", "Pantry", { childRoles: [], agent: null, frame: { kind: "loop-failing", detail: "disk 94%" } }),
]

const CAP = asking("Cap per endpoint, or per plan?", [["endpoint", "Per endpoint"], ["plan", "Per plan"]], "request-cap")

type Seed = readonly [id: string, name: string, role: string, parent: string | null, conversation: Conversation, minutes: number]

const SEEDS: readonly Seed[] = [
  ["billing", "Billing rewrite", "leads", null, idle("2 of 6 shipped"), 20],
  ["tidal-wren", "tidal-wren", "workers", "billing", CAP, 41],
  ["quiet-heron", "quiet-heron", "workers", "billing", idle("Waiting on one Tendy it started."), 120],
  ["calm-moth", "calm-moth", "planners", "quiet-heron", working("Listing the rounding cases."), 14],
  ["dusk-otter", "dusk-otter", "workers", "billing", idle("Done for today."), 300],
  ["pairing", "Phone pairing", "leads", null, idle("1 of 4 shipped"), 50],
]

export type Scene = {
  readonly home: GardenBoard
  readonly homeTendy: HomeTendy
  readonly boards: Readonly<Record<string, GardenBoard>>
  readonly names: Readonly<Record<string, string>>
  readonly gone: readonly string[]
}

export const STARTER_SCENE: Scene = { home: lockedBoard(STARTER_BOARDS.home), homeTendy: { kind: "none" }, boards: {}, names: {}, gone: [] }

export const sceneOf = ({ home, homeTendy, boards, names, gone }: Scene): TendBoardSnapshot =>
  snapshotOf({
    revision: 1,
    roles: ROLES,
    tendies: SEEDS.filter(([id]) => !gone.includes(id)).map(([id, name, held, parent, conversation, minutes]) =>
      tendy(id, { name: names[id] ?? name, role: held, parent, conversation, board: boards[id] ?? lockedBoard(STARTER_BOARDS.garden), machine: "local", minutes }),
    ),
    home,
    homeTendy,
    pins: [],
  })

export const gardenIn = (snapshot: TendBoardSnapshot): Garden => {
  const garden = gardenOf(snapshot)
  if (garden === null) throw new Error("The snapshot carries no gardens.")
  return garden
}

export const boardIn = (scene: Scene, tab: Tab): Board => {
  const board = boardsOf(gardenIn(sceneOf(scene)), WORLD_NOW)(tab)
  if (board === null) throw new Error("The scene draws no board for that tab.")
  return board
}
