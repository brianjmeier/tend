import {
  type At,
  HOME,
  type Ask,
  type AskId,
  type Asker,
  type CodeTendy,
  type Garden,
  type GardenBoard,
  type GardenId,
  type PageBody,
  type PageId,
  type Region,
  type RegionId,
  type RoleId,
  type RoleInfo,
  type SessionId,
  type Shape,
  type Subject,
  type Thread,
  type View,
  type WorkState,
} from "../../protocol/src/index"

export type HeldGarden = { readonly garden: Garden; readonly board: GardenBoard; readonly tendy: SessionId | null }

export type Tendy = {
  readonly session: SessionId
  readonly callsign: string
  readonly role: RoleId
  readonly garden: GardenId
  readonly startedBy: SessionId | null
  readonly machine: string
  readonly state: WorkState
  readonly line: string
  readonly startedAt: At
  readonly activeAt: At
  readonly gated: boolean
  readonly board: GardenBoard
}

export type Drawn = { readonly by: Asker; readonly region: RegionId; readonly view: View }

export type DrawnPage = { readonly session: SessionId; readonly page: PageId; readonly body: PageBody }

export type Data = {
  readonly gardens: readonly HeldGarden[]
  readonly roles: readonly RoleInfo[]
  readonly tendies: readonly Tendy[]
  readonly codeTendies: readonly CodeTendy[]
  readonly asks: readonly Ask[]
  readonly drawn: readonly Drawn[]
  readonly pages: readonly DrawnPage[]
  readonly threads: readonly Thread[]
}

export const boardOf = (data: Data, subject: Subject): GardenBoard | null => {
  if (subject.kind === "home") return data.gardens.find((held) => held.garden.id === HOME)?.board ?? null
  if (subject.kind === "garden") return data.gardens.find((held) => held.garden.id === subject.garden)?.board ?? null
  if (subject.kind === "agent") return data.tendies.find((tendy) => tendy.session === subject.session)?.board ?? null
  return null
}

export type FaceState = "needs" | "working" | "idle"

export type Dot = "none" | "you" | "stall"

export type Pose = "quiet" | "attentive" | "working" | "presenting"

export type Face = { readonly state: FaceState; readonly dot: Dot; readonly pose: Pose; readonly word: string }

const MINUTE_MS = 60_000

const span = (ms: number): string => {
  const minutes = Math.floor(ms / MINUTE_MS)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`
}

const quiet = (word: string): Face => ({ state: "idle", dot: "none", pose: "quiet", word })

const presenting = (word: string): Face => ({ state: "idle", dot: "none", pose: "presenting", word })

export const faceOf = (state: WorkState): Face => {
  switch (state.kind) {
    case "working":
      return { state: "working", dot: "none", pose: "working", word: "working" }
    case "waitingOnYou":
      return { state: "needs", dot: "you", pose: "attentive", word: "needs you" }
    case "stalled":
      return { state: "idle", dot: "stall", pose: "quiet", word: `silent ${span(state.silentFor)}` }
    case "done":
      return presenting(state.handedTo === null ? "done" : `handed to ${state.handedTo}`)
    case "waits":
      return quiet(`waits for ${state.forStep}`)
    case "idle":
      return quiet("idle")
    case "stoppedByDaemon":
      return quiet("interrupted by a restart")
  }
}

export type Palette = "role-1" | "role-2" | "role-3" | "role-4" | "role-5" | "role-6" | "home"

const ROLE_PALETTES: readonly Palette[] = ["role-1", "role-2", "role-3", "role-4", "role-5", "role-6"]

export const paletteOf = (role: RoleInfo): Palette => ROLE_PALETTES[(role.slot + ROLE_PALETTES.length - 1) % ROLE_PALETTES.length]!

export type Choice = { readonly value: string; readonly label: string }

export type LineTone = "plain" | "ok" | "warn"

export type Layout = { readonly kind: "locked" } | { readonly kind: "changes"; readonly count: number }

export type TendyHeaderView = {
  readonly garden: GardenId
  readonly name: string
  readonly palette: Palette
  readonly role: string | null
  readonly facts: readonly string[]
  readonly said: string
}

export type Lettered = { readonly key: string; readonly label: string }

export type LetteredOption = Lettered & { readonly act: Act }

export type AskWho = { readonly id: string; readonly name: string; readonly role: string; readonly palette: Palette; readonly garden: string }

export type AskView = {
  readonly key: string
  readonly who: AskWho
  readonly at: string
  readonly question: string
  readonly questions: number
  readonly options: readonly LetteredOption[]
  readonly open: Act
}

export type Trouble = { readonly role: string; readonly words: string }

export type AsksView = { readonly asks: readonly AskView[]; readonly troubles: readonly Trouble[] }

export type Moves = { readonly role: RoleId; readonly roles: readonly Choice[]; readonly parent: GardenId; readonly parents: readonly Choice[] }

export type TendyRowView = {
  readonly id: SessionId
  readonly name: string
  readonly role: string
  readonly palette: Palette
  readonly place: string
  readonly line: string
  readonly age: string
  readonly state: FaceState
  readonly machine: string | null
  readonly moves: Moves
  readonly started: readonly TendyRowView[]
}

export type TendiesView = { readonly tendies: readonly TendyRowView[] }

export type RunningItem = { readonly name: string; readonly line: string; readonly tone: LineTone }

export type RunningView = { readonly items: readonly RunningItem[] }

export type ListItem = { readonly id: string; readonly title: string; readonly end: string; readonly word: string | null; readonly tone: LineTone }

export type ListView = { readonly from: string; readonly items: readonly ListItem[] }

export type DrawingView = { readonly by: string; readonly view: View }

export type SurfaceView = { readonly tendy: SessionId }

export type ConversationView = SurfaceView & { readonly started: readonly TendyRowView[] }

export type CanvasView = SurfaceView

export type ShapeViews = {
  readonly tendy: TendyHeaderView
  readonly asks: AsksView
  readonly tendies: TendiesView
  readonly list: ListView
  readonly running: RunningView
  readonly drawing: DrawingView
  readonly conversation: ConversationView
  readonly canvas: CanvasView
}

export type SourceView = { readonly [S in Shape]: { readonly shape: S; readonly view: ShapeViews[S] } }[Shape]

export type Talk = { readonly kind: "tendy"; readonly tendy: SessionId } | { readonly kind: "choose"; readonly tendies: readonly Choice[] }

export type FloatingTendy = {
  readonly name: string
  readonly palette: Palette
  readonly role: string | null
  readonly facts: readonly string[]
  readonly bubble: string | null
  readonly talk: Talk | null
  readonly canSpawn: boolean
}

export type ProposalView = { readonly id: string; readonly change: "add" | "move" | "remove"; readonly by: string }

export type BoardRegion = { readonly region: Region; readonly view: SourceView | null; readonly proposals: readonly ProposalView[] }

export type Board = {
  readonly garden: GardenId
  readonly id: string
  readonly regions: readonly BoardRegion[]
  readonly layout: Layout
  readonly tendy: FloatingTendy
}

export type Act =
  | { readonly kind: "open"; readonly subject: Subject }
  | { readonly kind: "close"; readonly subject: Subject }
  | { readonly kind: "answer"; readonly ask: AskId; readonly value: string }
  | { readonly kind: "rename"; readonly tendy: SessionId }
  | { readonly kind: "move"; readonly tendy: SessionId; readonly role: RoleId }
  | { readonly kind: "adopt"; readonly tendy: SessionId; readonly parent: GardenId }
  | { readonly kind: "restart"; readonly tendy: SessionId }
  | { readonly kind: "archive"; readonly tendy: SessionId }
  | { readonly kind: "spawn"; readonly garden: GardenId }
  | { readonly kind: "jump"; readonly garden: GardenId }
  | { readonly kind: "home-tendy"; readonly tendy: SessionId }
  | { readonly kind: "drop"; readonly garden: GardenId; readonly proposal: string }
  | { readonly kind: "discard"; readonly garden: GardenId }
  | { readonly kind: "lock"; readonly garden: GardenId }

export type Acts = (act: Act) => Promise<void> | void

export type FillBoard = (subject: Subject, board: GardenBoard, data: Data, now: number) => Board
