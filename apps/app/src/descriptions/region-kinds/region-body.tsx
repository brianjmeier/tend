import { Component, createContext, useContext, type CSSProperties, type ReactNode } from "react"

import { bindsSource, COMPONENTS, declaredIn, isComponent, type ComponentName, type Region } from "../../../../../packages/protocol/src/index"
import type { BoardRegion, ProposalView, SourceView } from "../../../../../packages/view/src/index"
import { onlyOnTheBoard } from "../../../../../packages/view/src/fill"
import { cx, Icon } from "../../kit/icons"
import { Press } from "../../kit/primitives"
import { FootRoom, useArranged, type Arranged } from "../room"
import { RegionHeading, RENDERS } from "./regions"

type Guarded = { readonly name: string; readonly children: ReactNode }

type Caught = { readonly error: Error | null; readonly drawing: ReactNode }

class RegionBoundary extends Component<Guarded, Caught> {
  override state: Caught = { error: null, drawing: this.props.children }

  static getDerivedStateFromProps(props: Guarded, state: Caught): Caught | null {
    return props.children === state.drawing ? null : { error: null, drawing: props.children }
  }

  static getDerivedStateFromError(error: unknown): Pick<Caught, "error"> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override render() {
    if (this.state.error === null) return this.props.children
    return <RegionTrouble words={`${this.props.name} could not draw: ${this.state.error.message}`} />
  }
}

function RegionTrouble({ words }: { readonly words: string }) {
  return (
    <div role="alert" data-region-failed="" className="flex items-center gap-2 text-meta text-red">
      <Icon name="x" size={13} />
      {words}
    </div>
  )
}

const InsideComponent = createContext(false)

const leftToTheBoard = (inside: boolean, view: SourceView | null): string | null => (inside && view !== null && view.shape !== "component" ? onlyOnTheBoard(view.shape) : null)

export function RegionBody({ region, view, trouble }: { readonly region: Region; readonly view: SourceView | null; readonly trouble: string | null }) {
  const name = region.title ?? region.id
  const left = leftToTheBoard(useContext(InsideComponent), view)
  if (trouble !== null) return <RegionTrouble words={`${name} cannot be drawn: ${trouble}`} />
  if (left !== null) return <RegionTrouble words={`${name} cannot be drawn: ${left}`} />
  if (view?.shape === "component") {
    return (
      <>
        {region.title === null ? null : (
          <div className="flex-none px-4 pt-3">
            <RegionHeading title={region.title} count={null} said={null} voice="quiet" end={null} />
          </div>
        )}
        <ComponentRegions regions={view.view.regions} titled={region.title !== null} />
      </>
    )
  }
  const component = region.component
  if (view === null || !bindsSource(region) || !isComponent(component)) {
    return (
      <>
        <RegionHeading title={region.title} count={null} said={null} voice="quiet" end={null} />
        <p className="m-0 flex items-center gap-2 text-meta text-muted">
          <Icon name="clock" size={13} />
          Nothing from {bindsSource(region) ? region.source.name : region.component} yet.
        </p>
      </>
    )
  }
  if (view.shape !== COMPONENTS[component]) {
    return <RegionTrouble words={`${name} could not draw: ${region.source.name} sent ${view.shape}, and ${component} shows ${COMPONENTS[component]}.`} />
  }
  const Render = RENDERS[component] as (props: { readonly title: string | null; readonly view: unknown }) => ReactNode
  return (
    <RegionBoundary name={name}>
      <Render title={region.title} view={view.view} />
    </RegionBoundary>
  )
}

const CHANGE_WORDS: Readonly<Record<ProposalView["change"], string>> = { add: "adds this", move: "moves this here", remove: "removes this" }

export function Proposed({ proposal, kept, keep, drop }: { readonly proposal: ProposalView; readonly kept: boolean; readonly keep: () => void; readonly drop: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-proposal={proposal.id}>
      <span className="mr-2 min-w-0 text-meta text-muted">
        {kept ? "Kept · " : ""}Proposed by {proposal.by} · {CHANGE_WORDS[proposal.change]}
      </span>
      {kept ? null : (
        <Press kind="quiet" icon="check" onClick={keep}>
          Keep
        </Press>
      )}
      <Press kind="ghost" icon="x" onClick={drop}>
        Drop
      </Press>
    </div>
  )
}

const FILLS: ReadonlySet<string> = new Set<ComponentName>(["canvas", "conversation", "gardens", "drawn"])

const fills = (region: Region): boolean => !bindsSource(region) || FILLS.has(region.component)

const PADDING: Readonly<Partial<Record<string, string>>> = { "tendy-header": "px-4 py-1", conversation: "px-2 py-2" }

const paddingOf = (region: Region, view: SourceView | null): string => {
  if (region.component === "canvas" && view !== null) return ""
  if (view?.shape === "component") return ""
  return declaredIn(PADDING, region.component) ?? "px-4 py-3"
}

const rowsOf = (lastStart: number): string => (lastStart === 1 ? "1fr" : `repeat(${lastStart - 1}, auto) 1fr`)

type Placing = { readonly scroller: string; readonly content: string; readonly contentStyle: CSSProperties | undefined; readonly region: (region: Region) => { readonly className: string; readonly style: CSSProperties | undefined } }

const lastStartOf = (regions: readonly BoardRegion[]): number => Math.max(1, ...regions.map(({ region }) => region.area.row))

const spanOf = (from: number, count: number): string => `${from} / span ${count}`

const nestedPlacing = (regions: readonly BoardRegion[]): Placing => ({
  scroller: "",
  content: "flex flex-col gap-2 @min-[50rem]:grid @min-[50rem]:grid-cols-12 @min-[50rem]:[grid-template-rows:var(--rows)]",
  contentStyle: { "--rows": rowsOf(lastStartOf(regions)) } as CSSProperties,
  region: (region) => ({
    className: cx("@min-[50rem]:[grid-column:var(--column)] @min-[50rem]:[grid-row:var(--row)]", fills(region) ? "flex-1" : "flex-none @min-[50rem]:self-start"),
    style: { "--column": spanOf(region.area.column, region.area.columns), "--row": spanOf(region.area.row, region.area.rows) } as CSSProperties,
  }),
})

export const placingOf = (arranged: Arranged, regions: readonly BoardRegion[]): Placing => {
  if (arranged === "list")
    return {
      scroller: "min-h-0 flex-1 overflow-auto p-2 [container-type:size]",
      content: "flex flex-col gap-2",
      contentStyle: undefined,
      region: (region) => ({ className: region.component === "conversation" ? "h-[100cqh] flex-none" : "flex-none", style: undefined }),
    }
  const lastStart = lastStartOf(regions)
  return {
    scroller: "min-h-0 flex-1 overflow-auto p-2",
    content: "grid grid-cols-12 gap-2",
    contentStyle: { gridTemplateRows: rowsOf(lastStart) },
    region: (region) => ({
      className: fills(region) ? "" : "self-start",
      style: { gridColumn: spanOf(region.area.column, region.area.columns), gridRow: spanOf(region.area.row, region.area.rows) },
    }),
  }
}

export function RegionSection({ shown, placed, top, leaving, foot, framed }: { readonly shown: BoardRegion; readonly placed: ReturnType<Placing["region"]>; readonly top: ReactNode; readonly leaving: boolean; readonly foot: number; readonly framed: boolean }) {
  const { region, view, trouble } = shown
  return (
    <section
      data-region={region.id}
      data-component={region.component}
      className={cx("flex min-w-0 flex-col overflow-hidden", framed && "rounded-pane border border-line bg-card", !bindsSource(region) && "@container", placed.className)}
      style={placed.style}
    >
      {top}
      <div data-leaving={leaving ? "" : undefined} className={cx("flex min-h-0 min-w-0 flex-1 flex-col", paddingOf(region, view), leaving && "opacity-60")}>
        <FootRoom.Provider value={foot}>
          <RegionBody region={region} view={view} trouble={trouble} />
        </FootRoom.Provider>
      </div>
    </section>
  )
}

const titledOnce = (regions: readonly BoardRegion[], titled: boolean): readonly BoardRegion[] => (titled && regions.length === 1 ? regions.map((shown) => ({ ...shown, region: { ...shown.region, title: null } })) : regions)

function ComponentRegions({ regions, titled }: { readonly regions: readonly BoardRegion[]; readonly titled: boolean }) {
  const arranged = useArranged()
  const placing = arranged === "list" ? placingOf(arranged, regions) : nestedPlacing(regions)
  return (
    <InsideComponent.Provider value={true}>
      <div className={cx(placing.content, "min-w-0 flex-1")} style={placing.contentStyle} data-component-regions="">
        {titledOnce(regions, titled).map((shown) => (
          <RegionSection key={shown.region.id} shown={shown} placed={placing.region(shown.region)} top={null} leaving={false} foot={0} framed={false} />
        ))}
      </div>
    </InsideComponent.Provider>
  )
}
