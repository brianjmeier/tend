import { Component, createContext, useContext, type CSSProperties, type ReactNode } from "react"

import { bindsSource, COMPONENTS, declaredIn, isComponent, type ComponentName, type Region } from "../../../../../packages/protocol/src/index"
import type { BoardRegion, ProposalView, SourceView } from "../../../../../packages/view/src/index"
import { onlyOnTheBoard } from "../../../../../packages/view/src/fill"
import { cx, Icon } from "../../kit/icons"
import { RegionHeading, RENDERS } from "./regions"
import { changeWords } from "../card"

type Guarded = { readonly name: string; readonly from: string; readonly children: ReactNode }

type Caught = { readonly error: Error | null; readonly from: string }

const UNREADABLE = "unreadable"

const valueOf = (view: SourceView): string => {
  try {
    return JSON.stringify(view)
  } catch {
    return UNREADABLE
  }
}

const drawnFrom = (region: Region, view: SourceView): string => JSON.stringify([region.id, bindsSource(region) ? region.source : null, valueOf(view)])

class RegionBoundary extends Component<Guarded, Caught> {
  override state: Caught = { error: null, from: this.props.from }

  static getDerivedStateFromProps(props: Guarded, state: Caught): Caught | null {
    return props.from === state.from ? null : { error: null, from: props.from }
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
          Nothing has arrived here yet.
        </p>
      </>
    )
  }
  if (view.shape !== COMPONENTS[component]) {
    return <RegionTrouble words={`${name} could not draw: ${region.source.name} sent ${view.shape}, and ${component} shows ${COMPONENTS[component]}.`} />
  }
  const Render = RENDERS[component] as (props: { readonly title: string | null; readonly view: unknown }) => ReactNode
  return (
    <RegionBoundary name={name} from={drawnFrom(region, view)}>
      <Render title={region.title} view={view.view} />
    </RegionBoundary>
  )
}

export function Proposed({ proposal, name }: { readonly proposal: ProposalView; readonly name: string }) {
  return (
    <p className="m-0 min-w-0 text-meta text-muted [overflow-wrap:anywhere]" data-proposal={proposal.id}>
      Proposed by {proposal.by} · {changeWords(proposal, name)}
    </p>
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

type Placing = { readonly content: string; readonly contentStyle: CSSProperties; readonly region: (region: Region) => { readonly className: string; readonly style: CSSProperties } }

const lastStartOf = (regions: readonly BoardRegion[]): number => Math.max(1, ...regions.map(({ region }) => region.area.row))

const spanOf = (from: number, count: number): string => `${from} / span ${count}`

const nestedPlacing = (regions: readonly BoardRegion[]): Placing => ({
  content: "flex flex-col gap-2 @min-[50rem]:grid @min-[50rem]:grid-cols-12 @min-[50rem]:[grid-template-rows:var(--rows)]",
  contentStyle: { "--rows": rowsOf(lastStartOf(regions)) } as CSSProperties,
  region: (region) => ({
    className: cx("@min-[50rem]:[grid-column:var(--column)] @min-[50rem]:[grid-row:var(--row)]", fills(region) ? "flex-1" : "flex-none @min-[50rem]:self-start"),
    style: { "--column": spanOf(region.area.column, region.area.columns), "--row": spanOf(region.area.row, region.area.rows) } as CSSProperties,
  }),
})

function RegionSection({ shown, placed }: { readonly shown: BoardRegion; readonly placed: ReturnType<Placing["region"]> }) {
  const { region, view, trouble } = shown
  return (
    <section
      data-region={region.id}
      data-component={region.component}
      className={cx("flex min-w-0 flex-col overflow-hidden", !bindsSource(region) && "@container", placed.className)}
      style={placed.style}
    >
      <div className={cx("flex min-h-0 min-w-0 flex-1 flex-col", paddingOf(region, view))}>
        <RegionBody region={region} view={view} trouble={trouble} />
      </div>
    </section>
  )
}

const titledOnce = (regions: readonly BoardRegion[], titled: boolean): readonly BoardRegion[] => (titled && regions.length === 1 ? regions.map((shown) => ({ ...shown, region: { ...shown.region, title: null } })) : regions)

function ComponentRegions({ regions, titled }: { readonly regions: readonly BoardRegion[]; readonly titled: boolean }) {
  const placing = nestedPlacing(regions)
  return (
    <InsideComponent.Provider value={true}>
      <div className={cx(placing.content, "min-w-0 flex-1")} style={placing.contentStyle} data-component-regions="">
        {titledOnce(regions, titled).map((shown) => (
          <RegionSection key={shown.region.id} shown={shown} placed={placing.region(shown.region)} />
        ))}
      </div>
    </InsideComponent.Provider>
  )
}
