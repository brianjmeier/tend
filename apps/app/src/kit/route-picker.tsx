import { Drawer } from "@base-ui/react/drawer";
import { Popover } from "@base-ui/react/popover";
import { useRef, type ComponentPropsWithRef, type ReactNode } from "react";
import {
  OWN_SIGN_IN,
  type ProviderChoice,
  type Effort,
  type ModelOptions,
  type ModelId,
  type Pickable,
  type KeptModels,
  type PicksOf,
  type PickEntry,
  type ProgramName,
  type RecentModel,
} from "../../../../packages/protocol/src/index";
import { Dropdown, type DropdownFrom } from "./dropdown";
import {
  ProviderPicker,
  providerWords,
  type ApplyChoice,
} from "./provider-picker";
import { GlyphPress } from "./glyph-press";
import { SheetHandle } from "./modal-layer";
import { cx, Icon, type IconName } from "./icons";
import { labelledPress, type PressKind } from "./primitives";
import { ProgramMark } from "./program-mark";
import { useOverlayFocus } from "./use-overlay-focus";
export type Picks =
  | { readonly kind: "reading" }
  | {
      readonly kind: "read";
      readonly pickable: Pickable;
      readonly options: ModelOptions;
      readonly readFor: ReadonlyMap<ProgramName, PicksOf>;
    }
  | { readonly kind: "refused"; readonly why: string };

export type PickerOpens =
  | { readonly kind: "route" }
  | {
      readonly kind: "effort";
      readonly program: ProgramName;
      readonly model: ModelId;
      readonly effort: Effort | null;
    };

export const READING: Picks = { kind: "reading" };

export const entriesOf = (picks: Picks): readonly PickEntry[] =>
  picks.kind === "read" ? picks.pickable.entries : [];

export const OPENS_ON_ROUTE: PickerOpens = { kind: "route" };

export type Recents = {
  readonly read: () => Promise<readonly RecentModel[]>;
  readonly note: (model: RecentModel) => void;
};

export type AskedAgain = {
  readonly picks: Picks;
  readonly notice: string | null;
};

export type AskAgain = (
  of: PicksOf,
  program: ProgramName,
) => Promise<AskedAgain>;

export type PickerHost = {
  readonly recents: Recents;
  readonly askAgain: AskAgain;
};

export function ChosenRoute({
  kind,
  words,
}: {
  readonly kind: string | null;
  readonly words: string;
}) {
  return (
    <>
      <ProgramMark kind={kind} size={14} />
      <span className="min-w-0 whitespace-normal break-words text-left">
        {words}
      </span>
    </>
  );
}

export const failedLast = (models: KeptModels): boolean =>
  models.failed !== null &&
  (models.listed === null || models.failed.at >= models.listed.at);

const RETURNED_BY_THE_DROPDOWN = (): boolean => false;

export function PickerPress({
  kind,
  icon,
  children,
  ...given
}: {
  readonly kind: PressKind;
  readonly icon: IconName;
  readonly children: ReactNode;
} & Omit<ComponentPropsWithRef<"button">, "children" | "className">) {
  return (
    <button
      type="button"
      {...given}
      className={cx(
        labelledPress(kind),
        "max-w-full data-[popup-open]:bg-selected",
      )}
    >
      <Icon name={icon} size={14} />
      {children}
    </button>
  );
}

type ModelMenuProps = {
  readonly from: DropdownFrom;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly picks: Picks;
  readonly value: (options: ModelOptions) => ProviderChoice | null;
  readonly save: ApplyChoice;
  readonly roleName: string;
  readonly scope: string | null;
  readonly title: string;
  readonly onSettings: (() => void) | null;
  readonly opens: PickerOpens;
};
export function ModelMenu({
  from,
  open,
  onOpenChange,
  ...props
}: ModelMenuProps) {
  return (
    <Dropdown from={from} open={open} onOpenChange={onOpenChange}>
      {(_, sheet) => (
        <ModelPicker
          {...props}
          sheet={sheet}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dropdown>
  );
}

function ModelPicker({
  picks,
  save,
  roleName,
  scope,
  value,
  sheet,
  onClose,
  title,
  onSettings,
  opens,
}: Omit<ModelMenuProps, "from" | "open" | "onOpenChange"> & {
  sheet: boolean;
  onClose: () => void;
}) {
  const options = picks.kind === "read" ? picks.options : null;
  const root = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(
    root,
    opens.kind === "effort"
      ? '[aria-pressed="true"]'
      : '[data-order-panel="model"]',
    RETURNED_BY_THE_DROPDOWN,
  );
  const Popup = sheet ? Drawer.Popup : Popover.Popup;
  const Body = sheet ? Drawer.Content : "div";
  return (
    <Popup
      ref={root}
      tabIndex={-1}
      aria-modal={sheet || undefined}
      onKeyDown={trap}
      aria-label={title}
      data-route-picker=""
      initialFocus={false}
      finalFocus={false}
      className={cx(
        "flex min-h-0 flex-col overflow-hidden floating outline-none",
        sheet
          ? "bottom-sheet max-h-[90dvh] tablet:max-w-[640px]"
          : "pops-in max-h-[min(540px,var(--available-height))] w-[460px] max-w-[calc(100vw-16px)] rounded-palette",
      )}
    >
      <div className="flex min-h-11 items-center gap-3 border-b border-line px-3 text-ui font-semibold text-ink">
        {sheet ? (
          <>
            <SheetHandle />
            <Drawer.Title className="m-0 min-w-0 flex-1 truncate text-ui">
              {title}
            </Drawer.Title>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">{title}</span>
        )}
        <GlyphPress
          glyph="x"
          words="Close"
          keys="Esc"
          look="square"
          current={false}
          disabled={false}
          onPress={onClose}
        />
      </div>
      <Body className="flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain p-3">
        {options ? (
          <>
            {options.current && (
              <p className="m-0 break-words text-meta text-muted">
                {options.temporary ? "Running this turn" : "Running"} ·{" "}
                {[
                  providerWords(options, {
                    program: options.current.program,
                    credential: options.current.credential ?? OWN_SIGN_IN,
                  }).via,
                  options.current.modelShown ?? options.current.model,
                  options.current.effort,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            {!scope && !options.current && (
              <p className="m-0 text-meta text-muted">Not running</p>
            )}
            {options.issue && (
              <p role="status" className="m-0 text-meta text-amber">
                {options.issue}
              </p>
            )}
            <ProviderPicker
              roleName={roleName}
              scope={scope ?? undefined}
              options={options}
              value={value(options)}
              cleared={null}
              initialEffort={opens.kind === "effort"}
              save={save}
              close={onClose}
            />
          </>
        ) : (
          <p role="status" className="text-ui text-muted">
            {picks.kind === "reading"
              ? "Reading models…"
              : picks.kind === "refused"
                ? picks.why
                : "No provider catalog available."}
          </p>
        )}
        {onSettings && (
          <button
            type="button"
            className={labelledPress("ghost")}
            onClick={onSettings}
          >
            Open the garden's settings
          </button>
        )}
      </Body>
    </Popup>
  );
}
