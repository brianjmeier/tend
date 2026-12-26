import { Renderer } from "@openuidev/react-lang";
import {
  memo,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  drawnProblems,
  pressedIn,
  problemsGrouped,
  problemWords,
  readDescription,
  type Piece,
  type Pressed,
  type Problem,
  type Writer,
} from "../../../../packages/kit/src/index";
import { Fold } from "../kit/fold";
import { usePairedApp } from "../kit/offered";
import { Icon } from "../kit/icons";
import { KIT_DRAWN } from "./drawn";
import { SAID_IN_CONSOLE, troublesOf, TroublesIn } from "./could-not-draw";
import { DrawnFrom } from "./parts/drawing";
import type { FoldersOn } from "../kit/folder-picker";
import { CoveredIn, type Covered } from "./covered";
import {
  FrameActsIn,
  FrameStateIn,
  OwnFrame,
  OwnFrameState,
  type FrameActs,
  type FrameScreen,
  type FrameState,
} from "./frame-state";
import type { Ask, Presses } from "./acts";
import {
  GardensInWords,
  gardenInView,
  LiveData,
  useLive,
  type Moment,
} from "./live";
import { PressesIn, usePresses } from "./presses";
import { LiveWordsIn, type FindWords } from "../transcript/live-words";
import { ListingIn, type Listing } from "./listing";
import { WindowGiven, type WindowPorts } from "./window";
import { FoldersHere } from "./parts/folderpick/folderpick";
import { Hides } from "./parts/overlay/covering";
import { RoutesHere, type RoutesOffered } from "./parts/routefield/routefield";
import { OverlaysIn, type Place } from "./place";
import { SeatsIn, type Seats } from "./seats";
import { Naming, type Renaming } from "./name-in-place";
import { SayingsKept } from "./region-kinds/say";
import { SettingsHere, type SettingsPort } from "./settings-port";
import {
  askedAboutIn,
  askedIn,
  askNotesIn,
} from "../../../../packages/kit/src/drawn-asks";
import { AskedAbout } from "./asked-about";

export type { Done, Pressed, Writer } from "../../../../packages/kit/src/index";
export {
  NO_KEEPERS,
  NO_SETTINGS,
  AT_THE_TOP,
  gardenOpening,
  openedFor,
  openingAt,
  sectionCallsOf,
  sectionKeptBy,
  type Keepers,
  type OpensAt,
  type SettingsPort,
} from "./settings-port";

function Laid({ piece }: { readonly piece: Piece }): ReactNode {
  if (piece.kind === "statement" || piece.kind === "written")
    return <code className="font-mono">{piece.text}</code>;
  if (piece.kind === "part")
    return <b className="font-semibold">{piece.text}</b>;
  return piece.text;
}

function Pieces({ pieces }: { readonly pieces: readonly Piece[] }) {
  return pieces.map((piece, at) => <Laid key={at} piece={piece} />);
}

function Problems({ problems }: { readonly problems: readonly Problem[] }) {
  const id = useId();
  const grouped = problemsGrouped(problems);
  const count = grouped.reduce(
    (sum, one) => sum + Math.max(1, one.each.length),
    0,
  );
  return (
    <section
      data-problems=""
      aria-labelledby={id}
      className="rounded-card border border-line bg-card px-3 py-1.5"
    >
      <Fold
        voice="heading"
        opens={false}
        className=""
        marks={{}}
        summary={
          <h3
            id={id}
            className="m-0 flex items-center gap-1.5 text-row-title font-semibold text-red"
          >
            <Icon name="x" size={14} />
            {count === 1
              ? "One thing in this description is not drawn as written"
              : `${count} things in this description are not drawn as written`}
          </h3>
        }
      >
        <ul className="m-0 flex max-h-80 list-disc flex-col gap-1 overflow-y-auto pb-1.5 pl-4">
          {grouped.map((one) => (
            <li key={JSON.stringify(one.said)} className="text-meta text-ink">
              <Pieces pieces={one.said} />
              {one.each.length > 0 ? (
                <ul className="m-0 mt-1 flex list-[circle] flex-col gap-0.5 pl-4">
                  {one.each.map((each) => (
                    <li key={JSON.stringify(each)}>
                      <Pieces pieces={each} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}

type Met = { readonly text: string; readonly problems: readonly Problem[] };

const wordsOf = (met: Met): string =>
  JSON.stringify([met.text, met.problems.map(problemWords)]);

export const metAgain = (met: Met, next: Met): Met =>
  wordsOf(met) === wordsOf(next) ? met : next;

const Drawing = memo(function Drawing({
  text,
  writer,
  onDo,
  read,
}: {
  readonly text: string;
  readonly writer: Writer;
  readonly onDo: (pressed: Pressed) => void;
  readonly read: readonly Problem[];
}) {
  const [met, setMet] = useState<Met>({ text, problems: [] });
  const [drawnFrom, setDrawnFrom] = useState({ text, count: 0 });
  const [troubles] = useState(() => troublesOf(SAID_IN_CONSOLE));
  if (drawnFrom.text !== text)
    setDrawnFrom({ text, count: drawnFrom.count + 1 });
  const problems = useMemo(
    () => [...read, ...(met.text === text ? met.problems : [])],
    [read, met, text],
  );
  const onAction = useCallback(
    (event: {
      readonly type: string;
      readonly params: Readonly<Record<string, unknown>>;
    }) => {
      const pressed = pressedIn(event);
      if (pressed !== null) onDo(pressed);
    },
    [onDo],
  );
  const onError = useCallback(
    (errors: Parameters<typeof drawnProblems>[0]) =>
      setMet((was) => metAgain(was, { text, problems: drawnProblems(errors) })),
    [text],
  );
  return (
    <>
      <TroublesIn value={troubles}>
        <DrawnFrom.Provider value={drawnFrom.count}>
          <Renderer
            response={text}
            library={KIT_DRAWN[writer]}
            isStreaming={false}
            publishObservability={false}
            onAction={onAction}
            onError={onError}
          />
        </DrawnFrom.Provider>
      </TroublesIn>
      {problems.length > 0 ? <Problems problems={problems} /> : null}
    </>
  );
});

const Description = memo(function Description({
  text,
  writer,
  onDo,
}: {
  readonly text: string;
  readonly writer: Writer;
  readonly onDo: (pressed: Pressed) => void;
}) {
  const reading = useMemo(() => readDescription(text, writer), [text, writer]);
  const about = useMemo(
    () => ({
      about: askedAboutIn(text),
      drawn: new Set(askedIn(text)),
      notes: askNotesIn(text),
    }),
    [text],
  );
  const onDoRef = useRef(onDo);
  onDoRef.current = onDo;
  const stableOnDo = useCallback(
    (pressed: Pressed) => onDoRef.current(pressed),
    [],
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {reading.drawn ? (
        <AskedAbout.Provider value={about}>
          <Drawing
            text={text}
            writer={writer}
            onDo={stableOnDo}
            read={reading.problems}
          />
        </AskedAbout.Provider>
      ) : (
        <Problems problems={reading.problems} />
      )}
    </div>
  );
});

export const drawStaticNote = (text: string) => (
  <Description text={text} writer="garden" onDo={() => {}} />
);

export type FrameHeld =
  | { readonly kind: "own"; readonly screen: FrameScreen }
  | {
      readonly kind: "inside";
      readonly acts: FrameActs;
      readonly screen: FrameScreen;
    }
  | {
      readonly kind: "shared";
      readonly acts: FrameActs;
      readonly state: FrameState;
    };

export type Offers = {
  readonly folders: FoldersOn | null;
  readonly routes: RoutesOffered | null;
};

export type Ports = {
  readonly writer: Writer;
  readonly window: WindowPorts;
  readonly live: Moment;
  readonly presses: Presses;
  readonly toTendy: (pressed: Pressed) => void;
  readonly seats: Seats;
  readonly place: Place;
  readonly covered: Covered;
  readonly frame: FrameHeld;
  readonly offers: Offers;
  readonly listing: Listing;
  readonly renaming: Renaming | null;
  readonly settings: SettingsPort;
};

function Framed({
  frame,
  children,
}: {
  readonly frame: FrameHeld;
  readonly children: ReactNode;
}) {
  if (frame.kind === "own")
    return <OwnFrame screen={frame.screen}>{children}</OwnFrame>;
  if (frame.kind === "inside")
    return (
      <FrameActsIn acts={frame.acts}>
        <OwnFrameState screen={frame.screen}>{children}</OwnFrameState>
      </FrameActsIn>
    );
  return (
    <FrameActsIn acts={frame.acts}>
      <FrameStateIn state={frame.state}>{children}</FrameStateIn>
    </FrameActsIn>
  );
}

function Offered({
  offers,
  children,
}: {
  readonly offers: Offers;
  readonly children: ReactNode;
}) {
  return (
    <FoldersHere folders={offers.folders}>
      <RoutesHere routes={offers.routes}>{children}</RoutesHere>
    </FoldersHere>
  );
}

function LiveWordsHere({
  writer,
  onDo,
  children,
}: {
  readonly writer: Writer;
  readonly onDo: (pressed: Pressed) => void;
  readonly children: ReactNode;
}) {
  const phone = usePairedApp();
  const garden = gardenInView(useLive());
  const { ask } = usePresses();
  const asking = useRef(ask);
  asking.current = ask;
  const onDoRef = useRef(onDo);
  onDoRef.current = onDo;
  const stableAsk = useCallback<Ask>(
    (question) => asking.current(question),
    [],
  );
  const stableOnDo = useCallback(
    (pressed: Pressed) => onDoRef.current(pressed),
    [],
  );
  const access = useMemo(
    () => ({ garden, ask: stableAsk }),
    [garden, stableAsk],
  );
  const find = useMemo(
    (): FindWords | null =>
      garden === null
        ? null
        : (texts) => asking.current({ kind: "findWords", garden, texts }),
    [garden],
  );
  const draw = useCallback(
    (card: string) => (
      <Description text={card} writer={writer} onDo={stableOnDo} />
    ),
    [writer, stableOnDo],
  );
  return (
    <LiveWordsIn
      find={phone ? null : find}
      draw={draw}
      access={phone ? null : access}
    >
      {children}
    </LiveWordsIn>
  );
}

export function Surface({
  text,
  ports,
}: {
  readonly text: string;
  readonly ports: Ports;
}) {
  const [hiddenAt, setHiddenAt] = useState<string | null>(null);
  const { data, now, here, inView } = ports.live;
  const send = ports.presses.send;
  const live = useMemo(
    () => ({ data, now, here, inView, act: send }),
    [data, now, here, inView, send],
  );
  const hides = useMemo(
    () => ({ hidden: hiddenAt === text, hide: () => setHiddenAt(text) }),
    [hiddenAt, text],
  );
  const naming = useMemo(
    () => ({ renaming: ports.renaming }),
    [ports.renaming],
  );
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
                                  <Description
                                    text={text}
                                    writer={ports.writer}
                                    onDo={ports.toTendy}
                                  />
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
  );
}
