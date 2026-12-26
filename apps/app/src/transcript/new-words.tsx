import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { Row } from "../../../../packages/protocol/src/index";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";
import { usePhoneVisibility, useVisibility } from "./visibility";

export type NewWords = {
  /** The first row said since the person last read to the end, where a line stands. */
  readonly from: number | null;
  /** More was said below while the person reads further up. */
  readonly below: boolean;
  /** The last row said that the person has read, to be kept with their place. */
  readonly read: number | null;
};

const NOTHING_NEW: NewWords = { from: null, below: false, read: null };

/** What a Tendy said on a phone that the person has not read. A talk being read at its end has nothing new. */
export const useNewWords = ({
  rows,
  following,
  readBefore,
}: {
  readonly rows: readonly Row[];
  readonly following: boolean;
  readonly readBefore: number | null;
}): NewWords => {
  const seen = usePhoneVisibility(useVisibility());
  const onPhone = seen !== null;
  const saidRows = useMemo(
    () =>
      onPhone
        ? rows.filter((one) => one.row.kind === "agent").map((one) => one.n)
        : [],
    [onPhone, rows],
  );
  const last = saidRows.at(-1) ?? null;
  const met = useRef(false);
  const [now, setNow] = useState<NewWords>({
    ...NOTHING_NEW,
    read: readBefore,
  });
  useLayoutEffect(() => {
    if (last === null) return;
    const first = !met.current;
    met.current = true;
    setNow((was) => {
      const read = was.read ?? (seen === "shown" ? last : null);
      const fresh =
        read === null ? null : (saidRows.find((one) => one > read) ?? null);
      const from =
        seen === "hidden"
          ? fresh
          : first || !following
            ? (was.from ?? fresh)
            : was.from;
      const next = {
        from,
        below: !following && fresh !== null,
        read: following && seen === "shown" ? last : read,
      };
      return next.from === was.from &&
        next.below === was.below &&
        next.read === was.read
        ? was
        : next;
    });
  }, [last, following, saidRows, seen]);
  return onPhone ? now : NOTHING_NEW;
};

export function NewWordsLine() {
  return (
    <div
      data-new-words=""
      className="flex items-center gap-2.5 pt-2 text-meta font-semibold text-accent-text after:h-px after:flex-1 after:bg-accent/55"
    >
      New
    </div>
  );
}

export function ToNewWords({ onPress }: { readonly onPress: () => void }) {
  return (
    <div className="flex flex-none justify-center py-1.5">
      <button
        type="button"
        data-to-new-words=""
        className={cx(
          "flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-ink pr-4 pl-4.5 text-ui font-semibold whitespace-nowrap text-paper dims-in",
          FOCUS_RING,
        )}
        onClick={onPress}
      >
        New words
        <Icon name="down" size={16} />
      </button>
    </div>
  );
}
