import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";

import { FIELD } from "../kit/field";
import { cx, Icon } from "../kit/icons";
import { RING_ROUND } from "../kit/primitives";
import { Linked } from "../transcript/markdown";

export const SIGN_IN_AT = "Sign in at";

export const PASTE_HERE = "Paste…";

/** How a card's keys reach the field: the stop T lands on, its hint and its shortcut. */
export type FieldStop = {
  readonly marks: ComponentPropsWithoutRef<"div"> & {
    readonly [data: `data-${string}`]: string | number | undefined;
  };
  readonly hint: ReactNode;
  readonly shortcut: string;
};

export type MaskedFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onEnter: () => void;
  readonly held: boolean;
  readonly stop: FieldStop | null;
};

export function MaskedField({
  label,
  value,
  onChange,
  onEnter,
  held,
  stop,
}: MaskedFieldProps) {
  const id = useId();
  return (
    <div
      {...stop?.marks}
      className={cx(
        "flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5",
        stop === null ? "" : RING_ROUND,
      )}
    >
      <label
        htmlFor={id}
        className="flex min-w-[180px] flex-1 items-start gap-1.5 break-words text-row-title font-semibold text-ink"
      >
        <span className="mt-[calc(0.5lh-6.5px)] flex flex-none">
          <Icon name="key" size={13} />
        </span>
        <span className="min-w-0">
          <Linked text={label} />
        </span>
      </label>
      {stop?.hint}
      <input
        id={id}
        type="password"
        aria-keyshortcuts={stop?.shortcut}
        autoComplete="off"
        spellCheck={false}
        placeholder={PASTE_HERE}
        disabled={held}
        className={cx(
          FIELD,
          "min-w-[200px] flex-1 font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint",
        )}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onPaste={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onEnter();
        }}
      />
    </div>
  );
}

/** One sign-in as the person finishes it, on a card or in Settings: the field for what its page gives them, and its page. */
export function SignInPart({
  url,
  ...field
}: MaskedFieldProps & { readonly url: string }) {
  return (
    <div data-sign-in-part="" className="flex min-w-0 flex-col gap-2">
      <MaskedField {...field} />
      <p className="m-0 text-ui text-ink">
        {SIGN_IN_AT}{" "}
        <span className="font-mono text-fact [overflow-wrap:anywhere]">
          <Linked text={url} />
        </span>
      </p>
    </div>
  );
}
