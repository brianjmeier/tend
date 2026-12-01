import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"

import { Graph, graphOf, tonesOf, type Drawn, type Edge, type Node } from "../../../../../../packages/kit/src/parts/graph/graph"
import type { Meaning } from "../../../../../../packages/kit/src/parts/legend/legend"
import { cx } from "../../../kit/icons"
import { Card } from "../../card"
import { useLive } from "../../live"
import { TONE_BOX } from "../badge/badge"
import { drawn } from "../drawing"
import { ToneMeanings } from "../legend/legend"
import { fitted } from "./fit"
import { laidOut, type Laid, type Point, type Size, type ToLay } from "./layout"

const NONE: Size = { width: 0, height: 0 }

type Measured = { readonly nodes: readonly Size[]; readonly words: readonly Size[]; readonly lanes: readonly Size[] }

const sizeOf = (element: HTMLElement | null): Size => (element === null ? NONE : { width: element.offsetWidth, height: element.offsetHeight })

const lanesIn = (nodes: readonly Node[]): readonly string[] => [...new Set(nodes.flatMap((node) => (node.lane === null ? [] : [node.lane])))]

const afterWords = (from: Node, edge: Edge): string => (edge.words === "" ? `After ${from.title}` : `After ${from.title}, ${edge.words}`)

const pathOf = (points: readonly Point[]): string => points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ")

const toLay = (graph: Drawn, measured: Measured, direction: ToLay["direction"]): ToLay => ({
  direction,
  nodes: graph.nodes.map((node, index) => ({ id: node.id, lane: node.lane, ...(measured.nodes[index] ?? NONE) })),
  edges: graph.edges.map((edge, index) => ({ from: edge.from, to: edge.to, label: edge.words === "" ? NONE : (measured.words[index] ?? NONE) })),
  lanes: lanesIn(graph.nodes).map((name, index) => ({ name, ...(measured.lanes[index] ?? NONE) })),
})

const placedAt = (point: Point): { readonly left: number; readonly top: number } => ({ left: point.x, top: point.y })

function NodeShown({ graph, name, node, at, measure }: { readonly graph: Drawn; readonly name: string; readonly node: Node; readonly at: Point; readonly measure: (element: HTMLDivElement | null) => void }) {
  const live = useLive()
  const named = `${node.title} in ${name}`
  const before = graph.edges.filter((edge) => edge.to === node.id).map((edge) => afterWords(graph.nodes.find((one) => one.id === edge.from)!, edge))
  return (
    <div ref={measure} data-node={node.id} data-tone={node.tone} className="absolute" style={placedAt(at)}>
      <Card tendy={live.here} about={{ kind: "part", name: named }} name={named} proposals={[]} as="div" look={cx("flex w-max min-w-32 max-w-48 flex-col gap-0.5 rounded-card border px-2.5 py-2", TONE_BOX[node.tone])} marks={{}}>
        <h4 className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">{node.title}</h4>
        {node.line === "" ? null : <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">{node.line}</p>}
        {before.map((said) => (
          <span key={said} data-after="" className="sr-only">
            {said}
          </span>
        ))}
      </Card>
    </div>
  )
}

function Lines({ graph, laid }: { readonly graph: Drawn; readonly laid: Laid }) {
  const arrow = `graph-arrow-${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-0 overflow-visible text-muted" width={laid.width} height={laid.height}>
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
      </defs>
      {graph.edges.map((edge, index) => (
        <path key={`${edge.from} ${edge.to} ${index}`} data-edge={`${edge.from} to ${edge.to}`} d={pathOf(laid.edges[index]?.points ?? [])} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" markerEnd={`url(#${arrow})`} />
      ))}
    </svg>
  )
}

function GraphShown({ name, graph, tones }: { readonly name: string; readonly graph: Drawn; readonly tones: readonly Meaning[] }) {
  const room = useRef<HTMLDivElement>(null)
  const nodes = useRef(new Map<number, HTMLDivElement | null>())
  const words = useRef(new Map<number, HTMLSpanElement | null>())
  const lanes = useRef(new Map<number, HTMLParagraphElement | null>())
  const [measured, setMeasured] = useState<Measured>({ nodes: [], words: [], lanes: [] })
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    setMeasured({
      nodes: graph.nodes.map((_, index) => sizeOf(nodes.current.get(index) ?? null)),
      words: graph.edges.map((_, index) => sizeOf(words.current.get(index) ?? null)),
      lanes: lanesIn(graph.nodes).map((_, index) => sizeOf(lanes.current.get(index) ?? null)),
    })
    setWidth(room.current?.clientWidth ?? 0)
  }, [graph])
  useEffect(() => {
    const element = room.current
    if (element === null) return
    const watching = new ResizeObserver(() => setWidth(element.clientWidth))
    watching.observe(element)
    return () => watching.disconnect()
  }, [])
  const across = useMemo(() => laidOut(toLay(graph, measured, "across")), [graph, measured])
  const down = useMemo(() => laidOut(toLay(graph, measured, "down")), [graph, measured])
  const fit = fitted(width, across, down)
  const laid = fit.direction === "across" ? across : down
  return (
    <section data-graph="" className="flex w-full min-w-0 flex-col gap-3">
      <h3 className="m-0 text-pane-title font-semibold text-ink">{name}</h3>
      <div ref={room} data-direction={fit.direction} data-scale={fit.scale} className="w-full min-w-0 overflow-x-auto">
        <div className="relative" style={{ width: laid.width * fit.scale, height: laid.height * fit.scale }}>
          <div className="absolute left-0 top-0 origin-top-left" style={{ width: laid.width, height: laid.height, transform: `scale(${fit.scale})` }}>
            {laid.bands.map((band, index) => (
              <div key={band.name} data-band={band.name} className="absolute rounded-card bg-paper-deep/60" style={{ ...placedAt(band), width: band.width, height: band.height }}>
                <p ref={(element) => void lanes.current.set(index, element)} className="absolute m-0 w-max max-w-32 text-meta font-semibold text-muted [overflow-wrap:anywhere]" style={placedAt({ x: band.label.x - band.x, y: band.label.y - band.y })}>
                  {band.name}
                </p>
              </div>
            ))}
            <Lines graph={graph} laid={laid} />
            {graph.edges.map((edge, index) =>
              edge.words === "" ? null : (
                <span key={`${edge.from} ${edge.to} ${index}`} ref={(element) => void words.current.set(index, element)} className="absolute w-max max-w-28 -translate-x-1/2 -translate-y-1/2 rounded-chip bg-paper px-1 text-center text-fact text-muted" style={placedAt(laid.edges[index]?.label ?? { x: 0, y: 0 })}>
                  {edge.words}
                </span>
              ),
            )}
            {graph.nodes.map((node, index) => (
              <NodeShown key={node.id} graph={graph} name={name} node={node} at={laid.nodes[index] ?? { x: 0, y: 0 }} measure={(element) => void nodes.current.set(index, element)} />
            ))}
          </div>
        </div>
      </div>
      {tones.length === 0 ? null : <ToneMeanings meanings={tones} />}
    </section>
  )
}

export const DrawnGraph = drawn(Graph, ({ props }) => {
  const key = JSON.stringify([props.nodes, props.edges])
  const graph = useMemo(() => graphOf(props.nodes, props.edges), [key])
  const tones = tonesOf(props.tones)
  if (graph.kind === "wrong" || tones.kind === "wrong") return null
  return <GraphShown name={props.name} graph={graph.value} tones={tones.value} />
})
