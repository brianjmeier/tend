import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { placedIn } from "../../../../../../packages/kit/src/index";
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar";
import { Outlet } from "../../../../../../packages/kit/src/parts/outlet/outlet";
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar";
import { Shell } from "../../../../../../packages/kit/src/parts/shell/shell";
import { cx } from "../../../kit/icons";
import { useTouched } from "../../../screen/on-screen";
import { useScroll } from "../../../transcript/scroll";
import { DRAGS, ROOM_DOWN, ROOM_START } from "../../../window-room";
import { useFrame, type FrameScreen, type Side } from "../../frame-state";
import { footOf, useLive } from "../../live";
import { drawnFrame, Nothing } from "../drawing";
import { useSeats } from "../../seats";

const COVERING: ReadonlySet<string> = new Set([
  "Overlay",
  "Sheet",
  "Confirm",
  "Menu",
  "Combobox",
  "Toast",
]);

const PLACED: ReadonlySet<string> = new Set([Sidebar.name, Bar.name]);

const partOf = (child: unknown): string => placedIn(child)?.part ?? "";

const WIDE_FROM = 720;

const FOLDS_UNDER = 720;

const BAND_BESIDE_SIDE: Readonly<
  Record<FrameScreen, Readonly<Record<Side, string>>>
> = {
  window: {
    "by width": "hidden @max-[720px]/shell:flex",
    turned: "hidden @max-[720px]/shell:flex",
  },
  touch: { "by width": "hidden @max-[720px]/shell:flex", turned: "flex" },
};

const CRUMBS_AT: Readonly<Record<FrameScreen, Readonly<Record<Side, string>>>> =
  {
    window: {
      "by width": "",
      turned:
        "@min-[720px]/shell:[&_[data-pane-top]]:ps-[max(14px,calc(var(--lights-across,0px)-(--spacing(1.5))))]",
    },
    touch: { "by width": "", turned: "" },
  };

type Band = { readonly at: string; readonly bars: ReactNode };

type Body = { readonly flush: boolean; readonly drawn: ReactNode };

type ShellRoom = {
  readonly unfold: HTMLElement | null;
  readonly narrow: boolean;
  readonly talkHead: HTMLElement | null;
  readonly holdTalkHead: (head: HTMLElement | null) => void;
};

const OUTSIDE_A_SHELL: ShellRoom = {
  unfold: null,
  narrow: false,
  talkHead: null,
  holdTalkHead: () => {},
};

const ShellRoomHeld = createContext<ShellRoom>(OUTSIDE_A_SHELL);

export const useShellRoom = (): ShellRoom => useContext(ShellRoomHeld);

function Framed({
  side,
  top,
  crumbs,
  body,
  foot,
  over,
  toast,
}: {
  readonly side: ReactNode;
  readonly top: Band;
  readonly crumbs: string;
  readonly body: Body;
  readonly foot: ReactNode | null;
  readonly over: ReactNode;
  readonly toast: ReactNode;
}) {
  const [unfold, setUnfold] = useState<HTMLElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [talkHead, holdTalkHead] = useState<HTMLElement | null>(null);
  const [folding, setFolding] = useState(false);
  const { side: shown, restSide } = useFrame();
  const barHolds = folding && shown === "by width";
  const shellRoom = useMemo(
    () => ({
      unfold,
      narrow,
      talkHead: barHolds ? talkHead : null,
      holdTalkHead,
    }),
    [unfold, narrow, talkHead, barHolds],
  );
  const mobile = useTouched();
  const scroll = useScroll();
  const room = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const element = room.current;
    if (element === null) return;
    const read = (): void =>
      setFolding(scroll.size(element).width <= FOLDS_UNDER);
    read();
    return scroll.resized(element, read);
  }, [scroll]);
  useLayoutEffect(() => {
    const element = room.current;
    if (element === null || shown !== "turned") return;
    const wideNow = (): boolean => scroll.size(element).width >= WIDE_FROM;
    const wide = wideNow();
    setNarrow(!wide);
    return scroll.resized(element, () => {
      if (wideNow() !== wide) restSide("width");
    });
  }, [scroll, shown, restSide]);
  return (
    <div ref={room} className="@container/shell h-full min-w-0">
      <div
        data-shell=""
        className={cx(
          "relative flex h-full min-w-0 bg-chrome text-chrome-ink",
          crumbs,
        )}
      >
        <ShellRoomHeld.Provider value={shellRoom}>
          <div
            data-shell-side=""
            data-ground="chrome"
            className="flex min-h-0 min-w-0 flex-none"
          >
            {side}
          </div>
          <div
            data-shell-column=""
            data-tauri-drag-region=""
            className="relative z-[1] flex min-h-0 min-w-0 flex-1 flex-col bg-chrome"
          >
            <div
              data-shell-top=""
              data-ground="chrome"
              data-tauri-drag-region={DRAGS}
              className={cx(
                "min-w-0 items-center gap-2 pr-1.5 @max-[720px]/shell:flex-wrap @max-[720px]/shell:gap-1.5",
                top.at,
                mobile
                  ? "min-h-11 border-b border-line px-2 [&_[data-glyph]]:size-5 [&_[data-pane-steps]_button[aria-disabled=true]]:hidden"
                  : cx(ROOM_DOWN, ROOM_START),
              )}
            >
              <div
                ref={setUnfold}
                data-shell-unfold=""
                className={cx("flex min-w-0 empty:hidden", mobile && "flex-1")}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1 empty:hidden @max-[720px]/shell:contents">
                {top.bars}
              </div>
            </div>
            <div
              data-shell-pane=""
              className={cx(
                "relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper text-ink",
                mobile
                  ? "tablet:rounded-l-[22px] tablet:border-l tablet:border-line"
                  : "mt-1.5 mr-1.5 mb-1.5 rounded-pane outline-1 -outline-offset-1 outline-chrome-edge @max-[720px]/shell:ml-1.5",
              )}
            >
              <div className="relative flex min-h-0 flex-1 flex-col">
                <main
                  data-shell-body=""
                  className={cx(
                    "min-h-0 flex-1 overflow-y-auto",
                    !body.flush && "px-6 py-5 @max-[560px]/shell:px-4",
                    body.flush && "flex flex-col",
                  )}
                >
                  {body.drawn}
                </main>
                <div
                  data-shell-toast=""
                  className="pointer-events-none absolute inset-x-0 top-[60%] bottom-3 z-[4] flex flex-col items-center justify-end gap-2 touch:bottom-16 touch:[[data-shell-pane]:has([data-board-dock])_&]:bottom-24"
                >
                  {toast}
                </div>
              </div>
              {foot === null ? null : (
                <div
                  data-shell-foot=""
                  className="relative z-[2] flex min-w-0 flex-col gap-2 border-t border-line bg-surface px-4 py-2.5 @max-[560px]/shell:px-3"
                >
                  {foot}
                </div>
              )}
            </div>
          </div>
        </ShellRoomHeld.Provider>
        {over}
      </div>
    </div>
  );
}

export const DrawnShell = drawnFrame(Shell, ({ props, held, kept }) => {
  const { side, screen } = useFrame();
  const footed = footOf(useLive()) !== null;
  const bars = kept(props.children, Bar);
  const sides = kept(props.children, Sidebar);
  const at = (place: "top" | "foot"): readonly ReactNode[] =>
    bars.filter((bar) => bar.props.at === place).map((bar) => bar.drawn);
  const feet = at("foot");
  const inBody = props.children.filter(
    (child) => !PLACED.has(partOf(child)) && !COVERING.has(partOf(child)),
  );
  return (
    <Framed
      side={sides.map((side) => side.drawn)}
      top={{
        at: sides.length === 0 ? "flex" : BAND_BESIDE_SIDE[screen][side],
        bars: at("top"),
      }}
      crumbs={sides.length === 0 ? "" : CRUMBS_AT[screen][side]}
      body={{
        flush:
          inBody.length > 0 &&
          inBody.every((child) => partOf(child) === Outlet.name),
        drawn: held(inBody) ?? <Nothing />,
      }}
      foot={footed && feet.length > 0 ? feet : null}
      over={held(props.children.filter((child) => COVERING.has(partOf(child))))}
      toast={useSeats().toast()}
    />
  );
});
