import { Drawer } from "@base-ui/react/drawer";
import {
  createContext,
  useContext,
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useSheetBack } from "../screen/back";
import { cx } from "./icons";

const SheetDismiss = createContext<(() => void) | null>(null);

export const useSheetDismiss = () => useContext(SheetDismiss);

export function SheetViewport({
  children,
  ...props
}: ComponentPropsWithRef<"div">) {
  return (
    <Drawer.Portal>
      <Drawer.Backdrop className="fixed inset-0 z-[var(--z-dialog)] dims-in bg-scrim" />
      <Drawer.Viewport
        {...props}
        data-sheet-viewport=""
        className="sheet-viewport z-[var(--z-dialog)]"
      >
        {children}
      </Drawer.Viewport>
    </Drawer.Portal>
  );
}

export function SheetHandle() {
  return (
    <div
      aria-hidden="true"
      data-sheet-handle=""
      className="absolute inset-x-0 top-0 flex h-5 touch-none justify-center pt-2"
    >
      <span className="h-1 w-10 rounded-full bg-line-strong" />
    </div>
  );
}

type SheetFocus = { readonly initialFocus?: () => HTMLElement | null };

function SheetSurface({
  panel,
  initialFocus,
  children,
}: {
  readonly panel: ReactElement;
  readonly children: ReactNode;
} & SheetFocus) {
  return (
    <Drawer.Popup
      render={panel}
      initialFocus={initialFocus}
      finalFocus={false}
      className="touch:bottom-sheet tablet:not-data-full-screen:max-w-[640px]!"
    >
      <SheetHandle />
      <Drawer.Content className="contents">{children}</Drawer.Content>
    </Drawer.Popup>
  );
}

export function ModalPanel({
  initialFocus,
  className,
  children,
  ...props
}: ComponentPropsWithRef<"div"> & SheetFocus) {
  const dismiss = useSheetDismiss();
  if (dismiss === null)
    return (
      <div {...props} className={cx(className, "touch:bottom-sheet")}>
        {children}
      </div>
    );
  return (
    <SheetSurface
      initialFocus={initialFocus}
      panel={<div {...props} className={className} />}
    >
      {children}
    </SheetSurface>
  );
}

export function ModalForm({
  children,
  ...props
}: ComponentPropsWithRef<"form">) {
  const dismiss = useSheetDismiss();
  if (dismiss === null) return <form {...props}>{children}</form>;
  return <SheetSurface panel={<form {...props} />}>{children}</SheetSurface>;
}

export function ModalLayer({
  dismiss,
  over,
  className,
  children,
  ...props
}: ComponentPropsWithRef<"div"> & {
  readonly dismiss: () => void;
  readonly over: "window" | "garden";
}) {
  const sheet = useSheetBack(dismiss);
  if (!sheet) {
    const layer = (
      <div {...props} className={cx(className, "touch:sheet-viewport")}>
        {children}
      </div>
    );
    return over === "window" ? createPortal(layer, document.body) : layer;
  }
  return (
    <Drawer.Root
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <SheetViewport {...props} onPointerDown={undefined} onClick={undefined}>
        <SheetDismiss.Provider value={dismiss}>
          {children}
        </SheetDismiss.Provider>
      </SheetViewport>
    </Drawer.Root>
  );
}
