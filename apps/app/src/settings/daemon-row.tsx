import { useEffect, useState, type ReactNode } from "react";

import type { Call, Called } from "../../../../packages/client/src/index";
import {
  machineStartWords,
  type BuildId,
  type MachineEntry,
  type MachineLink,
  type MachineVerb,
} from "../../../../packages/protocol/src/index";
import {
  homeOf,
  isListed,
  type Data,
} from "../../../../packages/view/src/index";
import { buildWords } from "../../../../packages/view/src/machines";
import { Confirm } from "../kit/confirm";
import type { IconName } from "../kit/icons";
import {
  MenuButton,
  menuGroups,
  type MenuEntry,
  type MenuItem,
} from "../kit/menu";
import { Press } from "../kit/primitives";
import { noticeOf, outcomeOf } from "../outcome";
import { stoppedWords } from "../reach/away";
import { instantWords, type ViewerClock } from "../transcript/turn-time";
import { linkOn, type MachineLinks } from "../use-machine-links";
import type { HomeIs } from "./move-home";
import { Note } from "./note";
import { RowLabel, subLine } from "./row-label";
import type { StatusTone } from "../kit/status";
import { StatusRow } from "./status-row";
import {
  useMachineSignIn,
  type MachineSignInCalls,
  type SignInOffer,
} from "../reach/sign-in";

export type DaemonPress = Extract<
  MachineVerb,
  "stop" | "start" | "restart" | "forceStop"
>;

export type DaemonStatus = {
  readonly tone: StatusTone;
  readonly words: string;
};

export type DaemonView = {
  readonly words: string | null;
  readonly status: DaemonStatus;
  readonly presses: readonly DaemonPress[];
  readonly ownHandOff: string | null;
};

const RUNS: DaemonStatus = { tone: "fine", words: "running" };
const STOPPED: DaemonStatus = { tone: "off", words: "stopped" };
const MOVING: DaemonStatus = { tone: "off", words: "starting" };
const HALTING: DaemonStatus = { tone: "off", words: "stopping" };
const UNREACHED: DaemonStatus = { tone: "off", words: "out of reach" };
const SIGNED_OUT: DaemonStatus = { tone: "waits", words: "signed out" };
const STUCK: DaemonStatus = { tone: "warn", words: "not running" };

export type AtWork = {
  readonly continues: readonly string[];
  readonly waits: readonly string[];
  readonly judging: number;
};

export type DaemonFacts = {
  readonly entry: MachineEntry | null;
  readonly atWork: AtWork;
  readonly home: HomeIs;
};

export const reachStatusOf = (
  entry: MachineEntry | null,
): DaemonStatus | null => {
  if (entry?.kind !== "notConnected") return null;
  if (entry.reach.kind === "stopped") return STOPPED;
  return entry.reach.kind === "signedOut" ? SIGNED_OUT : UNREACHED;
};

const RUNNING: readonly DaemonPress[] = ["stop", "restart"];

const LINKED = "Linked over ssh";

const stateView = (
  machine: string,
  entry: MachineEntry | null,
  link: MachineLink | null,
  here: BuildId | null,
  now: number,
  viewer: ViewerClock,
): Omit<DaemonView, "ownHandOff"> => {
  const at = (instant: string): string =>
    instantWords(Date.parse(instant), now, viewer);
  const offered = (presses: readonly DaemonPress[]): readonly DaemonPress[] =>
    link === null ? [] : presses;
  const start = link?.start ?? null;
  if (start?.kind === "stopping")
    return { words: "Stopping", status: HALTING, presses: [] };
  if (start?.kind === "placing")
    return {
      words: machineStartWords(machine, start) ?? "",
      status: MOVING,
      presses: offered(["stop"]),
    };
  if (start?.kind === "asking" || start?.kind === "starting")
    return {
      words: "Starting",
      status: MOVING,
      presses: offered(
        start.kind === "starting" && entry?.kind === "connected" ? RUNNING : [],
      ),
    };
  if (start?.kind === "stillHeld")
    return {
      words: machineStartWords(machine, start) ?? "",
      status: STUCK,
      presses: offered(["forceStop", "start"]),
    };
  if (entry?.kind === "notConnected" && entry.reach.kind === "stopped")
    return {
      words: stoppedWords(entry.reach.at, now, viewer),
      status: STOPPED,
      presses: offered(["start"]),
    };
  if (start !== null && start.kind !== "steady")
    return {
      words: machineStartWords(machine, start) ?? "",
      status: STUCK,
      presses: offered(start.kind === "failed" ? RUNNING : []),
    };
  if (entry?.kind === "notConnected" && entry.reach.kind === "down")
    return {
      words: `since ${at(entry.reach.since)} · ${entry.reach.cause}`,
      status: UNREACHED,
      presses: offered(RUNNING),
    };
  if (entry?.kind === "notConnected" && entry.reach.kind === "signedOut")
    return {
      words: `The sign-in to ${machine} has run out.`,
      status: SIGNED_OUT,
      presses: offered(RUNNING),
    };
  if (entry?.kind === "notConnected")
    return {
      words: "Connecting",
      status: UNREACHED,
      presses: offered(RUNNING),
    };
  const build = link?.build ?? null;
  const since = link?.seen ?? null;
  const facts = [
    link === null ? null : LINKED,
    build === null ? null : `Tend ${buildWords(build, here)}`,
    since === null ? null : `connected since ${at(since)}`,
  ];
  return { words: subLine(facts), status: RUNS, presses: offered(RUNNING) };
};

export const daemonView = (
  machine: string,
  entry: MachineEntry | null,
  link: MachineLink | null,
  here: BuildId | null,
  now: number,
  viewer: ViewerClock,
): DaemonView => ({
  ...stateView(machine, entry, link, here, now, viewer),
  ownHandOff: link?.ownHandOff.kind === "failed" ? link.ownHandOff.why : null,
});

const listed = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const judgingLines = (machine: string, judging: number): readonly string[] => {
  if (judging === 0) return [];
  return [
    judging === 1
      ? `1 Safety reviewer is judging a call on ${machine}; stopping ends that judgment.`
      : `${judging} Safety reviewers are judging calls on ${machine}; stopping ends those judgments.`,
  ];
};

const tendyLines = (machine: string, atWork: AtWork): readonly string[] => {
  const all = [...atWork.continues, ...atWork.waits];
  if (all.length === 0) return [`No Tendy is at work on ${machine}.`];
  const one = all.length === 1;
  const lines = [
    `${all.length} ${one ? "Tendy is" : "Tendies are"} at work on ${machine}: ${listed(all)}. Stopping ends ${one ? "its turn" : "their turns"} now.`,
  ];
  if (atWork.continues.length > 0)
    lines.push(
      `When ${machine} starts again, ${listed(atWork.continues)} ${atWork.continues.length === 1 ? "continues" : "continue"} the interrupted work.`,
    );
  if (atWork.waits.length === 1)
    lines.push(
      `${listed(atWork.waits)} waits for you to tell it to continue: its garden's automations are off.`,
    );
  if (atWork.waits.length > 1)
    lines.push(
      `${listed(atWork.waits)} wait for you to tell them to continue: their gardens' automations are off.`,
    );
  return lines;
};

export const stopLines = (
  machine: string,
  atWork: AtWork,
): readonly string[] => [
  ...tendyLines(machine, atWork),
  ...judgingLines(machine, atWork.judging),
];

export const atWorkOn = (data: Data, machine: string): AtWork => {
  const busy = data.tendies.filter(
    (tendy) => tendy.machine === machine && tendy.state.kind === "working",
  );
  const working = busy.filter(isListed);
  const continues = (garden: string): boolean =>
    data.automations.some(
      (one) => one.garden === garden && one.automations === "on",
    );
  return {
    continues: working
      .filter((tendy) => continues(tendy.parent ?? tendy.id))
      .map((tendy) => tendy.name),
    waits: working
      .filter((tendy) => !continues(tendy.parent ?? tendy.id))
      .map((tendy) => tendy.name),
    judging: busy.length - working.length,
  };
};

const homeIsOn = (
  data: Data,
  machine: string,
  entry: MachineEntry | null,
): HomeIs => {
  const home = homeOf(data);
  if (home === null) return { kind: "unheard" };
  if (home.state.kind === "moving")
    return { kind: "moving", from: home.machine, to: home.state.to };
  if (home.state.kind === "chooses")
    return { kind: "took", from: home.machine, to: home.state.to };
  if (home.machine === machine) return { kind: "here" };
  return {
    kind: entry?.kind === "notConnected" ? "out of reach" : "elsewhere",
    on: home.machine,
  };
};

export const daemonFactsOf = (data: Data, machine: string): DaemonFacts => {
  const entry = data.machines.find((one) => one.machine === machine) ?? null;
  return {
    entry,
    atWork: atWorkOn(data, machine),
    home: homeIsOn(data, machine, entry),
  };
};

const LOOK: Readonly<
  Record<
    DaemonPress,
    {
      readonly label: string;
      readonly icon: IconName;
      readonly danger: boolean;
    }
  >
> = {
  stop: { label: "Stop", icon: "square", danger: false },
  start: { label: "Start", icon: "play", danger: false },
  restart: { label: "Restart", icon: "retry", danger: false },
  forceStop: { label: "Force stop", icon: "square", danger: true },
};

type Asking =
  | { readonly kind: "none" }
  | { readonly kind: "stop" }
  | { readonly kind: "forceStop"; readonly pid: number };

const ASKS_NOTHING: Asking = { kind: "none" };

export type DaemonCalls = {
  readonly press: (
    machine: string,
    verb: DaemonPress,
  ) => Promise<Called<"machines.press">>;
  readonly report: (machine: string) => Promise<Called<"daemon.report">>;
};

export const daemonCallsOf = (call: Call): DaemonCalls => ({
  press: (machine, verb) => call("machines.press", { machine, verb }),
  report: (machine) => call("daemon.report", { machine }),
});

export const useBuildOn = (
  daemon: DaemonCalls,
  machine: string | null,
): BuildId | null => {
  const [build, setBuild] = useState<BuildId | null>(null);
  useEffect(() => {
    if (machine === null) return;
    let gone = false;
    void daemon.report(machine).then((answer) => {
      const outcome = outcomeOf(answer);
      if (!gone && outcome.kind === "answer") setBuild(outcome.answer.build);
    });
    return () => {
      gone = true;
    };
  }, [daemon, machine]);
  return build;
};

type MachineOnRow = {
  readonly label: string;
  readonly facts: readonly (string | null)[];
  readonly items: readonly MenuItem[];
  readonly under: ReactNode;
};

type DaemonRowProps = {
  readonly daemon: DaemonCalls;
  readonly links: MachineLinks;
  readonly ours: BuildId | null;
  readonly machine: string;
  readonly name: string;
  readonly entry: MachineEntry | null;
  readonly atWork: AtWork;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly signIn: MachineSignInCalls | null;
  readonly row: MachineOnRow;
};

const NOT_OFFERED: SignInOffer = { press: null, panel: null, said: null };

export function DaemonRow(props: DaemonRowProps) {
  const { signIn, entry } = props;
  if (
    signIn !== null &&
    entry?.kind === "notConnected" &&
    entry.reach.kind === "signedOut"
  )
    return <SigningIn {...props} calls={signIn} />;
  return <Row {...props} offering={NOT_OFFERED} />;
}

function SigningIn(
  props: DaemonRowProps & { readonly calls: MachineSignInCalls },
) {
  return (
    <Row {...props} offering={useMachineSignIn(props.calls, props.name)} />
  );
}

export function MachineRow({
  machine,
  label,
  facts,
  items,
  status,
  press,
  under,
}: {
  readonly machine: string;
  readonly label: string;
  readonly facts: readonly (string | null)[];
  readonly items: readonly MenuEntry[];
  readonly status: DaemonStatus | null;
  readonly press: ReactNode;
  readonly under: ReactNode;
}) {
  return (
    <StatusRow
      marks={{ "data-machine-row": machine }}
      title={<RowLabel label={label} sub={subLine(facts)} />}
      status={status}
      under={under}
      press={press}
      more={
        items.length === 0 ? null : (
          <MenuButton
            items={items}
            label={`More for ${label}`}
            width={240}
            disabled={false}
          />
        )
      }
    />
  );
}

function Row({
  daemon,
  links,
  ours,
  machine,
  name,
  entry,
  atWork,
  now,
  viewer,
  offering,
  row,
}: DaemonRowProps & { readonly offering: SignInOffer }) {
  const link = linkOn(links, machine);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(ASKS_NOTHING);

  const pressed = async (verb: DaemonPress): Promise<void> => {
    setAsking(ASKS_NOTHING);
    setRefusal(null);
    const answering = daemon.press(machine, verb);
    await links.read();
    setRefusal(noticeOf(await answering));
    await links.read();
  };

  const press = (verb: DaemonPress): void => {
    if (verb === "stop") setAsking({ kind: "stop" });
    else if (verb === "forceStop" && link?.start.kind === "stillHeld")
      setAsking({ kind: "forceStop", pid: link.start.pid });
    else void pressed(verb);
  };

  const view = daemonView(name, entry, link, ours, now, viewer);
  const verbs = view.presses.map((verb): MenuItem => ({
    kind: LOOK[verb].danger ? "danger" : "glyph",
    label: LOOK[verb].label,
    icon: LOOK[verb].icon,
    onSelect: () => press(verb),
  }));
  const shows =
    offering.panel !== null ||
    view.ownHandOff !== null ||
    refusal !== null ||
    asking.kind !== "none" ||
    row.under !== null;
  return (
    <MachineRow
      machine={machine}
      label={row.label}
      facts={[offering.said ?? view.words, ...row.facts]}
      items={menuGroups(verbs, row.items)}
      status={view.status}
      press={
        offering.press === null ? null : (
          <Press
            kind="quiet"
            icon={offering.press.icon}
            onClick={offering.press.onPress}
          >
            {offering.press.label}
          </Press>
        )
      }
      under={
        shows ? (
          <>
            {offering.panel === null ? null : (
              <div data-machine-sign-in={machine}>{offering.panel}</div>
            )}
            <Note
              notice={
                view.ownHandOff === null
                  ? null
                  : { words: view.ownHandOff, tone: "error" }
              }
            />
            {refusal === null ? null : (
              <p role="alert" className="m-0 py-1 text-meta text-red">
                {refusal}
              </p>
            )}
            {row.under}
            {asking.kind === "stop" ? (
              <Confirm
                title={`Stop ${name}'s daemon?`}
                verb="Stop daemon"
                icon="square"
                press="danger"
                onConfirm={() => void pressed("stop")}
                onCancel={() => setAsking(ASKS_NOTHING)}
              >
                {stopLines(name, atWork).map((line) => (
                  <p key={line} className="m-0 pb-1">
                    {line}
                  </p>
                ))}
              </Confirm>
            ) : null}
            {asking.kind === "forceStop" ? (
              <Confirm
                title={`Force stop ${name}'s daemon?`}
                verb={`Kill pid ${asking.pid}`}
                icon="square"
                press="danger"
                onConfirm={() => void pressed("forceStop")}
                onCancel={() => setAsking(ASKS_NOTHING)}
              >
                <p className="m-0 pb-1">{`The daemon with pid ${asking.pid} did not stop when asked. Force stop kills it and everything it started, at once.`}</p>
                {stopLines(name, atWork).map((line) => (
                  <p key={line} className="m-0 pb-1">
                    {line}
                  </p>
                ))}
              </Confirm>
            ) : null}
          </>
        ) : null
      }
    />
  );
}
