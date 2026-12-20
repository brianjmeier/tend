import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { cx } from "./kit/icons";

export const DRAGS = "deep";

export const ROOM_DOWN =
  "min-h-[max(var(--spacing-head),var(--lights-down,0px))]";

export const ROOM_START = "ps-[max(--spacing(1.5),var(--lights-across,0px))]";

export const ROOM_START_IN_SIDE =
  "ps-[max(0px,calc(var(--lights-across,0px)-var(--spacing-side-in)))]";

const PAGE_STRIP = "min-h-[var(--lights-down,0px)] flex-none";

const FRAME_STRIP = `flex min-h-[var(--lights-down,0px)] flex-none flex-col justify-center gap-1.5 bg-chrome py-3 pe-1.5 ${ROOM_START} empty:hidden`;

const UNDER_A_NOTICE =
  "[[data-window-strip]:not(:empty)+&]:[--lights-across:0px] [[data-window-strip]:not(:empty)+&]:[--lights-down:0px]";

const IN_THE_PAGE = "flex flex-col gap-1.5 px-1.5 py-3 empty:hidden";

type Top = {
  readonly into: HTMLElement | null;
  readonly take: () => () => void;
};

const TopOfTheWindow = createContext<Top | null>(null);

export function WindowRoom({ children }: { readonly children: ReactNode }) {
  const [into, setInto] = useState<HTMLElement | null>(null);
  const [takers, setTakers] = useState(0);
  const take = useCallback(() => {
    setTakers((was) => was + 1);
    return () => setTakers((was) => was - 1);
  }, []);
  const top = useMemo(() => ({ into, take }), [into, take]);
  return (
    <div data-window="" className="flex h-dvh flex-col bg-paper touch:h-full">
      <div
        ref={setInto}
        data-window-strip=""
        data-notices=""
        data-ground="chrome"
        data-tauri-drag-region={DRAGS}
        className={takers > 0 ? FRAME_STRIP : PAGE_STRIP}
      />
      <div
        data-window-page=""
        className={cx(
          "relative flex min-h-0 flex-1 flex-col overflow-y-auto",
          UNDER_A_NOTICE,
        )}
      >
        <TopOfTheWindow.Provider value={top}>
          {children}
        </TopOfTheWindow.Provider>
      </div>
    </div>
  );
}

export type Above = "in the strip" | "in the page";

function InTheStrip({ children }: { readonly children: ReactNode }) {
  const top = useContext(TopOfTheWindow);
  if (top === null)
    throw new Error(
      "The frame is drawn outside the window that gives it its top.",
    );
  const { into, take } = top;
  useLayoutEffect(() => take(), [take]);
  return into === null ? null : createPortal(children, into);
}

export function AboveTheFrame({
  at,
  children,
}: {
  readonly at: Above;
  readonly children: ReactNode;
}) {
  if (at === "in the strip") return <InTheStrip>{children}</InTheStrip>;
  return (
    <div data-notices="" className={IN_THE_PAGE}>
      {children}
    </div>
  );
}
