import { useId, useRef, useState, type SyntheticEvent } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { cx, Icon } from "./icons";
import { useOffered } from "./offered";
import { pressClass } from "./primitives";
import type { Data } from "../../../../packages/view/src/index";
import { beginWaits } from "../../../../packages/view/src/waiting";
import { usePresses } from "../descriptions/presses";
import { nothingWritten } from "../descriptions/writing";

type Beginning =
  | { readonly kind: "rests" }
  | { readonly kind: "asked" }
  | { readonly kind: "refused"; readonly why: string };

const keep = (event: SyntheticEvent) => event.stopPropagation();

const NOTHING_WRITTEN = "Nothing is written on it yet";

/** Begins a draft on what its cards say. */
export function Begin({
  tendy,
  name,
  data,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  readonly data: Pick<Data, "waiting" | "descriptions">;
}) {
  const { ask } = usePresses();
  const offered = useOffered().beginTendies;
  const [beginning, setBeginning] = useState<Beginning>({ kind: "rests" });
  const asking = useRef(false);
  const why = useId();
  const begin = async () => {
    if (asking.current) return;
    asking.current = true;
    setBeginning({ kind: "asked" });
    const answer = await ask({ kind: "beginTendy", tendy }).catch(
      (error: unknown) => ({ kind: "refused", why: String(error) }) as const,
    );
    if (answer.kind === "sent") return;
    asking.current = false;
    setBeginning(answer.kind === "waits" ? { kind: "rests" } : answer);
  };
  if (!offered) return null;
  const asked = beginning.kind === "asked";
  const blank = nothingWritten(data, tendy);
  return (
    <div
      data-begin={tendy}
      className="relative z-[1] flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
      onClick={keep}
      onKeyDown={keep}
    >
      <button
        type="button"
        aria-label={`Begin ${name}`}
        aria-busy={asked || undefined}
        aria-describedby={blank ? why : undefined}
        disabled={asked || beginWaits(data, tendy) || blank}
        className={cx(pressClass("primary"), "touch:min-h-11")}
        onClick={() => void begin()}
      >
        <Icon name="play" size={14} />
        Begin
      </button>
      {blank ? (
        <p id={why} className="m-0 min-w-0 text-meta text-muted">
          {NOTHING_WRITTEN}
        </p>
      ) : null}
      {beginning.kind === "refused" ? (
        <p
          role="status"
          className="m-0 min-w-0 flex-1 basis-40 text-meta text-red [overflow-wrap:anywhere]"
        >
          {beginning.why}
        </p>
      ) : null}
    </div>
  );
}
