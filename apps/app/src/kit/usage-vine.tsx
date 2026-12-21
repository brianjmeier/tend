import { Popover } from "@base-ui/react/popover";
import { useState } from "react";

import { cx } from "./icons";
import { FOCUS_RING } from "./primitives";
import { HOVER, TIP_CARD, useHoverDelay } from "./tip";
import { useEscapeCloses } from "./use-overlay-focus";

export type VineTone = "calm" | "near" | "out";

export type VineLayer = {
  readonly label: string;
  readonly short: string;
  readonly share: number | null;
  readonly value: string | null;
  readonly tone: VineTone;
  readonly note: string | null;
};

export type VineShown = {
  readonly kind: "context" | "usage";
  readonly title: string | null;
  readonly lead: VineLayer;
  readonly layers: readonly VineLayer[];
};

const TONE: Readonly<Record<VineTone, string>> = {
  calm: "text-muted",
  near: "text-amber",
  out: "text-red",
};

const GROWN: Readonly<Record<VineTone, string>> = {
  calm: "text-accent",
  near: "text-amber",
  out: "text-red",
};

const VALUE: Readonly<Record<VineTone, string>> = {
  calm: "text-ink",
  near: "text-amber",
  out: "text-red",
};

const WORST: readonly VineTone[] = ["out", "near", "calm"];

const LEAST_SHOWN = 0.04;

const LEAF = "M0 0C-4.5 -2.5 -4.5 -7.5 0 -10C4.5 -7.5 4.5 -2.5 0 0Z";

const LEAVES = [1, 2, 3, 4, 5] as const;

const STEM = { from: 2, long: 60, at: 12, wide: 1.5 } as const;

const UNGROWN = "var(--color-line-strong)";

const layerWords = (layer: VineLayer): string =>
  [
    `${layer.label} ${layer.value ?? "not known"}`,
    ...(layer.note === null ? [] : [layer.note]),
  ].join(", ");

const vineWords = (vine: VineShown): string =>
  `${vine.title === null ? "" : `${vine.title}: `}${vine.layers.map(layerWords).join("; ")}.`;

const toneOf = (vine: VineShown): VineTone =>
  WORST.find((tone) => vine.layers.some((layer) => layer.tone === tone)) ??
  "calm";

function Vine({
  layer,
  className,
}: {
  readonly layer: VineLayer;
  readonly className: string;
}) {
  const bare = layer.tone === "out";
  const share = layer.share ?? 0;
  const grown = share <= 0 ? 0 : Math.min(1, Math.max(share, LEAST_SHOWN));
  return (
    <svg
      width={66}
      height={24}
      viewBox="0 0 66 24"
      aria-hidden="true"
      className={cx("block flex-none", GROWN[layer.tone], className)}
    >
      <line
        x1={STEM.from}
        y1={STEM.at}
        x2={STEM.from + STEM.long}
        y2={STEM.at}
        stroke={bare ? "currentColor" : UNGROWN}
        strokeWidth={STEM.wide}
        strokeLinecap="round"
      />
      {bare || grown === 0 ? null : (
        <line
          x1={STEM.from}
          y1={STEM.at}
          x2={STEM.from + STEM.long * grown}
          y2={STEM.at}
          stroke="currentColor"
          strokeWidth={STEM.wide}
          strokeLinecap="round"
        />
      )}
      {LEAVES.map((leaf) => {
        const at = leaf / LEAVES.length;
        const lit = !bare && share >= at - 0.001;
        return (
          <path
            key={leaf}
            data-leaf={lit ? "lit" : bare ? "bare" : "unlit"}
            d={LEAF}
            transform={`translate(${STEM.from + STEM.long * at} ${STEM.at}) rotate(${bare || leaf % 2 === 0 ? 145 : 35}) scale(0.62)`}
            fill={lit ? "currentColor" : "none"}
            stroke={lit || bare ? "currentColor" : UNGROWN}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}

type Open = "closed" | "hovered" | "pinned";

export type VineShed = {
  readonly drawing: string;
  readonly label: string;
  readonly short: string;
};

export function UsageVine({
  vine,
  shed,
}: {
  readonly vine: VineShown;
  readonly shed: VineShed;
}) {
  const [open, setOpen] = useState<Open>("closed");
  const delay = useHoverDelay(() => setOpen("hovered"));
  useEscapeCloses(open !== "closed", () => setOpen("closed"));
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
        aria-label={vineWords(vine)}
        data-vine={vine.kind}
        data-tone={toneOf(vine)}
        className={cx(
          "inline-flex h-7 flex-none cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent px-2 py-0 whitespace-nowrap hover:bg-hover data-[popup-open]:bg-selected touch:h-11",
          FOCUS_RING,
        )}
      >
        {vine.lead.label === vine.lead.short ? (
          <span data-label="whole">{vine.lead.label}</span>
        ) : (
          <>
            <span data-label="whole" className={shed.label}>
              {vine.lead.label}
            </span>
            <span data-label="short" className={shed.short}>
              {vine.lead.short}
            </span>
          </>
        )}
        <Vine layer={vine.lead} className={shed.drawing} />
        <span className={TONE[vine.lead.tone]}>{vine.lead.value ?? "—"}</span>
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
            data-vine-card={vine.kind}
            className={cx(TIP_CARD, "px-2.5 py-1.5 text-meta outline-none")}
          >
            {vine.title === null ? null : (
              <p className="m-0 pb-1 text-muted">{vine.title}</p>
            )}
            <dl className="m-0 grid grid-cols-[auto_auto_1fr] items-baseline gap-x-3 gap-y-0.5">
              {vine.layers.map((layer) => (
                <div
                  key={layer.label}
                  data-vine-layer={layer.label}
                  className="contents"
                >
                  <dt>{layer.label}</dt>
                  <dd
                    className={cx(
                      "m-0 text-right font-mono text-fact",
                      layer.share === null ? "text-faint" : VALUE[layer.tone],
                    )}
                  >
                    {layer.value ?? "—"}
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
