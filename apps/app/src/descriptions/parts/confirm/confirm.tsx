import { useId, type ReactNode } from "react";

import { Confirm } from "../../../../../../packages/kit/src/parts/confirm/confirm";
import { useSheetDismiss } from "../../../kit/modal-layer";
import { drawn } from "../drawing";
import { PressButton, type Acting } from "../../../kit/press-button";
import { Cover } from "../../place";

export const DIALOG = "[role=alertdialog]";

export function ConfirmCover({
  title,
  says,
  into,
  onClose,
  children,
}: {
  readonly title: string;
  readonly says: string;
  readonly into: string;
  readonly onClose: () => void;
  readonly children: (said: string) => ReactNode;
}) {
  const said = useId();
  return (
    <Cover
      name={title}
      role="alertdialog"
      into={into}
      surface="m-auto w-[360px] max-w-[calc(100vw-32px)] gap-1 p-4"
      onClose={onClose}
    >
      <h2 className="m-0 text-pane-title font-semibold wrap-anywhere text-ink">
        {title}
      </h2>
      <div id={said} className="flex flex-col gap-2 text-ui text-muted">
        {says.split("\n").map((line, at) => (
          <p key={at} className="m-0 wrap-anywhere">
            {line}
          </p>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {children(said)}
      </div>
    </Cover>
  );
}

function Cancel({ close }: { readonly close: Acting }) {
  const dismiss = useSheetDismiss();
  return (
    <PressButton
      look="plain"
      glyph="x"
      tells={
        dismiss === null ? close : { ...close, word: "Cancel", act: dismiss }
      }
    />
  );
}

export const DrawnConfirm = drawn(
  Confirm,
  ({ props: { question, says, glyph }, press }) => {
    const close = press("closes");
    return (
      <ConfirmCover
        title={question}
        says={says}
        into={DIALOG}
        onClose={close.act}
      >
        {(said) => (
          <>
            <Cancel close={close} />
            <PressButton
              look="primary"
              glyph={glyph}
              aria-describedby={said}
              tells={press("does")}
            />
          </>
        )}
      </ConfirmCover>
    );
  },
);
