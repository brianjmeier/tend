import type { ReactNode } from "react";

import type { IconName } from "./icons";
import { Icon } from "./icons";
import { ModalForm, ModalLayer } from "./modal-layer";
import { useCover } from "./use-overlay-focus";
import { Press, labelledPress, type PressKind } from "./primitives";

declare const ANSWERED: unique symbol;

export type Confirmed = { readonly [ANSWERED]: true };

const CONFIRMED = {} as Confirmed;

export function Confirm({
  title,
  children,
  verb,
  icon,
  press,
  onConfirm,
  onCancel,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly verb: string;
  readonly icon: IconName;
  readonly press: Extract<PressKind, "primary" | "danger">;
  readonly onConfirm: ((confirmed: Confirmed) => void) | null;
  readonly onCancel: () => void;
}) {
  const cover = useCover("input, button", onCancel);
  return (
    <ModalLayer
      over="window"
      dismiss={onCancel}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] dims-in grid place-items-center bg-scrim"
    >
      <ModalForm
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="covers-in flex max-h-[calc(100dvh-32px)] w-[360px] max-w-[calc(100vw-32px)] flex-col rounded-palette p-4 floating"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm?.(CONFIRMED);
        }}
      >
        <div className="text-pane-title font-semibold text-ink">{title}</div>
        <div className="mt-1 min-h-0 overflow-y-auto text-ui text-muted [overflow-wrap:anywhere]">
          {children}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Press kind="quiet" icon="x" onClick={onCancel}>
            Cancel
          </Press>
          <button
            type="submit"
            disabled={onConfirm === null}
            className={labelledPress(press)}
          >
            <Icon name={icon} size={14} />
            {verb}
          </button>
        </div>
      </ModalForm>
    </ModalLayer>
  );
}
