import { useEffect, useId, useRef, useState } from "react";
import { HostSprite, type HostPlays } from "./face/host";
import { cx, Icon } from "./kit/icons";
import { Loader } from "./kit/loader";
import { FOCUS_RING, Press, pressClass } from "./kit/primitives";
import { ProgramMark } from "./kit/program-mark";
import { useTimers } from "./kit/timers";
import { TendMark } from "./kit/wordmark";

export type WelcomeState =
  | { readonly kind: "waiting" }
  | { readonly kind: "looking" }
  | { readonly kind: "starting"; readonly program: string }
  | {
      readonly kind: "choose";
      readonly programs: readonly {
        readonly adapter: string;
        readonly called: string;
      }[];
    }
  | { readonly kind: "missing" }
  | { readonly kind: "failed"; readonly why: string };

type WelcomeProps = {
  readonly state: WelcomeState;
  readonly onMet: () => void;
  readonly onPick: (adapter: string) => void;
  readonly onRetry: () => void;
  readonly onManual: () => void;
};

type Asked = Pick<WelcomeProps, "state" | "onPick" | "onRetry" | "onManual"> & {
  readonly asks: string;
};

function NextStep({ state, asks, onPick, onRetry, onManual }: Asked) {
  if (state.kind === "looking" || state.kind === "starting") {
    return (
      <p
        role="status"
        className="m-0 flex items-center justify-center gap-2 text-body text-muted"
      >
        <Loader />
        <span>
          {state.kind === "looking"
            ? "Looking for agent programs on this computer…"
            : `Starting Home with ${state.program}…`}
        </span>
      </p>
    );
  }
  if (state.kind === "waiting") {
    return (
      <div className="flex flex-col items-center gap-4">
        <p role="status" className="m-0 text-body text-muted">
          Checking for an existing Home before starting a new one…
        </p>
        <Press kind="quiet" icon="machine" onClick={onManual}>
          Review machines
        </Press>
      </div>
    );
  }
  if (state.kind === "choose") {
    return (
      <fieldset
        aria-labelledby={asks}
        className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
      >
        {state.programs.map(({ adapter, called }) => (
          <button
            key={adapter}
            type="button"
            onClick={() => onPick(adapter)}
            className={cx(
              "press-feedback flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 text-left text-body font-medium hover:border-accent hover:bg-accent-wash",
              FOCUS_RING,
            )}
          >
            <ProgramMark kind={adapter} size={20} />
            <span className="min-w-0 flex-1">{called}</span>
            <Icon name="chevron_r" size={17} />
          </button>
        ))}
      </fieldset>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {state.kind === "missing" ? (
        <p role="status" className="m-0 text-body text-muted">
          Tend couldn’t find Claude Code, Pi or OpenCode on this computer.
          Install one, then choose Try again.
        </p>
      ) : (
        <p role="alert" className="m-0 whitespace-pre-wrap text-body text-red">
          {state.why}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2 [&>button]:min-h-11 [&>button]:px-4">
        <Press kind="primary" icon="retry" onClick={onRetry}>
          Try again
        </Press>
        <Press kind="quiet" icon="settings" onClick={onManual}>
          Set up manually
        </Press>
      </div>
    </div>
  );
}

type Woke = Extract<HostPlays, "asleep" | "stirring" | "roused">;
type Step = "quiet" | "hello" | "brain";

const HELLO = ["Hey! I'm Tendy!"];
const NEEDS_A_BRAIN = ["I tend agents.", "First I need a brain."];

const linesOf = (step: Step, state: WelcomeState): readonly string[] => {
  if (step !== "brain") return HELLO;
  return state.kind === "starting"
    ? [`Ooh, ${state.program}.`, "Good brain."]
    : NEEDS_A_BRAIN;
};

const playsOf = (woke: Woke, step: Step, state: WelcomeState): HostPlays => {
  if (step !== "brain") return woke;
  return state.kind === "choose" ? "attentive" : "quiet";
};

export function HomeWelcome({
  state,
  onMet,
  onPick,
  onRetry,
  onManual,
}: WelcomeProps) {
  const [woke, setWoke] = useState<Woke>("asleep");
  const [step, setStep] = useState<Step>("quiet");
  const says = useId();
  const next = useRef<HTMLButtonElement>(null);
  const asleep = woke === "asleep";
  const timers = useTimers();

  useEffect(() => {
    if (step !== "quiet") return;
    const timeout = timers.setTimeout(() => {
      setWoke("roused");
      setStep("hello");
    }, 7000);
    return () => timers.clearTimeout(timeout);
  }, [step, timers]);

  useEffect(() => {
    if (!asleep) return;
    const rouse = () => setWoke("roused");
    document.addEventListener("keydown", rouse);
    return () => document.removeEventListener("keydown", rouse);
  }, [asleep]);

  useEffect(() => {
    if (step === "hello") next.current?.focus();
  }, [step]);

  const clockEnded = (): void => {
    if (asleep) setWoke("stirring");
    else setStep((at) => (at === "quiet" ? "hello" : at));
  };

  return (
    <main
      data-app=""
      data-welcome={step}
      onPointerDown={asleep ? () => setWoke("roused") : undefined}
      className="flex min-h-full flex-col bg-paper bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] bg-size-[22px_22px] pt-[max(16px,var(--safe-area-inset-top))] pr-[max(20px,var(--safe-area-inset-right))] pb-[max(24px,var(--safe-area-inset-bottom))] pl-[max(20px,var(--safe-area-inset-left))] text-ink"
    >
      <div className="-ml-2 self-start text-accent-text">
        <TendMark />
      </div>
      <section className="mx-auto mt-[max(24px,12vh)] mb-auto flex w-full max-w-[460px] flex-none flex-col items-center pt-5 pb-12 text-center [overflow-wrap:anywhere]">
        <div className="relative -mb-4 flex">
          <HostSprite plays={playsOf(woke, step, state)} onClock={clockEnded} />
        </div>
        <div
          aria-hidden={step === "quiet" ? true : undefined}
          inert={step === "quiet"}
          className={cx(
            "w-full rounded-[28px] border border-line bg-card px-5 pt-7 pb-6 shadow-card sm:px-8 sm:pb-8",
            step === "quiet"
              ? "invisible scale-(--pop-scale) opacity-0"
              : "covers-in",
          )}
        >
          <h1
            id={says}
            className="m-0 mb-6 font-hand text-[clamp(32px,4.6vw,40px)] leading-[1.15] font-semibold"
          >
            {linesOf(step, state).map((line, at) => (
              <span key={line} className="block text-balance">
                {at === 0 ? line : ` ${line}`}
              </span>
            ))}
          </h1>
          {step === "brain" ? (
            <NextStep
              state={state}
              asks={says}
              onPick={onPick}
              onRetry={onRetry}
              onManual={onManual}
            />
          ) : (
            <div className="flex justify-center [&>button]:min-h-11 [&>button]:px-5">
              <button
                ref={next}
                type="button"
                className={pressClass("primary")}
                onClick={() => {
                  setStep("brain");
                  onMet();
                }}
              >
                <span>Hey!</span>
                <Icon name="chevron_r" size={15} />
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
