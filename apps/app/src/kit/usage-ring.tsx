import { Popover } from "@base-ui/react/popover";
import { useState } from "react";

import { cx } from "./icons";
import { FOCUS_RING } from "./primitives";
import { HOVER, TIP_CARD, useHoverDelay } from "./tip";
import { useEscapeCloses } from "./use-overlay-focus";

export type RingTone = "calm" | "near" | "out";

export type RingLayer = {
  readonly label: string;
  readonly share: number | null;
  readonly tone: RingTone;
  readonly note: string | null;
};

export type RingShown = {
  readonly kind: "context" | "usage";
  readonly title: string | null;
  readonly layers: readonly RingLayer[];
};

const TONE: Readonly<Record<RingTone, string>> = {
  calm: "text-muted",
  near: "text-amber",
  out: "text-red",
};

const VALUE: Readonly<Record<RingTone, string>> = {
  calm: "text-ink",
  near: "text-amber",
  out: "text-red",
};

const WORST: readonly RingTone[] = ["out", "near", "calm"];

const LEAST_SHOWN = 0.04;

const DRAWN: readonly {
  readonly radii: readonly number[];
  readonly stroke: number;
}[] = [
  { radii: [8], stroke: 2.25 },
  { radii: [8.5, 4.25], stroke: 2 },
  { radii: [8.75, 5.75, 2.75], stroke: 1.5 },
];

const percentOf = (share: number | null, unknown: string): string =>
  share === null ? unknown : `${Math.round(share * 100)}%`;

const layerWords = (layer: RingLayer): string =>
  [
    `${layer.label} ${percentOf(layer.share, "not known")}`,
    ...(layer.note === null ? [] : [layer.note]),
  ].join(", ");

const ringWords = (ring: RingShown): string =>
  `${ring.title === null ? "" : `${ring.title}: `}${ring.layers.map(layerWords).join("; ")}.`;

const toneOf = (ring: RingShown): RingTone =>
  WORST.find((tone) => ring.layers.some((layer) => layer.tone === tone)) ??
  "calm";

function Arc({
  radius,
  stroke,
  layer,
}: {
  readonly radius: number;
  readonly stroke: number;
  readonly layer: RingLayer;
}) {
  const round = 2 * Math.PI * radius;
  const shown =
    layer.share === null || layer.share <= 0
      ? 0
      : Math.min(1, Math.max(layer.share, LEAST_SHOWN));
  return (
    <g className={TONE[layer.tone]}>
      <circle
        cx={10}
        cy={10}
        r={radius}
        fill="none"
        stroke="var(--color-line-strong)"
        strokeWidth={stroke}
      />
      {shown === 0 ? null : (
        <circle
          cx={10}
          cy={10}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeDasharray={`${(round * shown).toFixed(2)} ${round.toFixed(2)}`}
          transform="rotate(-90 10 10)"
        />
      )}
    </g>
  );
}

type Open = "closed" | "hovered" | "pinned";

export function UsageRing({ ring }: { readonly ring: RingShown }) {
  const [open, setOpen] = useState<Open>("closed");
  const delay = useHoverDelay(() => setOpen("hovered"));
  useEscapeCloses(open !== "closed", () => setOpen("closed"));
  const drawn = DRAWN[Math.min(ring.layers.length, DRAWN.length) - 1]!;
  const onOpenChange = (
    next: boolean,
    details: Popover.Root.ChangeEventDetails,
  ) => {
    delay.disarm();
    if (details.reason === HOVER) {
      if (open === "pinned") return;
      if (next) delay.arm();
      else setOpen("closed");
      return;
    }
    if (details.reason === "trigger-press") {
      setOpen(open === "pinned" ? "closed" : "pinned");
      return;
    }
    setOpen(next ? "pinned" : "closed");
  };
  return (
    <Popover.Root open={open !== "closed"} onOpenChange={onOpenChange}>
      <Popover.Trigger
        openOnHover
        delay={0}
        onMouseMove={delay.onMouseMove}
        aria-label={ringWords(ring)}
        data-ring={ring.kind}
        data-tone={toneOf(ring)}
        className={cx(
          "inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 hover:bg-hover data-[popup-open]:bg-selected touch:size-11",
          FOCUS_RING,
        )}
      >
        <svg
          width={20}
          height={20}
          viewBox="0 0 20 20"
          aria-hidden="true"
          className="block"
        >
          {ring.layers.slice(0, DRAWN.length).map((layer, at) => (
            <Arc
              key={layer.label}
              radius={drawn.radii[at]!}
              stroke={drawn.stroke}
              layer={layer}
            />
          ))}
        </svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-[var(--z-menu)]"
        >
          <Popover.Popup
            initialFocus={false}
            finalFocus={false}
            data-ring-card={ring.kind}
            className={cx(TIP_CARD, "px-2.5 py-1.5 text-meta outline-none")}
          >
            {ring.title === null ? null : (
              <p className="m-0 pb-1 text-muted">{ring.title}</p>
            )}
            <dl className="m-0 grid grid-cols-[auto_auto_1fr] items-baseline gap-x-3 gap-y-0.5">
              {ring.layers.map((layer) => (
                <div
                  key={layer.label}
                  data-ring-layer={layer.label}
                  className="contents"
                >
                  <dt>{layer.label}</dt>
                  <dd
                    className={cx(
                      "m-0 text-right font-mono text-fact",
                      layer.share === null ? "text-faint" : VALUE[layer.tone],
                    )}
                  >
                    {percentOf(layer.share, "—")}
                  </dd>
                  <dd className="m-0 text-muted">{layer.note ?? ""}</dd>
                </div>
              ))}
            </dl>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
