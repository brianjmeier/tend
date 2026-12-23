import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import { PressButton } from "../kit/press-button";
import { KeyHint } from "../shell/key-hint";
import { useCover } from "../kit/use-overlay-focus";
import type { Waiting } from "./next";

const TITLE = "Tend";

const whereWords = (waiting: Waiting): string =>
  waiting.top.id === waiting.asker.id
    ? `The next one is ${waiting.asker.name}'s.`
    : `The next one is ${waiting.asker.name}'s, in ${waiting.top.name}.`;

export type Here =
  | { readonly kind: "nothing" }
  | { readonly kind: "only"; readonly name: string }
  | { readonly kind: "last" };

const firstWords = (here: Here): string => {
  if (here.kind === "last") return "That was the last one here.";
  return here.kind === "nothing"
    ? "Nothing in this garden needs you."
    : `Only ${here.name} needs you here.`;
};

export function NextDialog({
  waiting,
  here,
  onGo,
  onStay,
}: {
  readonly waiting: Waiting | null;
  readonly here: Here;
  readonly onGo: (waiting: Waiting) => void;
  readonly onStay: () => void;
}) {
  const cover = useCover("button", onStay);
  return (
    <ModalLayer
      over="window"
      dismiss={onStay}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label={TITLE}
        className="flex w-[380px] max-w-[calc(100vw-32px)] flex-col gap-1 rounded-palette bg-surface p-4 text-ink shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="m-0 text-ui font-semibold">{firstWords(here)}</p>
        <p className="m-0 text-ui text-muted">
          {waiting === null
            ? "Nothing anywhere else does either."
            : whereWords(waiting)}
        </p>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {waiting === null ? null : (
            <PressButton
              look="primary"
              glyph="chevron_r"
              word="Go there"
              onPress={() => onGo(waiting)}
            >
              <KeyHint command="open" mods="none" />
            </PressButton>
          )}
          <PressButton look="ghost" glyph="x" word="Stay here" onPress={onStay}>
            <KeyHint command="out" mods="none" />
          </PressButton>
        </div>
      </ModalPanel>
    </ModalLayer>
  );
}
