import { Renderer } from "@openuidev/react-lang"
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"

import { drawnProblems, pressedIn, problemPieces, problemWords, readDescription, type Piece, type Pressed, type Problem, type Writer } from "../../../../packages/kit/src/index"
import { Icon } from "../kit/icons"
import { KIT_DRAWN } from "./drawn"
import { SAID_IN_CONSOLE, troublesOf, TroublesIn } from "./could-not-draw"
import { DrawnFrom } from "./parts/drawing"
import type { FoldersOn } from "../kit/folder-picker"
import { CoveredIn, type Covered } from "./covered"
import { FrameActsIn, FrameStateIn, OwnFrame, OwnFrameState, type FrameActs, type FrameScreen, type FrameState } from "./frame-state"
import type { Presses } from "./acts"
import { GardensInWords, gardenInView, LiveData, useLive, type Moment } from "./live"
import { PressesIn, usePresses } from "./presses"
import { LiveWordsIn, type FindWords } from "../transcript/live-words"
import { ListingIn, type Listing } from "./listing"
import { WindowGiven, type WindowPorts } from "./window"
import { FoldersHere } from "./parts/folderpick/folderpick"
import { Hides } from "./parts/overlay/covering"
import { RoutesHere, type RoutesOffered } from "./parts/routefield/routefield"
import { OverlaysIn, type Place } from "./place"
import { SeatsIn, type Seats } from "./seats"
import { Naming, type Renaming } from "./name-in-place"
import { SayingsKept } from "./region-kinds/say"
import { SettingsHere, type SettingsPort } from "./settings-port"

export type { Done, Pressed, Writer } from "../../../../packages/kit/src/index"
export { NO_SETTINGS, openedFor, sectionCallsOf, type FirstSection, type SettingsPort } from "./settings-port"

function Laid({ piece }: { readonly piece: Piece }): ReactNode {
  if (piece.kind === "statement") return <code className="font-mono">{piece.text}</code>
  if (piece.kind === "part") return <b className="font-semibold">{piece.text}</b>
  return piece.text
}

function Problems({ problems }: { readonly problems: readonly Problem[] }) {
  const id = useId()
  const shown = [...new Map(problems.map((problem) => [problemWords(problem), problem])).entries()]
  return (
    <section data-problems="" aria-labelledby={id} className="flex flex-col gap-1.5 rounded-card border border-line bg-card p-3">
      <h3 id={id} className="m-0 flex items-center gap-1.5 text-row-title font-semibold text-red">
        <Icon name="x" size={14} />
        {shown.length === 1 ? "One thing in this description is not drawn as written" : `${shown.length} things in this description are not drawn as written`}
      </h3>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
        {shown.map(([key, problem]) => (
          <li key={key} className="text-meta text-ink">
            {problemPieces(problem).map((piece, at) => (
              <Laid key={at} piece={piece} />
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

type Met = { readonly text: string; readonly problems: readonly Problem[] }

const wordsOf = (met: Met): string => JSON.stringify([met.text, met.problems.map(problemWords)])

export const metAgain = (met: Met, next: Met): Met => (wordsOf(met) === wordsOf(next) ? met : next)

function Drawing({ text, writer, onDo, read }: { readonly text: string; readonly writer: Writer; readonly onDo: (pressed: Pressed) => void; readonly read: readonly Problem[] }) {
  const [met, setMet] = useState<Met>({ text, problems: [] })
  const [drawnFrom, setDrawnFrom] = useState({ text, count: 0 })
  const [troubles] = useState(() => troublesOf(SAID_IN_CONSOLE))
  if (drawnFrom.text !== text) setDrawnFrom({ text, count: drawnFrom.count + 1 })
  const problems = [...read, ...(met.text === text ? met.problems : [])]
  return (
    <>
      <TroublesIn value={troubles}>
        <DrawnFrom.Provider value={drawnFrom.count}>
          <Renderer
            response={text}
            library={KIT_DRAWN[writer]}
            isStreaming={false}
            publishObservability={false}
            onAction={(event) => {
              const pressed = pressedIn(event)
              if (pressed !== null) onDo(pressed)
            }}
            onError={(errors) => setMet((was) => metAgain(was, { text, problems: drawnProblems(errors) }))}
          />
        </DrawnFrom.Provider>
      </TroublesIn>
      {problems.length > 0 ? <Problems problems={problems} /> : null}
    </>
  )
}

function Description({ text, writer, onDo }: { readonly text: string; readonly writer: Writer; readonly onDo: (pressed: Pressed) => void }) {
  const reading = useMemo(() => readDescription(text, writer), [text, writer])
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {reading.drawn ? <Drawing text={text} writer={writer} onDo={onDo} read={reading.problems} /> : <Problems problems={reading.problems} />}
    </div>
  )
}

export type FrameHeld = { readonly kind: "own"; readonly screen: FrameScreen } | { readonly kind: "inside"; readonly acts: FrameActs; readonly screen: FrameScreen } | { readonly kind: "shared"; readonly acts: FrameActs; readonly state: FrameState }

export type Offers = { readonly folders: FoldersOn | null; readonly routes: RoutesOffered | null }

export type Ports = {
  readonly writer: Writer
  readonly window: WindowPorts
  readonly live: Moment
  readonly presses: Presses
  readonly toTendy: (pressed: Pressed) => void
  readonly seats: Seats
  readonly place: Place
  readonly covered: Covered
  readonly frame: FrameHeld
  readonly offers: Offers
  readonly listing: Listing
  readonly renaming: Renaming | null
  readonly settings: SettingsPort
}


function Framed({ frame, children }: { readonly frame: FrameHeld; readonly children: ReactNode }) {
  if (frame.kind === "own") return <OwnFrame screen={frame.screen}>{children}</OwnFrame>
  if (frame.kind === "inside")
    return (
      <FrameActsIn acts={frame.acts}>
        <OwnFrameState screen={frame.screen}>{children}</OwnFrameState>
      </FrameActsIn>
    )
  return (
    <FrameActsIn acts={frame.acts}>
      <FrameStateIn state={frame.state}>{children}</FrameStateIn>
    </FrameActsIn>
  )
}

function Offered({ offers, children }: { readonly offers: Offers; readonly children: ReactNode }) {
  return (
    <FoldersHere folders={offers.folders}>
      <RoutesHere routes={offers.routes}>{children}</RoutesHere>
    </FoldersHere>
  )
}

function LiveWordsHere({ writer, onDo, children }: { readonly writer: Writer; readonly onDo: (pressed: Pressed) => void; readonly children: ReactNode }) {
  const garden = gardenInView(useLive())
  const { ask } = usePresses()
  const asking = useRef(ask)
  useEffect(() => {
    asking.current = ask
  }, [ask])
  const find = useMemo((): FindWords | null => (garden === null ? null : (texts) => asking.current({ kind: "findWords", garden, texts })), [garden])
  const draw = useCallback((card: string) => <Description text={card} writer={writer} onDo={onDo} />, [writer, onDo])
  return (
    <LiveWordsIn find={find} draw={draw}>
      {children}
    </LiveWordsIn>
  )
}

export function Surface({ text, ports }: { readonly text: string; readonly ports: Ports }) {
  const [hiddenAt, setHiddenAt] = useState<string | null>(null)
  const live = useMemo(() => ({ ...ports.live, act: ports.presses.send }), [ports.live, ports.presses.send])
  const hides = useMemo(() => ({ hidden: hiddenAt === text, hide: () => setHiddenAt(text) }), [hiddenAt, text])
  const naming = useMemo(() => ({ renaming: ports.renaming }), [ports.renaming])
  return (
    <WindowGiven window={ports.window}>
      <ListingIn listing={ports.listing}>
        <LiveData live={live}>
        <GardensInWords>
        <PressesIn presses={ports.presses}>
        <LiveWordsHere writer={ports.writer} onDo={ports.toTendy}>
          <SeatsIn seats={ports.seats}>
            <OverlaysIn place={ports.place}>
              <Hides.Provider value={hides}>
                <CoveredIn covered={ports.covered}>
                  <Offered offers={ports.offers}>
                    <Naming.Provider value={naming}>
                      <SettingsHere settings={ports.settings}>
                        <Framed frame={ports.frame}>
                          <SayingsKept>
                            <Description text={text} writer={ports.writer} onDo={ports.toTendy} />
                          </SayingsKept>
                        </Framed>
                      </SettingsHere>
                    </Naming.Provider>
                  </Offered>
                </CoveredIn>
              </Hides.Provider>
            </OverlaysIn>
          </SeatsIn>
        </LiveWordsHere>
        </PressesIn>
        </GardensInWords>
        </LiveData>
      </ListingIn>
    </WindowGiven>
  )
}
