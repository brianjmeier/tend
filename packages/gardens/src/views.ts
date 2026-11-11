import type { DotState } from "../../kit/src/primitives"
import type { Shape, Template } from "./template"

export type Palette = "station-1" | "station-2" | "station-3" | "station-4" | "station-5" | "station-6" | "home"

export type Scarf = { readonly label: string; readonly palette: Palette }

export type Tone = "plain" | "ok" | "warn"

export type Choice = { readonly value: string; readonly label: string }

export type StateView = { readonly state: DotState; readonly word: string }

export type Said = { readonly kind: "list"; readonly items: readonly string[] } | { readonly kind: "line"; readonly text: string }

export type Layout = { readonly kind: "locked" } | { readonly kind: "changes"; readonly count: number }

export type TendyHeaderView = {
  readonly garden: string
  readonly name: string
  readonly palette: Palette
  readonly role: string | null
  readonly facts: readonly string[]
  readonly said: Said
  readonly layout: Layout
  readonly canStart: boolean
}

export type GardenCard = {
  readonly id: string
  readonly name: string
  readonly state: StateView
  readonly faces: readonly Palette[]
  readonly line: string
}

export type GardensView = {
  readonly garden: string
  readonly gardens: readonly GardenCard[]
  readonly suggestion: string | null
}

export type AskOption = { readonly key: string; readonly label: string }

export type AskWho = { readonly id: string; readonly name: string; readonly role: Scarf; readonly garden: string }

export type Ask = {
  readonly id: string
  readonly who: AskWho | null
  readonly at: string
  readonly question: string
  readonly options: readonly AskOption[]
}

export type AsksView = { readonly asks: readonly Ask[] }

export type TendyState = "needs" | "working" | "idle"

export type Moves = { readonly role: string; readonly roles: readonly Choice[]; readonly parent: string; readonly parents: readonly Choice[] }

export type TendyRowView = {
  readonly id: string
  readonly name: string
  readonly role: Scarf
  readonly line: string
  readonly age: string
  readonly state: TendyState
  readonly machine: string | null
  readonly moves: Moves
  readonly started: readonly TendyRowView[]
}

export type TendiesView = { readonly from: string; readonly tendies: readonly TendyRowView[] }

export type RunningItem = { readonly name: string; readonly line: string; readonly tone: Tone }

export type RunningView = { readonly items: readonly RunningItem[] }

export type ListItem = { readonly id: string; readonly title: string; readonly end: string; readonly word: string | null; readonly tone: Tone }

export type ListView = { readonly from: string; readonly items: readonly ListItem[] }

export type FlowStep = { readonly lines: readonly string[]; readonly tone: Tone }

export type CheckItem = { readonly done: boolean; readonly text: string }

export type Drawing =
  | { readonly kind: "flow"; readonly steps: readonly FlowStep[] }
  | { readonly kind: "checklist"; readonly items: readonly CheckItem[] }
  | { readonly kind: "html"; readonly html: string }

export type DrawingView = { readonly by: string; readonly drawing: Drawing }

export type ConversationView = { readonly tendy: string }

export type ShapeViews = {
  readonly tendy: TendyHeaderView
  readonly gardens: GardensView
  readonly asks: AsksView
  readonly tendies: TendiesView
  readonly list: ListView
  readonly running: RunningView
  readonly drawing: DrawingView
  readonly conversation: ConversationView
}

export type SourceView = { readonly [S in Shape]: { readonly shape: S; readonly view: ShapeViews[S] } }[Shape]

export type Sources = Readonly<Record<string, SourceView>>

export type Talk = { readonly kind: "tendy"; readonly tendy: string } | { readonly kind: "choose"; readonly tendies: readonly Choice[] }

export type FloatingTendy = {
  readonly name: string
  readonly palette: Palette
  readonly bubble: string | null
  readonly talk: Talk
  readonly tray: "open" | "closed"
}

export type ProposalView = { readonly id: string; readonly region: string; readonly change: "add" | "move" | "remove"; readonly by: string }

export type Board = {
  readonly garden: string
  readonly template: Template
  readonly proposals: readonly ProposalView[]
  readonly sources: Sources
  readonly tendy: FloatingTendy
}

export type Tab =
  | { readonly kind: "home" }
  | { readonly kind: "garden"; readonly id: string; readonly name: string }
  | { readonly kind: "tendy"; readonly id: string; readonly name: string }

export type Act =
  | { readonly kind: "open"; readonly tab: Tab }
  | { readonly kind: "answer"; readonly ask: string; readonly option: string }
  | { readonly kind: "rename"; readonly tendy: string }
  | { readonly kind: "move"; readonly tendy: string; readonly role: string }
  | { readonly kind: "adopt"; readonly tendy: string; readonly parent: string }
  | { readonly kind: "restart"; readonly tendy: string }
  | { readonly kind: "archive"; readonly tendy: string }
  | { readonly kind: "new-tendy"; readonly garden: string }
  | { readonly kind: "jump"; readonly garden: string }
  | { readonly kind: "home-tendy"; readonly tendy: string }
  | { readonly kind: "drop"; readonly garden: string; readonly proposal: string }
  | { readonly kind: "discard"; readonly garden: string }
  | { readonly kind: "lock"; readonly garden: string }
