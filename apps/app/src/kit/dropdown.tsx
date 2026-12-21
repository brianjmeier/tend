import { Drawer } from "@base-ui/react/drawer";
import { Popover } from "@base-ui/react/popover";
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import { useSheetBack } from "../screen/back";
import { SheetViewport } from "./modal-layer";
import { useOpener } from "./use-overlay-focus";

export type DropdownFrom =
  | { readonly kind: "press"; readonly press: ReactElement }
  | { readonly kind: "opener" };

export const fromOpener: DropdownFrom = { kind: "opener" };

export const fromPress = (press: ReactElement): DropdownFrom => ({
  kind: "press",
  press,
});

const WENT_ELSEWHERE: ReadonlySet<string> = new Set([
  "outside-press",
  "focus-out",
]);

const useFocusBackOnClose = (
  open: boolean,
  back: () => HTMLElement | null,
): ((wentElsewhere: boolean) => void) => {
  const elsewhere = useRef(false);
  const wasOpen = useRef(open);
  const backNow = useRef(back);
  backNow.current = back;
  const giveBack = (): void => {
    const target = backNow.current();
    if (
      wasOpen.current &&
      !elsewhere.current &&
      target !== null &&
      target.isConnected
    )
      target.focus();
  };
  useEffect(() => {
    if (!open) giveBack();
    wasOpen.current = open;
    elsewhere.current = false;
  }, [open]);
  useEffect(() => giveBack, []);
  return (wentElsewhere) => {
    elsewhere.current = wentElsewhere;
  };
};

export function Dropdown({
  from,
  open,
  onOpenChange,
  children,
}: {
  readonly from: DropdownFrom;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: (settled: boolean, sheet: boolean) => ReactNode;
}) {
  const opener = useOpener();
  const [settled, setSettled] = useState(false);
  const pressed = useRef<HTMLButtonElement | null>(null);
  const left = useFocusBackOnClose(open, () =>
    from.kind === "press" ? pressed.current : opener,
  );
  const sheet = useSheetBack(open ? () => onOpenChange(false) : null);
  if (sheet)
    return (
      <Drawer.Root
        open={open}
        onOpenChange={onOpenChange}
        onOpenChangeComplete={setSettled}
      >
        {from.kind === "press" ? (
          <Drawer.Trigger ref={pressed} render={from.press} />
        ) : null}
        <SheetViewport>{children(settled, true)}</SheetViewport>
      </Drawer.Root>
    );
  return (
    <Popover.Root
      open={open}
      modal={false}
      onOpenChange={(next, change) => {
        if (!next) left(WENT_ELSEWHERE.has(change.reason));
        onOpenChange(next);
      }}
      onOpenChangeComplete={setSettled}
    >
      {from.kind === "press" ? (
        <Popover.Trigger ref={pressed} render={from.press} />
      ) : null}
      {/* A retained positioner measures the empty popup. On reopen WebKit
          scrolls the page to the selected row before the popup can shift. */}
      {open ? (
        <Popover.Portal>
          <Popover.Positioner
            anchor={from.kind === "opener" ? opener : undefined}
            side="bottom"
            align="start"
            sideOffset={4}
            collisionPadding={8}
            collisionAvoidance={{ side: "flip", align: "shift" }}
            className="z-[var(--z-menu)]"
          >
            {children(settled, false)}
          </Popover.Positioner>
        </Popover.Portal>
      ) : null}
    </Popover.Root>
  );
}
