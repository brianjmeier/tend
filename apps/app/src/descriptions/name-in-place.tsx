import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Acts } from "../../../../packages/view/src/index";
import { useOffered } from "../kit/offered";
import { FOCUS_RING, TYPED } from "../kit/primitives";
import { cx } from "../kit/icons";
import { Tip } from "../kit/tip";
import { printedFor } from "../shell/keys";

const LEAVING_KEEPS = true;

export const HEAD_SPOT = "head";

export const sideSpot = (tendy: TendyId): string => `side:${tendy}`;

export const lineSpot = (tendy: TendyId): string => `line:${tendy}`;

export type Renaming = {
  readonly tendy: TendyId;
  readonly spot: string;
  readonly refusal: string | null;
};

export type Named = { readonly renaming: Renaming | null };

export const Naming = createContext<Named | null>(null);

const useRenamingAt = (tendy: TendyId, spot: string): Renaming | null => {
  const named = useContext(Naming);
  if (named === null)
    throw new Error(
      "Which name is being renamed is handed in where it is drawn.",
    );
  const { renaming } = named;
  return renaming !== null && renaming.tendy === tendy && renaming.spot === spot
    ? renaming
    : null;
};

const stopped = (event: { readonly stopPropagation: () => void }) =>
  event.stopPropagation();

const noWordPicked = (event: MouseEvent) => {
  if (event.detail > 1) event.preventDefault();
};

function NameField({
  tendy,
  name,
  renaming,
  act,
  onKeyed,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  readonly renaming: Renaming;
  readonly act: Acts;
  readonly onKeyed: (keyed: boolean) => void;
}) {
  const [value, setValue] = useState(name);
  const box = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, []);
  const sent = useRef(name);
  const named = (kept: string) => {
    sent.current = kept;
    void act({ kind: "name", tendy, name: kept });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    stopped(event);
    if (event.key === "Enter" || event.key === "Escape") onKeyed(true);
    if (event.key === "Enter") named(value.trim());
    if (event.key === "Escape") named(name);
  };
  const refusal = value.trim() === sent.current ? renaming.refusal : null;
  useEffect(() => {
    const field = box.current;
    if (
      renaming.refusal === null ||
      field === null ||
      field.ownerDocument.activeElement === field
    )
      return;
    named(name);
  }, [renaming]);
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-2">
      <input
        ref={box}
        {...TYPED}
        aria-label="Tendy name"
        value={value}
        size={Math.max(value.length, name.length, 1)}
        className={cx(
          "min-w-0 max-w-full shrink-0 select-text rounded-press border border-line-strong bg-card px-1 font-[inherit] text-[length:inherit] text-ink [field-sizing:content]",
          FOCUS_RING,
        )}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        onPointerDown={stopped}
        onClick={stopped}
        onDoubleClick={stopped}
        onBlur={(event) => {
          event.currentTarget.scrollLeft = 0;
          onKeyed(false);
          named(LEAVING_KEEPS ? value.trim() : name);
        }}
      />
      {refusal === null ? null : (
        <span
          role="alert"
          className="text-meta font-normal text-red [overflow-wrap:anywhere]"
        >
          {refusal}
        </span>
      )}
    </span>
  );
}

export function NameInPlace({
  tendy,
  name,
  spot,
  act,
  children,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  readonly spot: string;
  readonly act: Acts;
  readonly children: ReactNode;
}) {
  const offers = useOffered();
  const renaming = useRenamingAt(tendy, spot);
  if (!offers.tendTendies) return <span>{children}</span>;
  if (renaming !== null)
    return (
      <NameField
        tendy={tendy}
        name={name}
        renaming={renaming}
        act={act}
        onKeyed={() => {}}
      />
    );
  return (
    <span
      data-name-in-place={spot}
      onMouseDown={noWordPicked}
      onDoubleClick={(event) => {
        stopped(event);
        void act({ kind: "rename", tendy, spot });
      }}
    >
      {children}
    </span>
  );
}

const NAME_PRESS = cx(
  "cursor-text rounded-press border-0 bg-transparent p-0 text-left font-[inherit] leading-7 text-[length:inherit] text-inherit touch:min-h-11 [overflow-wrap:anywhere]",
  FOCUS_RING,
);

export function NamePress({
  tendy,
  name,
  spot,
  act,
  children,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  readonly spot: string;
  readonly act: Acts;
  readonly children: ReactNode;
}) {
  const offers = useOffered();
  const renaming = useRenamingAt(tendy, spot);
  const press = useRef<HTMLButtonElement | null>(null);
  const keyed = useRef(false);
  useEffect(() => {
    if (renaming !== null || !keyed.current) return;
    keyed.current = false;
    press.current?.focus();
  }, [renaming]);
  if (!offers.tendTendies) return <span>{children}</span>;
  if (renaming !== null)
    return (
      <NameField
        tendy={tendy}
        name={name}
        renaming={renaming}
        act={act}
        onKeyed={(was) => void (keyed.current = was)}
      />
    );
  const renamed = (event: MouseEvent) => {
    stopped(event);
    void act({ kind: "rename", tendy, spot });
  };
  const words = `Rename ${name}`;
  return (
    <Tip detail={null} text={words} keys={printedFor("rename", "none")}>
      <button
        ref={press}
        type="button"
        aria-label={words}
        data-name-in-place={spot}
        className={NAME_PRESS}
        onMouseDown={noWordPicked}
        onDoubleClick={renamed}
        onClick={renamed}
      >
        {children}
      </button>
    </Tip>
  );
}
