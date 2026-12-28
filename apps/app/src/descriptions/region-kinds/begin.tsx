import { useRef, useState, type SyntheticEvent } from "react";

import type { TendyId } from "../../../../../packages/protocol/src/index";
import { cx, Icon } from "../../kit/icons";
import { useOffered } from "../../kit/offered";
import { pressClass } from "../../kit/primitives";
import { usePresses } from "../presses";

type Beginning =
  | { readonly kind: "rests" }
  | { readonly kind: "asked" }
  | { readonly kind: "refused"; readonly why: string };

const keep = (event: SyntheticEvent) => event.stopPropagation();

/** Begins a draft on what its cards say. */
export function Begin({
  tendy,
  name,
  waits,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  /** Whether a begin already waits for a link, which its card says. */
  readonly waits: boolean;
}) {
  const { ask } = usePresses();
  const offered = useOffered().beginTendies;
  const [beginning, setBeginning] = useState<Beginning>({ kind: "rests" });
  const asking = useRef(false);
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
        disabled={asked || waits}
        className={cx(pressClass("primary"), "touch:min-h-11")}
        onClick={() => void begin()}
      >
        <Icon name="play" size={14} />
        Begin
      </button>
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
