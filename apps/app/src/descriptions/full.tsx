import { useLayoutEffect, type ReactNode, type RefObject } from "react";

import { cx } from "../kit/icons";
import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import {
  focusKept,
  useCover,
  useEscapeClosesOnTop,
} from "../kit/use-overlay-focus";
import { NoticeOver } from "../talks/notice-over";
import { ROOM_DOWN, ROOM_START } from "../window-room";
import { AloneContext } from "./alone";
import { BackHead } from "./back-head";

/** Nothing behind can be reached while it covers the window: WebKit's Tab passes over a button, and a page drawn again takes the focus with it, so a trap on the keys alone lets it out. */
const useAloneInWindow = (cover: RefObject<HTMLElement | null>): void => {
  useLayoutEffect(() => {
    // On touch it is a sheet, which is not here yet and keeps the focus itself.
    if (cover.current === null) return;
    const behind = [...document.body.children].filter(
      (one) => !one.contains(cover.current) && !one.hasAttribute("inert"),
    );
    behind.forEach((one) => one.setAttribute("inert", ""));
    return () => behind.forEach((one) => one.removeAttribute("inert"));
  }, [cover]);
};

/** A page over the whole window, with the way back always in sight: a page's own document keeps the keys pressed in it. */
export function FullScreen({
  name,
  onClose,
  children,
}: {
  readonly name: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const cover = useCover("button", onClose);
  useAloneInWindow(cover.ref);
  const keys = useEscapeClosesOnTop(cover.ref, onClose);
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] flex"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label={name}
        data-full-screen=""
        className="relative flex h-dvh max-h-full w-full flex-col bg-paper text-ink"
        onClick={(event) => event.stopPropagation()}
      >
        <BackHead
          name={name}
          onClose={onClose}
          look={cx("pe-2", ROOM_DOWN, ROOM_START)}
        />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            role="group"
            aria-label={name}
            tabIndex={0}
            className="peer flex min-h-0 flex-1 flex-col overflow-auto outline-none"
            onKeyDown={keys}
          >
            <AloneContext.Provider value={true}>
              {children}
            </AloneContext.Provider>
          </div>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-accent"
          />
        </div>
        <NoticeOver />
        <span
          tabIndex={0}
          aria-hidden="true"
          data-focus-back=""
          onFocus={() =>
            focusKept(
              cover.ref.current?.querySelector<HTMLElement>(
                "[data-full-screen] button",
              ),
            )
          }
        />
      </ModalPanel>
    </ModalLayer>
  );
}
