import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Call } from "../../../../packages/client/src/index";
import {
  ERRAND_WAIT_MS,
  ERRANDS_AGAIN_MS,
  type Errand,
  type ErrandEnded,
  type ErrandOutcome,
  type PhoneErrand,
} from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { outcomeOf } from "../outcome";
import type { IconName } from "../kit/icons";
import { BottomSheet, SheetPresses } from "./native";
import { useSheet } from "./sheets";
import type { Asked, SurfaceAsk } from "./surface";

export const ERRAND_ARMS_MS = 700;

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

// A web or mail address as a browser would spell it, so a look-alike name shows as what it is.
const hostOf = (domain: string): string =>
  new URL(`https://${domain}`).hostname;

const recipientOf = (to: string): string => {
  const at = to.lastIndexOf("@");
  return at === -1 ? to : `${to.slice(0, at)}@${hostOf(to.slice(at + 1))}`;
};

/** The errand as the sheet shows it and the phone does it. */
export const plainErrand = (errand: Errand): Errand => {
  if (errand.kind === "link")
    return { kind: "link", url: new URL(errand.url).href };
  return errand.kind === "message" && errand.to !== null
    ? { ...errand, to: recipientOf(errand.to) }
    : errand;
};

export const errandShown = (asked: Errand): ErrandShown => {
  const errand = plainErrand(asked);
  switch (errand.kind) {
    case "link":
      return {
        title: "Open this link?",
        what: errand.url,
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
  shown: boolean,
  call: Call,
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
): readonly PhoneErrand[] => {
  const [errands, setErrands] = useState(NONE);
  useEffect(() => {
    if (!on) return setErrands(NONE);
    let current = true;
    let timer: unknown = null;
    const follow = async (seen: readonly string[]): Promise<void> => {
      const read = outcomeOf(await call("phone.errands", { seen, shown }));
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
  }, [on, shown, call, clock]);
  return errands;
};

// What the person pressed reaches Home even across a line that drops, until Home's own wait for it is over.
const REPORT_TRIES = Math.ceil(ERRAND_WAIT_MS / ERRANDS_AGAIN_MS);

const reported = async (
  call: Call,
  clock: Pick<Clock, "setTimeout">,
  ended: ErrandEnded,
  drawn: () => boolean,
): Promise<void> => {
  for (let tried = 1; tried <= REPORT_TRIES && drawn(); tried++) {
    if (outcomeOf(await call("phone.errandEnded", ended)).kind === "answer")
      return;
    await new Promise<void>((resolve) =>
      clock.setTimeout(resolve, ERRANDS_AGAIN_MS),
    );
  }
};

const outcomeFrom = (asked: Asked): ErrandOutcome =>
  asked.kind === "done"
    ? { kind: "done" }
    : { kind: "failed", why: asked.why.slice(0, WHY_MOST) };

export function Errands({
  on,
  shown: inFront,
  call,
  clock,
  ask,
}: {
  readonly on: boolean;
  readonly shown: boolean;
  readonly call: Call;
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  readonly ask: (ask: SurfaceAsk) => Promise<Asked>;
}) {
  const errands = useErrands(on, inFront, call, clock);
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set<string>());
  const [armed, setArmed] = useState<string | null>(null);
  const pressing = useRef(false);
  // A second tap before the next sheet is drawn finds this one answered.
  const answered = useRef(new Set<string>());
  const drawn = useRef(true);
  useEffect(() => {
    drawn.current = true;
    return () => {
      drawn.current = false;
    };
  }, []);
  const next = errands.find((one) => !ended.has(one.id));
  const nextId = next?.id ?? null;
  const asks = useSheet("errand", next !== undefined && inFront);
  // A press meant for the page beneath does nothing to a sheet that has just come up, or come back in front.
  useLayoutEffect(() => {
    setArmed(null);
    if (nextId === null || !asks) return;
    const timer = clock.setTimeout(() => setArmed(nextId), ERRAND_ARMS_MS);
    return () => clock.clearTimeout(timer);
  }, [nextId, asks, clock]);
  if (next === undefined || !asks) return null;
  const { id, errand } = next;
  const end = async (decide: () => Promise<ErrandOutcome>): Promise<void> => {
    if (pressing.current || answered.current.has(id)) return;
    pressing.current = true;
    const outcome = await decide().finally(() => {
      pressing.current = false;
    });
    answered.current.add(id);
    setEnded((was) => new Set([...was, id]));
    await reported(call, clock, { id, outcome }, () => drawn.current);
  };
  const decline = (): void => {
    if (armed !== id) return;
    void end(async () => ({ kind: "declined" }) as const);
  };
  const shown = errandShown(errand);
  const allowed = plainErrand(errand);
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
            onPress: () => {
              if (armed !== id) return;
              void end(async () =>
                outcomeFrom(await ask({ kind: "errand", errand: allowed })),
              );
            },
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
