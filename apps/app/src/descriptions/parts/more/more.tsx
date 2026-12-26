import { createPortal } from "react-dom";
import { useState, type ReactNode } from "react";

import { Holds } from "../../../../../../packages/kit/src/parts/holds/holds";
import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed";
import { More } from "../../../../../../packages/kit/src/parts/more/more";
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press";
import { useOffered } from "../../../kit/offered";
import type { Part } from "../../../../../../packages/kit/src/index";
import type { Offered } from "../../../../../../packages/view/src/offered";
import { regionIn, useLive, behind, type Behind, type Live } from "../../live";
import { OverlaysIn, IN_THE_WINDOW } from "../../place";
import { CanvasSeatContext, useCanvasSeat } from "../../selection";
import { COUNT_VOICE } from "../../../kit/count-voice";
import { OnBoard } from "../../canvas-holds";
import { Hides } from "../overlay/covering";
import { drawn, Nothing, type Kept } from "../drawing";
import { PressButton, type Acting } from "../../../kit/press-button";
import { Sheeted } from "../sheet/sheet";

const OWN_HIDING = { hidden: false, hide: () => {} };

type Pressing = (open: () => void) => ReactNode;

export function MoreSheet({
  word,
  onClose,
  held,
}: {
  readonly word: string;
  readonly onClose: () => void;
  readonly held: ReactNode;
}) {
  const seat = useCanvasSeat();
  const close: Acting = {
    word: "Close",
    sentence: `Close ${word} and go back to the garden.`,
    act: onClose,
  };
  const sheet = (
    <OnBoard.Provider value={false}>
      <Hides.Provider value={OWN_HIDING}>
        <Sheeted name={word} close={close} held={held} />
      </Hides.Provider>
    </OnBoard.Provider>
  );
  // The canvas can be panned and scaled. A sheet stays in the window.
  return seat === null
    ? sheet
    : createPortal(
        <CanvasSeatContext.Provider value={null}>
          <OverlaysIn place={IN_THE_WINDOW}>{sheet}</OverlaysIn>
        </CanvasSeatContext.Provider>,
        document.body,
      );
}

function Opening({
  word,
  press,
  held,
}: {
  readonly word: string;
  readonly press: Pressing;
  readonly held: (putAway: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const shut = () => setOpen(false);
  return (
    <>
      {press(() => setOpen(true))}
      {open ? <MoreSheet word={word} onClose={shut} held={held(shut)} /> : null}
    </>
  );
}

export const heldBehind = (
  live: Live,
  offered: Offered,
  children: readonly unknown[],
  kept: <P extends Part>(
    children: readonly unknown[],
    child: P,
  ) => readonly Kept<P>[],
): Behind =>
  behind(
    live,
    offered,
    kept(children, Holds).length > 0,
    kept(children, Listed).map((listed) => listed.props.region),
  );

const listedShows = (live: Live, offered: Offered, region: string): boolean => {
  const shown = regionIn(live, region, offered);
  if (shown === null) return false;
  return (
    shown.view === null || shown.view.shape !== "list" || shown.view.view.here
  );
};

export const isHeldShown = (
  live: Live,
  offered: Offered,
  children: readonly unknown[],
  kept: <P extends Part>(
    children: readonly unknown[],
    child: P,
  ) => readonly Kept<P>[],
): boolean => {
  const listed = kept(children, Listed);
  return (
    children.length > listed.length ||
    listed.some((one) => listedShows(live, offered, one.props.region))
  );
};

export function WaitsCount({ waits }: { readonly waits: number }) {
  if (waits === 0) return null;
  return (
    <span data-waits="" className={COUNT_VOICE.loud}>
      {waits}
    </span>
  );
}

export const behindWords = (word: string, held: Behind): string =>
  [
    word,
    ...(held.waits === 0 ? [] : [`${held.waits} waiting on you`]),
    ...(held.failed === 0 ? [] : [failedWords(held.failed)]),
  ].join(", ");

const failedWords = (failed: number): string =>
  failed === 1 ? "1 listener failed" : `${failed} listeners failed`;

export function BehindSays({ held }: { readonly held: Behind }) {
  return (
    <>
      <WaitsCount waits={held.waits} />
      {held.failed === 0 ? null : (
        <span
          data-failed=""
          className="whitespace-nowrap text-meta font-medium text-red"
        >
          {failedWords(held.failed)}
        </span>
      )}
    </>
  );
}

export function Opens({
  word,
  glyph,
  held,
}: {
  readonly word: string;
  readonly glyph: Glyph;
  readonly held: (putAway: () => void) => ReactNode;
}) {
  return (
    <Opening
      word={word}
      press={(open) => (
        <PressButton look="ghost" glyph={glyph} word={word} onPress={open} />
      )}
      held={held}
    />
  );
}

export const DrawnMore = drawn(More, ({ props, held, kept }) => {
  const live = useLive();
  const offered = useOffered();
  if (!isHeldShown(live, offered, props.children, kept)) return null;
  const inside = heldBehind(live, offered, props.children, kept);
  const press: Pressing = (open) => (
    <PressButton
      look="ghost"
      glyph={props.glyph}
      word={props.word}
      aria-label={behindWords(props.word, inside)}
      onPress={open}
    >
      <BehindSays held={inside} />
    </PressButton>
  );
  return (
    <Opening
      word={props.word}
      press={press}
      held={() => held(props.children) ?? <Nothing />}
    />
  );
});
