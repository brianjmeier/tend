import { createPortal } from "react-dom";
import { useState, type ReactNode } from "react";

import { Holds } from "../../../../../../packages/kit/src/parts/holds/holds";
import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed";
import { More } from "../../../../../../packages/kit/src/parts/more/more";
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press";
import { useOffered } from "../../../kit/offered";
import type { Part } from "../../../../../../packages/kit/src/index";
import type { Offered } from "../../../../../../packages/view/src/offered";
import { regionIn, useLive, waitsBehind, type Live } from "../../live";
import { OverlaysIn, IN_THE_WINDOW } from "../../place";
import { CanvasSeatContext, useCanvasSeat } from "../../selection";
import { COUNT_VOICE } from "../../region-kinds/count-voice";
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
    <Hides.Provider value={OWN_HIDING}>
      <Sheeted name={word} close={close} held={held} />
    </Hides.Provider>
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

export const waitsHeldBy = (
  live: Live,
  offered: Offered,
  children: readonly unknown[],
  kept: <P extends Part>(
    children: readonly unknown[],
    child: P,
  ) => readonly Kept<P>[],
): number =>
  waitsBehind(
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
  const waits = waitsHeldBy(live, offered, props.children, kept);
  const press: Pressing = (open) => (
    <PressButton
      look="ghost"
      glyph={props.glyph}
      word={props.word}
      aria-label={
        waits === 0 ? undefined : `${props.word}, ${waits} waiting on you`
      }
      onPress={open}
    >
      <WaitsCount waits={waits} />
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
