import { SettingId, tendJobId } from "../../../../packages/protocol/src/index";
import { relayOriginRefusal } from "../../../../packages/protocol/src/phone";
import {
  ENDS_WITH_PARENT,
  PHONE_RELAY_HERE_SETTING,
  RELAY_SAYS,
  relayListeningIn,
  type RelayHere,
} from "../../../../packages/protocol/src/relay-here";
import { lines } from "../../../../packages/programs/src/lines";
import type { SettingDecl } from "../../../../packages/tend/src/declare";
import {
  howItEnded,
  spawnFaultWords,
  type Command,
  type Exit,
  type Piped,
  type Processes,
} from "../../../../packages/world/src/index";
import { PROGRAM, RUNTIME } from "../../../pack/src/index";
import { RELAY_MAIN, RELAY_MODE } from "../../../pack/src/relay";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";

export const PHONE_RELAY_HERE = SettingId.spelled(PHONE_RELAY_HERE_SETTING);

export const RELAY_HERE_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("machines"),
  id: PHONE_RELAY_HERE,
  label: "Run a relay on this computer",
  default: "off",
  control: {
    kind: "select",
    options: [
      { value: "off", words: "Off" },
      { value: "on", words: "On" },
    ],
  },
  refuses: (value) =>
    value === "on" || value === "off"
      ? null
      : "the relay on this computer is on or off",
  critical: {
    why: "it opens a port on this computer that phones' sealed messages pass through",
    runs: "never",
  },
};

export const RELAY_HERE_PORT = 8080;

export const localRelayOf = (port: number): string =>
  `http://127.0.0.1:${port}`;

export const relayCommand = (
  program: string,
  code: string,
  port: number,
  publicUrl: string | null,
): Command => {
  const native = program.endsWith(`/${RUNTIME}`);
  return {
    program: native ? program.slice(0, -RUNTIME.length) + PROGRAM : program,
    args: [
      native ? RELAY_MODE : `${code}/${RELAY_MAIN}`,
      "--port",
      String(port),
      ...(publicUrl === null ? [] : ["--public-url", publicUrl]),
      ENDS_WITH_PARENT,
    ],
    cwd: code,
    env: native ? [] : [["BUN_BE_BUN", "1"]],
    stdin: new Uint8Array(),
  };
};

export type RelayWanted =
  | { readonly on: false }
  | { readonly on: true; readonly publicUrl: string | null };

export type RelayChoice = {
  readonly wanted: RelayWanted;
  readonly dialled: string;
};

export const relayChoiceOf = (
  here: boolean,
  written: string,
  port: number,
): RelayChoice => {
  if (!here) return { wanted: { on: false }, dialled: written };
  const answersTo =
    written !== "" && relayOriginRefusal(written) === null
      ? new URL(written).origin
      : null;
  return {
    wanted: { on: true, publicUrl: answersTo },
    dialled: written === "" ? localRelayOf(port) : written,
  };
};

export type RelayRunner = {
  turn(here: boolean, written: string): Promise<string>;
  shown(): RelayHere;
  stop(): Promise<void>;
};

export type RelayRunnerOptions = {
  readonly processes: Pick<Processes, "pipe">;
  readonly program: string;
  readonly code: string;
  readonly port: number;
  readonly changed: () => void;
  readonly report: Report;
};

type Run = {
  readonly wanted: RelayWanted;
  readonly piped: Piped | null;
  shown: RelayHere;
};

const OFF: Run = { wanted: { on: false }, piped: null, shown: { kind: "off" } };

const same = (left: RelayWanted, right: RelayWanted): boolean =>
  left.on === right.on &&
  (!left.on || !right.on || left.publicUrl === right.publicUrl);

const endedWords = (exit: Exit, errors: Uint8Array): string => {
  const said = new TextDecoder()
    .decode(errors)
    .split("\n")
    .filter((line) => line.startsWith(RELAY_SAYS))
    .at(-1);
  return said === undefined ? howItEnded(exit) : said.slice(RELAY_SAYS.length);
};

export const relayRunner = (options: RelayRunnerOptions): RelayRunner => {
  let run: Run = OFF;
  let stopped = false;
  const inTurn = serially();

  const shownAs = (watched: Run, shown: RelayHere): void => {
    if (watched !== run) return;
    watched.shown = shown;
    options.changed();
  };

  const watch = async (watched: Run, piped: Piped): Promise<void> => {
    for await (const line of lines(piped.output)) {
      const url = relayListeningIn(line);
      if (url !== null) shownAs(watched, { kind: "listening", url });
    }
    shownAs(watched, {
      kind: "stopped",
      why: endedWords(await piped.group.wait(), piped.errors()),
    });
  };

  const start = async (
    wanted: RelayWanted & { readonly on: true },
  ): Promise<void> => {
    const started = await options.processes.pipe(
      relayCommand(
        options.program,
        options.code,
        options.port,
        wanted.publicUrl,
      ),
    );
    if (started.kind !== "started") {
      run = {
        wanted,
        piped: null,
        shown: { kind: "stopped", why: spawnFaultWords(started) },
      };
      return;
    }
    const watched: Run = {
      wanted,
      piped: started.piped,
      shown: { kind: "starting" },
    };
    run = watched;
    void watch(watched, started.piped).catch((error: unknown) =>
      options.report("watching the relay on this computer", error),
    );
  };

  const end = async (): Promise<void> => {
    const ending = run;
    run = OFF;
    if (ending.piped !== null) await ending.piped.group.kill();
  };

  return {
    turn: (here, written) =>
      inTurn(async () => {
        const chosen = relayChoiceOf(here, written, options.port);
        if (stopped || same(run.wanted, chosen.wanted)) return chosen.dialled;
        await end();
        if (chosen.wanted.on) await start(chosen.wanted);
        options.changed();
        return chosen.dialled;
      }),
    shown: () => run.shown,
    stop: () => {
      stopped = true;
      return inTurn(end);
    },
  };
};
