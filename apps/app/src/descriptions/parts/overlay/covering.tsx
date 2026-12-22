import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ModalLayer, ModalPanel } from "../../../kit/modal-layer";
import { cx } from "../../../kit/icons";
import { useCover } from "../../../kit/use-overlay-focus";
import { GardenCoverTarget } from "../../../shell/pane-id";

export type Hiding = { readonly hidden: boolean; readonly hide: () => void };

export const Hides = createContext<Hiding | null>(null);

const useHiding = (): Hiding => {
  const hiding = useContext(Hides);
  if (hiding === null)
    throw new Error(
      "Whether a garden's cover is hidden is handed in where the description is drawn.",
    );
  return hiding;
};

export type Covering = {
  readonly name: string;
  readonly role: "dialog" | "alertdialog";
  readonly into: string;
  readonly surface: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
};

export const SURFACE =
  "covers-in flex min-w-0 flex-col rounded-palette bg-card shadow-pop outline-none ring-1 ring-overlay-edge";

function CoverLayer({
  name,
  role,
  into,
  surface,
  onClose,
  children,
  garden,
}: Covering & { readonly garden: Hiding | null }) {
  const dismiss = () => {
    garden?.hide();
    onClose();
  };
  const cover = useCover(into, dismiss);
  if (garden?.hidden) return null;
  return (
    <ModalLayer
      dismiss={dismiss}
      over={garden === null ? "window" : "garden"}
      {...cover}
      data-dimmed={garden === null ? "window" : "garden"}
      className={cx(
        garden === null ? "fixed" : "absolute",
        "inset-0 z-[var(--z-dialog)] dims-in flex overflow-y-auto bg-scrim-strong p-4",
      )}
    >
      <ModalPanel
        role={role}
        aria-modal="true"
        aria-label={name}
        tabIndex={-1}
        className={cx(SURFACE, surface)}
      >
        {children}
      </ModalPanel>
    </ModalLayer>
  );
}

export function WindowCover(props: Covering) {
  return <CoverLayer {...props} garden={null} />;
}

export function GardenCover(props: Covering) {
  const target = useContext(GardenCoverTarget);
  const garden = useHiding();
  if (target === null) return null;
  const layer = <CoverLayer {...props} garden={garden} />;
  return target === undefined ? layer : createPortal(layer, target);
}
