import { useRef, useState } from "react";

import type {
  Act,
  TroubleShown,
  TroubleView,
  WaitingLine,
} from "../../../../packages/view/src/index";
import { usePresses } from "../descriptions/presses";
import { cx, Icon } from "../kit/icons";
import { Loader } from "../kit/loader";
import { FACT } from "../kit/list-row";
import { useOffered } from "../kit/offered";
import { FOCUS_RING, pressClass } from "../kit/primitives";

function TroubleLine({
  trouble,
}: {
  readonly trouble: Extract<TroubleShown, { readonly kind: "state" }>;
}) {
  const offers = useOffered();
  const acts = offers.unstallTendies ? trouble.acts : [];
  return (
    <div
      data-trouble={trouble.who}
      data-stop=""
      data-need=""
      tabIndex={0}
      aria-label={`${trouble.who}: ${trouble.words}`}
      className={cx(
        "flex min-h-8 min-w-0 flex-wrap items-center gap-2 rounded-press py-1 text-ui",
        FOCUS_RING,
      )}
    >
      <span className="flex w-[30px] flex-none justify-center text-amber">
        <Icon name="wrench" size={14} />
      </span>
      <b className="ml-1 flex-none font-medium text-ink">{trouble.who}</b>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-amber">
        {trouble.words}
      </span>
      {acts.length === 0 ? null : (
        <span className="flex flex-none gap-2">
          {acts.map((one) => (
            <TroublePress key={one.word} word={one.word} act={one.act} />
          ))}
        </span>
      )}
    </div>
  );
}

function TroublePress({
  word,
  act,
}: {
  readonly word: string;
  readonly act: Act;
}) {
  const { going, press } = usePressedOnce();
  return (
    <button
      type="button"
      aria-busy={going || undefined}
      className={pressClass("ghost")}
      onClick={() => press(act)}
    >
      {going ? (
        <span className="-mx-[3px] inline-flex">
          <Loader />
        </span>
      ) : null}
      {word}
    </button>
  );
}

type PressedOnce = {
  readonly going: boolean;
  readonly press: (chosen: Act) => void;
};

const usePressedOnce = (): PressedOnce => {
  const act = usePresses().send;
  const latch = useRef(false);
  const [going, setGoing] = useState(false);
  const press = (chosen: Act) => {
    if (latch.current) return;
    latch.current = true;
    setGoing(true);
    Promise.resolve(act(chosen)).catch(() => {
      latch.current = false;
      setGoing(false);
    });
  };
  return { going, press };
};

export function WaitingCallLine({ line }: { readonly line: WaitingLine }) {
  const offers = useOffered();
  const { going, press } = usePressedOnce();
  const refused = line.refused;
  return (
    <div
      data-waiting-call={line.key}
      data-refused={refused === null ? undefined : ""}
      className="flex min-w-0 items-start gap-2 py-2 text-ui"
    >
      <span
        className={cx(
          "flex h-[24px] w-[30px] flex-none items-center justify-center",
          refused === null ? "text-faint" : "text-amber",
        )}
      >
        <Icon name={refused === null ? "clock" : "x"} size={14} />
      </span>
      <span className="flex min-h-[24px] min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <span className="min-w-0 font-medium text-ink">{line.what}</span>
        {refused === null ? (
          <span className="min-w-0 text-meta text-muted">
            Waits for the link to {line.machine}
          </span>
        ) : (
          <span role="alert" className="min-w-0 text-meta text-amber">
            Refused on {line.machine}: {refused}
          </span>
        )}
        <span className={cx(FACT, "flex-none")}>{line.since}</span>
      </span>
      {offers.dropWaiting ? (
        <button
          type="button"
          aria-label={`Drop ${line.what}`}
          aria-busy={going || undefined}
          className={cx(pressClass("ghost"), "flex-none")}
          onClick={() => press(line.drop)}
        >
          {going ? (
            <span className="-mx-[3px] inline-flex">
              <Loader />
            </span>
          ) : (
            <Icon name="trash" size={14} />
          )}
          Drop
        </button>
      ) : null}
    </div>
  );
}

export function TroubleCard({ trouble }: { readonly trouble: TroubleView }) {
  const { shown } = trouble.wants;
  return shown.kind === "state" ? (
    <TroubleLine trouble={shown} />
  ) : (
    <WaitingCallLine line={shown.line} />
  );
}
