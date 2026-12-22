import { useEffect, useRef, useState } from "react";

import type {
  Call,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import type { MachineEntry } from "../../../../packages/protocol/src/index";
import type {
  PhoneAsk,
  PhoneShown,
} from "../../../../packages/protocol/src/phone";
import {
  NOT_THIS_PHONE,
  PAIR_ASKED,
  phoneAskView,
  type NamedWords,
  type PhoneAskView,
} from "../../../../packages/view/src/phone";
import { thrownWords } from "../../../../packages/world/src/index";
import type { AskNotifier, WindowFocus } from "../asks/alerts";
import { cx } from "../kit/icons";
import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import { pressClass } from "../kit/primitives";
import { useTimers, type Timers } from "../kit/timers";
import {
  ALWAYS_RETURNS_FOCUS,
  closesOnEscape,
  useOverlayFocus,
} from "../kit/use-overlay-focus";
import { noticeOf, outcomeOf } from "../outcome";

export const PHONE_ASK_EVERY_MS = 1_000;

export const PHONE_OFF_EVERY_MS = 15_000;

export type MachineAsk = { readonly machine: string; readonly ask: PhoneAsk };

export const phoneMachinesOf = (
  machines: readonly MachineEntry[],
): readonly string[] =>
  machines.flatMap((one) => (one.kind === "notConnected" ? [] : [one.machine]));

type Read = (machine: string) => Promise<PhoneShown | Refused | Waits>;

const shownOf = async (
  read: Read,
  machine: string,
): Promise<PhoneShown | null> => {
  try {
    const outcome = outcomeOf(await read(machine));
    return outcome.kind === "answer" ? outcome.answer : null;
  } catch {
    return null;
  }
};

export const watchPhoneAsks = (
  timers: Timers,
  machines: readonly string[],
  read: Read,
  heard: (machine: string, ask: PhoneAsk | null) => void,
): (() => void) => {
  let live = true;
  const waits = new Map<string, unknown>();
  const ask = async (machine: string): Promise<void> => {
    const shown = await shownOf(read, machine);
    if (!live) return;
    heard(machine, shown?.ask ?? null);
    waits.set(
      machine,
      timers.setTimeout(
        () => void ask(machine),
        shown?.on === true ? PHONE_ASK_EVERY_MS : PHONE_OFF_EVERY_MS,
      ),
    );
  };
  machines.forEach((machine) => void ask(machine));
  return () => {
    live = false;
    waits.forEach((timer) => timers.clearTimeout(timer));
  };
};

type Watched = {
  readonly asking: MachineAsk | null;
  readonly forget: (machine: string) => void;
};

const usePhoneAsk = (
  call: Call,
  watched: readonly string[],
  closed: ReadonlySet<string>,
): Watched => {
  const timers = useTimers();
  const [asks, setAsks] = useState<ReadonlyMap<string, PhoneAsk>>(new Map());
  useEffect(
    () =>
      watchPhoneAsks(
        timers,
        watched,
        (machine) => call("phone.state", { machine }),
        (machine, ask) =>
          setAsks((was) => {
            if ((was.get(machine)?.id ?? null) === (ask?.id ?? null))
              return was;
            const next = new Map(was);
            if (ask === null) next.delete(machine);
            else next.set(machine, ask);
            return next;
          }),
      ),
    [timers, call, watched],
  );
  const forget = (machine: string): void =>
    setAsks((was) => {
      const next = new Map(was);
      next.delete(machine);
      return next;
    });
  const machine = watched.find((one) => {
    const ask = asks.get(one);
    return ask !== undefined && !closed.has(ask.id);
  });
  return {
    asking: machine === undefined ? null : { machine, ask: asks.get(machine)! },
    forget,
  };
};

export function PhoneAsks({
  call,
  machines,
  notifier,
  focus,
  onRefuse,
}: {
  readonly call: Call;
  readonly machines: readonly string[];
  readonly notifier: AskNotifier;
  readonly focus: WindowFocus;
  readonly onRefuse: (why: string) => void;
}) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const { asking, forget } = usePhoneAsk(call, machines, closed);
  const noted = useRef(new Set<string>());
  const id = asking?.ask.id ?? null;
  useEffect(() => {
    if (asking === null || noted.current.has(asking.ask.id)) return;
    noted.current.add(asking.ask.id);
    if (!focus.focused())
      void notifier.notify(phoneAskView(asking.ask).note).catch(() => {});
  }, [id]);
  if (asking === null) return null;
  const { machine, ask } = asking;
  const failed = (why: string): void => {
    forget(machine);
    setClosed((was) => new Set([...was].filter((one) => one !== ask.id)));
    onRefuse(why);
  };
  const answer = (procedure: "phone.approve" | "phone.decline"): void => {
    setClosed((was) => new Set([...was, ask.id]));
    call(procedure, { machine, ask: ask.id }).then(
      (called) => {
        const why = noticeOf(called);
        if (why !== null) failed(why);
      },
      (error: unknown) => failed(thrownWords(error)),
    );
  };
  return (
    <PhoneAskDialog
      key={ask.id}
      view={phoneAskView(ask)}
      onPair={() => answer("phone.approve")}
      onNot={() => answer("phone.decline")}
    />
  );
}

const ANSWER = "min-h-9.5 flex-1 justify-center text-ui font-semibold";

const PAIR_PRESS = cx(pressClass("primary"), ANSWER);

const NOT_PRESS = cx(pressClass("line"), ANSWER);

const KEEPS_OPEN = (): void => {};

function Named({ words }: { readonly words: NamedWords }) {
  const glued = /^\S*/.exec(words.after)![0];
  return (
    <>
      {words.before}
      <span className="inline-block max-w-full wrap-anywhere">
        {words.name}
        {glued}
      </span>
      {words.after.slice(glued.length)}
    </>
  );
}

function PhoneAskDialog({
  view,
  onPair,
  onNot,
}: {
  readonly view: PhoneAskView;
  readonly onPair: () => void;
  readonly onNot: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(ref, "[data-phone-ask]", ALWAYS_RETURNS_FOCUS);
  return (
    <ModalLayer
      over="window"
      dismiss={KEEPS_OPEN}
      ref={ref}
      onKeyDown={closesOnEscape(KEEPS_OPEN, trap)}
      className="fixed inset-0 z-[var(--z-dialog)] dims-in grid place-items-center bg-scrim"
    >
      <ModalPanel
        role="alertdialog"
        aria-modal="true"
        aria-label={view.label}
        data-phone-ask=""
        tabIndex={-1}
        className="covers-in flex w-[360px] max-w-[calc(100vw-32px)] flex-col gap-2.5 rounded-palette border border-line bg-surface px-5.5 pt-5 pb-4.5 text-center text-ink shadow-pop outline-none"
      >
        <h2 className="m-0 font-hand text-[28px] leading-tight font-semibold text-balance text-accent-text">
          <Named words={view.title} />
        </h2>
        <p
          data-phone-ask-number=""
          className="m-0 font-mono text-[38px] leading-none font-semibold tracking-[0.12em] text-ink"
        >
          {view.number}
        </p>
        <p className="m-0 text-ui text-muted text-pretty">
          <Named words={view.line} />
        </p>
        <div className="mt-1.5 flex gap-2">
          <button type="button" className={NOT_PRESS} onClick={onNot}>
            {NOT_THIS_PHONE}
          </button>
          <button type="button" className={PAIR_PRESS} onClick={onPair}>
            {PAIR_ASKED}
          </button>
        </div>
      </ModalPanel>
    </ModalLayer>
  );
}
