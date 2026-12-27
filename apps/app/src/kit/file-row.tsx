import { useState } from "react";

import { cx, Icon } from "./icons";

export type FileStanding =
  | { readonly kind: "here" }
  | {
      readonly kind: "failed";
      /** Whether the file says so itself, or leaves it to the message it is in. */
      readonly aloud: boolean;
    }
  | {
      readonly kind: "going" | "waits" | "paused";
      /** How much of the file has arrived, of a hundred. */
      readonly part: number;
      /** What the progress is of, as a screen reader says it. */
      readonly doing: string;
    };

const ARC: Readonly<Record<"going" | "waits" | "paused", string>> = {
  going: "stroke-accent",
  waits: "stroke-faint",
  paused: "stroke-faint",
};

const SWEEP =
  "transition-transform duration-glide ease-out motion-reduce:transition-none";

const turned = (share: number) => ({
  transform: `rotate(${share * 3.6}deg)`,
});

/** Each half of the ring is a half circle turned into view, so it moves by transform alone. */
function Ring({ part, arc }: { readonly part: number; readonly arc: string }) {
  return (
    <svg
      viewBox="-20 -20 40 40"
      fill="none"
      strokeWidth={2.5}
      aria-hidden="true"
      className="absolute inset-0"
    >
      <circle r={18.5} className="stroke-line-strong opacity-60" />
      <svg x={0} y={-20} width={20} height={40} viewBox="0 -20 20 40">
        <path
          d="M0 18.5A18.5 18.5 0 0 1 0 -18.5"
          className={cx(arc, SWEEP)}
          style={turned(Math.min(part, 50))}
        />
      </svg>
      <svg x={-20} y={-20} width={20} height={40} viewBox="-20 -20 20 40">
        <path
          d="M0 -18.5A18.5 18.5 0 0 1 0 18.5"
          className={cx(arc, SWEEP)}
          style={turned(Math.max(part - 50, 0))}
        />
      </svg>
    </svg>
  );
}

function Mark({
  picture,
  facts,
  standing,
  on,
}: {
  readonly picture: boolean;
  readonly facts: string;
  readonly standing: FileStanding;
  readonly on: "bubble" | "card";
}) {
  const failed = standing.kind === "failed";
  const ringed = standing.kind !== "here" && standing.kind !== "failed";
  return (
    <span
      className={cx(
        "relative flex size-10 flex-none items-center justify-center",
        failed ? "text-red" : "text-accent-text",
      )}
    >
      <span
        className={cx(
          "absolute inset-0 rounded-full",
          SWEEP,
          on === "bubble"
            ? "bg-card"
            : failed
              ? "bg-red-wash"
              : "bg-accent-wash",
          ringed && "scale-80",
        )}
      />
      {ringed ? (
        <span
          role="progressbar"
          aria-label={standing.doing}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={standing.part}
          aria-valuetext={facts}
          className={cx(
            "absolute inset-0",
            standing.kind === "waits" && "motion-safe:animate-working",
          )}
        >
          <Ring part={standing.part} arc={ARC[standing.kind]} />
        </span>
      ) : null}
      <span className="relative">
        <Icon name={failed ? "x" : picture ? "picture" : "file"} size={16} />
      </span>
    </span>
  );
}

/** How it stands, as a screen reader is told: never each step of the progress. */
const sayingOf = (
  name: string,
  facts: string,
  standing: FileStanding,
): string | null => {
  if (standing.kind === "here") return null;
  if (standing.kind === "failed" && !standing.aloud) return null;
  return standing.kind === "going" ? standing.doing : `${name}: ${facts}`;
};

type Said = {
  readonly saying: string | null;
  /** What was said since the file set off. */
  readonly before: readonly string[];
  /** What to say now, or null when it was said already. */
  readonly words: string | null;
};

const NOTHING_SAID: Said = { saying: null, before: [], words: null };

/** A poor line can stall and go on many times, so each thing is said once until the file arrives, pauses or fails. */
const saidNext = (
  said: Said,
  saying: string | null,
  onItsWay: boolean,
): Said => {
  if (saying === said.saying) return said;
  if (saying === null || !onItsWay)
    return { saying, before: [], words: saying };
  return said.before.includes(saying)
    ? { saying, before: said.before, words: null }
    : { saying, before: [...said.before, saying], words: saying };
};

export function FileRow({
  name,
  label,
  picture,
  facts,
  why,
  standing,
  on,
}: {
  readonly name: string;
  /** What the file is, in its giver's words. */
  readonly label: string | null;
  readonly picture: boolean;
  /** Its size, how far it has come, or what holds it up. */
  readonly facts: string;
  readonly why: string | null;
  readonly standing: FileStanding;
  readonly on: "bubble" | "card";
}) {
  const { kind } = standing;
  const [said, setSaid] = useState(NOTHING_SAID);
  const next = saidNext(
    said,
    sayingOf(name, facts, standing),
    kind === "going" || kind === "waits",
  );
  if (next !== said) setSaid(next);
  return (
    <span
      data-file={kind}
      className="relative flex min-w-0 items-center gap-2.5"
    >
      <Mark picture={picture} facts={facts} standing={standing} on={on} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-2 text-ui leading-[1.35]">
          <span title={name} className="min-w-0 truncate font-medium text-ink">
            {name}
          </span>
          {label === null ? null : (
            <span className="min-w-0 flex-1 truncate text-meta text-muted">
              {label}
            </span>
          )}
        </span>
        <span
          data-file-facts=""
          aria-hidden={next.words !== null && kind !== "going"}
          title={why ?? undefined}
          className={cx(
            "text-meta tabular-nums [overflow-wrap:anywhere]",
            kind === "failed" ? "text-red" : "text-muted",
          )}
        >
          {facts}
        </span>
      </span>
      {next.words === null ? null : (
        <span role="status" title={why ?? undefined} className="sr-only">
          {next.words}
        </span>
      )}
    </span>
  );
}
