import { useEffect, useRef, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type { At, MachineEntry } from "../../../../packages/protocol/src/index";
import type { AskNote, AskNotifier } from "../asks/alerts";
import { StandingBanner, type BannerPress } from "../kit/banner";
import { Guard, IN_PLACE } from "../descriptions/could-not-draw";
import { pressesOf, SignInBanner, type MachineSignInCalls } from "./sign-in";
import { noticeOf } from "../outcome";
import { instantWords, type ViewerClock } from "../transcript/turn-time";
import { thrownWords } from "../../../../packages/world/src/index";

export type Alerting = {
  readonly machine: string;
  readonly since: At;
  readonly cause: string;
  readonly redials: boolean;
  readonly signedOut: boolean;
};

export type Naming = {
  readonly nameOf: (machine: string) => string;
  readonly now: number;
  readonly viewer: ViewerClock;
};

export type Redial = (machine: string) => Promise<string | null>;

export const reconnect = async (
  call: Client["call"],
  machine: string,
): Promise<string | null> =>
  noticeOf(await call("machines.press", { machine, verb: "reconnect" }));

export const alertingOf = (
  machines: readonly MachineEntry[],
): readonly Alerting[] =>
  machines.flatMap((one) =>
    one.kind === "notConnected" &&
    (one.reach.kind === "down" || one.reach.kind === "signedOut") &&
    one.reach.alerting
      ? [
          {
            machine: one.machine,
            since: one.reach.since,
            cause: one.reach.cause,
            redials: one.redials,
            signedOut: one.reach.kind === "signedOut",
          },
        ]
      : [],
  );

export const outOfReachSentence = (one: Alerting, naming: Naming): string =>
  `${naming.nameOf(one.machine)} has been out of reach since ${instantWords(Date.parse(one.since), naming.now, naming.viewer)}: ${one.cause}.`;

export const fullTimeWords = (at: At, viewer: ViewerClock): string =>
  new Intl.DateTimeFormat(viewer.locale, {
    timeZone: viewer.timeZone,
    dateStyle: "full",
    timeStyle: "medium",
  }).format(Date.parse(at));

export function OutOfReachBanners({
  machines,
  naming,
  redial,
  signIn,
  onRefuse,
}: {
  readonly machines: readonly MachineEntry[];
  readonly naming: Naming;
  readonly redial: Redial | null;
  readonly signIn: ((machine: string) => MachineSignInCalls) | null;
  readonly onRefuse: (why: string) => void;
}) {
  const running = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(running.current);
  const shown = (): void => setBusy(new Set(running.current));
  const tryAgain = (machine: string, again: Redial): void => {
    if (running.current.has(machine)) return;
    running.current.add(machine);
    shown();
    void again(machine)
      .then(
        (refusal) => {
          if (refusal !== null) onRefuse(refusal);
        },
        (error: unknown) => onRefuse(thrownWords(error)),
      )
      .finally(() => {
        running.current.delete(machine);
        shown();
      });
  };
  const tryAgainOf = (one: Alerting): BannerPress | null =>
    one.redials && redial !== null
      ? {
          label: "Try again now",
          icon: "retry",
          onPress: () => tryAgain(one.machine, redial),
        }
      : null;
  return (
    <>
      {alertingOf(machines).map((one) => (
        <div key={one.machine} data-out-of-reach={one.machine}>
          <Guard
            name={`${naming.nameOf(one.machine)}'s banner`}
            given={[one]}
            failing={IN_PLACE}
          >
            <OutOfReachBanner
              one={one}
              naming={naming}
              busy={busy.has(one.machine)}
              press={tryAgainOf(one)}
              signIn={signIn}
            />
          </Guard>
        </div>
      ))}
    </>
  );
}

function OutOfReachBanner({
  one,
  naming,
  busy,
  press,
  signIn,
}: {
  readonly one: Alerting;
  readonly naming: Naming;
  readonly busy: boolean;
  readonly press: BannerPress | null;
  readonly signIn: ((machine: string) => MachineSignInCalls) | null;
}) {
  if (one.signedOut && signIn !== null)
    return (
      <SignInBanner
        calls={signIn(one.machine)}
        name={naming.nameOf(one.machine)}
        tone="warn"
        busy={busy}
        title={fullTimeWords(one.since, naming.viewer)}
        redial={press}
      >
        {outOfReachSentence(one, naming)}
      </SignInBanner>
    );
  return (
    <StandingBanner
      tone="warn"
      busy={busy}
      title={fullTimeWords(one.since, naming.viewer)}
      presses={pressesOf(press)}
    >
      {outOfReachSentence(one, naming)}
    </StandingBanner>
  );
}

const awayNote = (one: Alerting, naming: Naming): AskNote => ({
  title: `${naming.nameOf(one.machine)} is out of reach`,
  body: outOfReachSentence(one, naming),
});

const backNote = (machine: string, naming: Naming): AskNote => ({
  title: `${naming.nameOf(machine)} is back`,
  body: "Tend reaches it again.",
});

export function OutOfReachNotes({
  machines,
  notifier,
  naming,
}: {
  readonly machines: readonly MachineEntry[];
  readonly notifier: AskNotifier;
  readonly naming: Naming;
}) {
  const alerted = useRef<ReadonlySet<string> | null>(null);
  const named = useRef(naming);
  named.current = naming;
  useEffect(() => {
    const before = alerted.current;
    const alerting = alertingOf(machines);
    const away = new Set(
      machines.flatMap((one) =>
        one.kind === "notConnected" ? [one.machine] : [],
      ),
    );
    alerted.current = new Set([
      ...alerting.map((one) => one.machine),
      ...[...(before ?? [])].filter((machine) => away.has(machine)),
    ]);
    if (before === null) return;
    const send = (note: AskNote): void =>
      void notifier.notify(note).catch(() => {});
    for (const one of alerting)
      if (!before.has(one.machine)) send(awayNote(one, named.current));
    for (const machine of before)
      if (!away.has(machine)) send(backNote(machine, named.current));
  }, [machines, notifier]);
  return null;
}
