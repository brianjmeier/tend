import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import type { TendyId } from "../../../../../../packages/protocol/src/index";
import { faceIn } from "../../../../../../packages/view/src/calls";
import {
  shownNameOf,
  type AskWho,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { Sprite } from "../../../face/sprite";
import { GlyphPress } from "../../../kit/glyph-press";
import { cx } from "../../../kit/icons";
import { ModalLayer, ModalPanel } from "../../../kit/modal-layer";
import { usePhoneApp } from "../../../kit/offered";
import { FOCUS_RING } from "../../../kit/primitives";
import { useScroll, useSizeOf } from "../../../transcript/scroll";
import {
  GARDEN_IN_VIEW,
  LiveData,
  tendyIn,
  useLive,
  whoIn,
  type Live,
} from "../../live";
import type { Shown } from "../../seats";
import { useSettingsPort } from "../../settings-port";
import { WaitingHere } from "../asks/asks";

export type Beside = {
  readonly waits: boolean;
  readonly tendy: TendyId;
  readonly talk: (tendy: TendyId, shown: Shown) => ReactNode;
};

const FITS_PX = 1080;

const SHEET_BELOW_PX = 720;

const BESIDE_ROWS: Shown = { asks: "drawn beside", transcript: "shown" };

export const WAITS_WORDS = "waits on you";

type Kept = {
  readonly tendy: Tendy;
  readonly name: string;
  readonly who: AskWho;
};

function Column({
  kept: { tendy, name, who },
  talk,
  fold,
}: {
  readonly kept: Kept;
  readonly talk: Beside["talk"];
  readonly fold: (() => void) | null;
}) {
  const live = useLive();
  const keeps = useMemo<Live>(
    () => ({ ...live, here: tendy.id, inView: GARDEN_IN_VIEW }),
    [live, tendy.id],
  );
  return (
    <>
      <header className="flex min-w-0 flex-none items-center gap-2.5 border-b border-line py-2 pr-2 pl-4 touch:min-h-14">
        <Sprite
          palette={who.palette}
          size="mini"
          pose={faceIn(live.data, tendy).pose}
          ahead={null}
        />
        <h2 className="m-0 min-w-0 flex-1 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
          {name}
        </h2>
        {fold === null ? null : (
          <GlyphPress
            glyph="fold"
            words={`Put ${name} away`}
            keys={null}
            look="quiet"
            current={false}
            disabled={false}
            onPress={fold}
          />
        )}
      </header>
      <div className="max-h-[50%] flex-none overflow-y-auto px-3 pt-3 empty:hidden">
        <LiveData live={keeps}>
          <WaitingHere reach="own" />
        </LiveData>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {talk(tendy.id, BESIDE_ROWS)}
      </div>
    </>
  );
}

function FoldedPress({
  kept: { tendy, name, who },
  waits,
  press,
  onOpen,
}: {
  readonly kept: Kept;
  readonly waits: boolean;
  readonly press: RefObject<HTMLButtonElement | null>;
  readonly onOpen: () => void;
}) {
  const live = useLive();
  return (
    <button
      ref={press}
      type="button"
      data-talk-press=""
      aria-label={`Say something to ${name}`}
      {...(waits ? { "aria-description": WAITS_WORDS } : {})}
      className={cx(
        "absolute right-4 bottom-[max(1rem,var(--safe-area-inset-bottom))] z-[2] flex min-h-11 max-w-[calc(100%-2rem)] cursor-pointer items-center gap-2 rounded-full border border-line bg-card py-1 pr-4 pl-1 text-ui font-semibold text-ink shadow-pop press-feedback hover:bg-hover",
        FOCUS_RING,
      )}
      onClick={onOpen}
    >
      <span className="relative flex flex-none">
        <Sprite
          palette={who.palette}
          size="mini"
          pose={faceIn(live.data, tendy).pose}
          ahead={null}
        />
        {waits ? (
          <span
            data-waits-dot=""
            aria-hidden="true"
            className="absolute top-0 right-0 size-2.5 rounded-full bg-waits ring-2 ring-card"
          />
        ) : null}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </button>
  );
}

const COMPOSER = "[data-composer] textarea";

const HELD =
  "relative flex min-h-0 w-full flex-1 has-[[data-talk-press]]:[&>[data-settings]]:pb-24";

export function TalksBeside({
  beside,
  children,
}: {
  readonly beside: Beside | null;
  readonly children: ReactNode;
}) {
  const scroll = useScroll();
  const [held, setHeld] = useState<HTMLDivElement | null>(null);
  const width = useSizeOf(held, scroll.size).width;
  const phone = usePhoneApp();
  // The sidebar narrows the pane. A sheet covers the entire shell.
  const shell = phone
    ? (held?.closest<HTMLElement>("[data-shell]") ?? null)
    : null;
  const shellWidth = useSizeOf(shell, scroll.size).width;
  const sheet = phone && (shellWidth || width) < SHEET_BELOW_PX;
  return (
    <div ref={setHeld} className={HELD}>
      {children}
      {beside === null ? null : (
        <Seated beside={beside} width={width} sheet={sheet} />
      )}
    </div>
  );
}

function Seated({
  beside: { tendy, talk, waits },
  width,
  sheet,
}: {
  readonly beside: Beside;
  readonly width: number;
  readonly sheet: boolean;
}) {
  const live = useLive();
  const [open, setOpen] = useState(false);
  const press = useRef<HTMLButtonElement | null>(null);
  const opened = useRef<HTMLDivElement | null>(null);
  const moves = useRef<"field" | "press" | null>(null);
  useLayoutEffect(() => {
    const to = moves.current;
    moves.current = null;
    if (to === "press") press.current?.focus({ preventScroll: true });
    if (to === "field")
      opened.current
        ?.querySelector<HTMLElement>(COMPOSER)
        ?.focus({ preventScroll: true });
  }, [open]);
  const port = useSettingsPort();
  const notice = port.kind === "open" ? port.notice : null;
  useLayoutEffect(() => {
    if (notice?.tendy !== tendy || width === 0) return;
    if (width < FITS_PX && !open) {
      moves.current = "field";
      setOpen(true);
    }
    notice.opened();
  }, [notice, tendy, width, open]);
  const planted = tendyIn(live.data, tendy);
  const who = whoIn(live.data, tendy);
  if (planted === null || who === null) return null;
  const kept: Kept = {
    tendy: planted,
    name: shownNameOf(live.data, planted),
    who,
  };
  const fold = (): void => {
    moves.current = "press";
    setOpen(false);
  };
  const unfold = (): void => {
    moves.current = "field";
    setOpen(true);
  };
  const escaped = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    fold();
  };
  const talking = `Talking to ${kept.name}`;
  if (width >= FITS_PX)
    return (
      <aside
        aria-label={talking}
        data-settings-talk=""
        className="flex w-[22rem] flex-none flex-col overflow-hidden border-l border-line bg-chrome"
      >
        <Column kept={kept} talk={talk} fold={null} />
      </aside>
    );
  if (!open)
    return (
      <FoldedPress kept={kept} waits={waits} press={press} onOpen={unfold} />
    );
  if (sheet)
    return (
      <ModalLayer
        dismiss={fold}
        className="fixed inset-0 z-[var(--z-dialog)] flex items-end bg-scrim"
        onKeyDown={escaped}
      >
        <ModalPanel
          ref={opened}
          initialFocus={() =>
            opened.current?.querySelector<HTMLElement>(COMPOSER) ?? null
          }
          role="dialog"
          aria-modal="true"
          aria-label={talking}
          className="flex h-[78dvh] w-full flex-col overflow-hidden rounded-t-palette bg-surface"
        >
          <Column kept={kept} talk={talk} fold={fold} />
        </ModalPanel>
      </ModalLayer>
    );
  return (
    <div
      ref={opened}
      role="dialog"
      aria-modal="false"
      aria-label={talking}
      className="absolute inset-y-0 right-0 z-[2] flex w-[min(24rem,100%)] flex-col overflow-hidden border-l border-line bg-surface shadow-pop covers-in"
      onKeyDown={escaped}
    >
      <Column kept={kept} talk={talk} fold={fold} />
    </div>
  );
}
