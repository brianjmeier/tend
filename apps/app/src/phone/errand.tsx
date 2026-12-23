import { useEffect, useRef, useState } from "react";

import type { Call } from "../../../../packages/client/src/index";
import type {
  Errand,
  ErrandOutcome,
  PhoneErrand,
} from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { outcomeOf } from "../outcome";
import type { IconName } from "../kit/icons";
import { BottomSheet, SheetPresses } from "./native";
import type { Asked, SurfaceAsk } from "./surface";

export const ERRANDS_AGAIN_MS = 5_000;

const WHY_MOST = 500;

const NONE: readonly PhoneErrand[] = [];

export type ErrandShown = {
  readonly title: string;
  readonly what: string;
  readonly beside: string | null;
  readonly press: string;
  readonly icon: IconName;
};

const twoDigits = (value: number): string => String(value).padStart(2, "0");

const lengthWords = (seconds: number): string => {
  const parts: readonly (readonly [number, string])[] = [
    [Math.floor(seconds / 3_600), "h"],
    [Math.floor((seconds % 3_600) / 60), "min"],
    [seconds % 60, "s"],
  ];
  return parts
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `${count} ${unit}`)
    .join(" ");
};

const named = (label: string): string | null =>
  label.trim() === "" ? null : label;

// The address as a browser would open it, so a look-alike name shows as what it is.
const addressOf = (url: string): string => new URL(url).href;

export const errandShown = (errand: Errand): ErrandShown => {
  switch (errand.kind) {
    case "link":
      return {
        title: "Open this link?",
        what: addressOf(errand.url),
        beside: null,
        press: "Open link",
        icon: "external",
      };
    case "app":
      return {
        title: "Open this app?",
        what: errand.name,
        beside: null,
        press: "Open app",
        icon: "external",
      };
    case "message":
      return {
        title: errand.to === null ? "Start this message?" : "Write to this?",
        what: errand.text,
        beside:
          errand.to === null
            ? "You pick the app and who it goes to, and send it yourself."
            : `To ${errand.to}. You send it yourself.`,
        press: "Start message",
        icon: "send",
      };
    case "alarm":
      return {
        title: "Set this alarm?",
        what: `${twoDigits(errand.hour)}:${twoDigits(errand.minute)}`,
        beside: named(errand.label),
        press: "Set alarm",
        icon: "clock",
      };
    case "timer":
      return {
        title: "Start this timer?",
        what: lengthWords(errand.seconds),
        beside: named(errand.label),
        press: "Start timer",
        icon: "clock",
      };
  }
};

const useErrands = (
  on: boolean,
  call: Call,
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
): readonly PhoneErrand[] => {
  const [errands, setErrands] = useState(NONE);
  useEffect(() => {
    if (!on) return setErrands(NONE);
    let current = true;
    let timer: unknown = null;
    const follow = async (seen: readonly string[]): Promise<void> => {
      const read = outcomeOf(await call("phone.errands", { seen }));
      if (!current) return;
      if (read.kind !== "answer") {
        timer = clock.setTimeout(() => void follow([]), ERRANDS_AGAIN_MS);
        return;
      }
      setErrands(read.answer.errands);
      return follow(read.answer.errands.map((one) => one.id));
    };
    void follow([]);
    return () => {
      current = false;
      clock.clearTimeout(timer);
    };
  }, [on, call, clock]);
  return errands;
};

const outcomeFrom = (asked: Asked): ErrandOutcome =>
  asked.kind === "done"
    ? { kind: "done" }
    : { kind: "failed", why: asked.why.slice(0, WHY_MOST) };

export function Errands({
  on,
  call,
  clock,
  ask,
}: {
  readonly on: boolean;
  readonly call: Call;
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  readonly ask: (ask: SurfaceAsk) => Promise<Asked>;
}) {
  const errands = useErrands(on, call, clock);
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set<string>());
  const pressing = useRef(false);
  const next = errands.find((one) => !ended.has(one.id));
  if (next === undefined) return null;
  const { id, errand } = next;
  const end = async (decide: () => Promise<ErrandOutcome>): Promise<void> => {
    if (pressing.current) return;
    pressing.current = true;
    try {
      const outcome = await decide();
      setEnded((was) => new Set([...was, id]));
      await call("phone.errandEnded", { id, outcome });
    } finally {
      pressing.current = false;
    }
  };
  const decline = (): void =>
    void end(async () => ({ kind: "declined" }) as const);
  const shown = errandShown(errand);
  const allowed: Errand =
    errand.kind === "link" ? { kind: "link", url: shown.what } : errand;
  return (
    <BottomSheet key={id} title={shown.title} onDismiss={decline}>
      <p className="m-0 max-h-40 overflow-y-auto text-ui font-semibold whitespace-pre-wrap wrap-anywhere">
        {shown.what}
      </p>
      {shown.beside === null ? null : (
        <p className="m-0 text-meta text-muted wrap-anywhere">{shown.beside}</p>
      )}
      <p className="m-0 text-meta text-muted">
        Home&rsquo;s Tendy asks for this.
      </p>
      <SheetPresses
        presses={[
          {
            key: "do",
            label: shown.press,
            icon: shown.icon,
            kind: "primary",
            onPress: () =>
              void end(async () =>
                outcomeFrom(await ask({ kind: "errand", errand: allowed })),
              ),
          },
          {
            key: "no",
            label: "Not now",
            icon: "x",
            kind: "quiet",
            onPress: decline,
          },
        ]}
      />
    </BottomSheet>
  );
}
