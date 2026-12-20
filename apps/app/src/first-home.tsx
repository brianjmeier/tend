import { createContext, useCallback, useEffect, useRef, useState } from "react";
import type { Client } from "../../../packages/client/src/index";
import {
  DIALING_MACHINE,
  startedBy,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { thrownWords } from "../../../packages/world/src/index";
import { HomeWelcome, type WelcomeState } from "./home-welcome";
import { Icon } from "./kit/icons";
import { pressClass } from "./kit/primitives";
import { noticeOf, outcomeOf } from "./outcome";
import { programsOn } from "./use-set-up";

export const FirstWindow = createContext<"main" | "board" | "manual">("manual");
type BeginTour = (button: HTMLButtonElement) => void;
export const OpenTour = createContext<BeginTour | null>(null);

export function TakeTour({ begin }: { readonly begin: BeginTour }) {
  return (
    <button
      type="button"
      className={pressClass("quiet")}
      onClick={(event) => begin(event.currentTarget)}
    >
      <Icon name="play" size={14} />
      Take the tour
    </button>
  );
}

type Program = Extract<WelcomeState, { kind: "choose" }>["programs"][number];
type Started = {
  readonly kind: "kept";
  readonly home: TendyId;
  readonly program: string;
  readonly failure: string | null;
};
type Attempt =
  | { readonly kind: "discover" }
  | Extract<WelcomeState, { kind: "starting" | "failed" }>
  | Started;

export const NewHome = createContext<Started | null>(null);

const startHome = async (client: Client, chosen: Program): Promise<Attempt> => {
  const request = { machine: DIALING_MACHINE, program: chosen.adapter };
  const called = await client.call("tendies.startHome", request);
  const why = noticeOf(called);
  if (why !== null) return { kind: "failed", why };
  const outcome = outcomeOf(called);
  if (outcome.kind === "answer" && outcome.answer.kind === "done") {
    const home = startedBy(outcome.answer);
    const failure = outcome.answer.done.launchFailure;
    if (home !== null)
      return {
        kind: "kept",
        home,
        program: chosen.called,
        failure: typeof failure === "string" ? failure : null,
      };
  }
  return {
    kind: "failed",
    why: "The computer did not confirm which Home it started.",
  };
};

export const useFirstHome = (client: Client) => {
  const [attempt, setAttempt] = useState<Attempt>({ kind: "discover" });
  const busy = useRef(false);
  const start = useCallback(
    (program: Program) => {
      if (busy.current) return;
      busy.current = true;
      setAttempt({ kind: "starting", program: program.called });
      void startHome(client, program).then(setAttempt, (error: unknown) =>
        setAttempt({ kind: "failed", why: thrownWords(error) }),
      );
    },
    [client],
  );
  const retry = () => {
    busy.current = false;
    setAttempt({ kind: "discover" });
  };
  return { attempt, start, retry };
};

type Starting = ReturnType<typeof useFirstHome>;

export function FirstHome({
  client,
  launch,
  manual,
  offered,
}: {
  readonly client: Client;
  readonly launch: Starting;
  readonly manual: () => void;
  readonly offered: boolean;
}) {
  const { attempt, start, retry } = launch;
  const [search, setSearch] = useState<WelcomeState>({ kind: "looking" });
  const met = useRef(false);
  useEffect(() => {
    if (attempt.kind !== "discover") return;
    if (!offered) {
      setSearch({ kind: "looking" });
      return;
    }
    let live = true;
    const find = async () => {
      await Promise.resolve();
      if (!live) return;
      const found = await programsOn(client.call, DIALING_MACHINE);
      if (!live) return;
      if (found.kind === "refused")
        return setSearch({ kind: "failed", why: found.why });
      if (found.kind !== "read") return;
      const programs = found.found.flatMap((one) =>
        one.kind === "found"
          ? [{ adapter: one.adapter, called: one.called }]
          : [],
      );
      if (programs.length === 0) return setSearch({ kind: "missing" });
      if (programs.length === 1 && met.current) return start(programs[0]!);
      setSearch({ kind: "choose", programs });
    };
    void find().catch((error: unknown) => {
      if (live) setSearch({ kind: "failed", why: thrownWords(error) });
    });
    return () => {
      live = false;
    };
  }, [client, start, attempt, offered]);

  const state = (): WelcomeState => {
    if (attempt.kind === "kept")
      return { kind: "starting", program: attempt.program };
    if (attempt.kind !== "discover") return attempt;
    return offered ? search : { kind: "waiting" };
  };
  const pick = (adapter: string) => {
    if (search.kind !== "choose" || !offered) return;
    const program = search.programs.find((one) => one.adapter === adapter);
    if (program) start(program);
  };
  const meet = () => {
    met.current = true;
    if (
      attempt.kind === "discover" &&
      offered &&
      search.kind === "choose" &&
      search.programs.length === 1
    )
      start(search.programs[0]!);
  };
  const again = () => {
    setSearch({ kind: "looking" });
    retry();
  };
  return (
    <HomeWelcome
      state={state()}
      onMet={meet}
      onPick={pick}
      onRetry={again}
      onManual={manual}
    />
  );
}
