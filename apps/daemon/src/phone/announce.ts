import { isPairingPlace } from "../../../../packages/protocol/src/phone";
import {
  command,
  howItEnded,
  spawnFaultWords,
  succeeded,
  type Command,
  type Exit,
  type Piped,
  type World,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import { serially } from "../scope/serial";

export const DNS_SD = "/usr/bin/dns-sd";
export const SCUTIL = "/usr/sbin/scutil";
export const SH = "/bin/sh";
export const TEND_SERVICE = "_tend._tcp";
export const NOTHING_LISTENS_PORT = 9;
export const NAME_BYTES = 63;
export const TXT_ENTRY_BYTES = 255;
export const RESTART_FIRST_MS = 1_000;
export const RESTART_MOST_MS = 60_000;

const ANNOUNCING = "announcing this computer on the Wi-Fi";

export type AnnounceState =
  | { readonly kind: "quiet" }
  | {
      readonly kind: "shown";
      readonly relay: string;
      readonly route: string;
      readonly seal: string;
      readonly code: boolean;
    };

type Shown = Extract<AnnounceState, { readonly kind: "shown" }>;

export type Announcer = {
  show(state: AnnounceState): Promise<void>;
  stop(): Promise<void>;
};

export type AnnouncerOptions = {
  readonly world: Pick<World, "processes" | "files" | "clock">;
  readonly report: Report;
};

const byteLength = (text: string): number =>
  new TextEncoder().encode(text).length;

const cutTo = (text: string, most: number): string => {
  let kept = "";
  for (const letter of text) {
    if (byteLength(kept + letter) > most) break;
    kept += letter;
  }
  return kept;
};

const printable = (letter: string): boolean => {
  const point = letter.codePointAt(0) ?? 0;
  return point >= 0x20 && point !== 0x7f && letter !== "\\";
};

export const computerNameOf = (said: string): string =>
  cutTo([...said.trim()].filter(printable).join(""), NAME_BYTES).trim();

const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export const isLoopbackRelay = (relay: string): boolean => {
  const host = new URL(relay).hostname;
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    LOOPBACK_V4.test(host)
  );
};

export const announceRefusal = (shown: Shown): string | null => {
  if (!isPairingPlace(shown))
    return "the relay, route or seal to announce is not well formed";
  if (byteLength(`relay=${shown.relay}`) > TXT_ENTRY_BYTES)
    return "the relay address is too long to announce";
  return null;
};

export const announceCommand = (name: string, shown: Shown): Command =>
  command(
    DNS_SD,
    [
      "-R",
      name,
      TEND_SERVICE,
      "local",
      String(NOTHING_LISTENS_PORT),
      `relay=${shown.relay}`,
      `route=${shown.route}`,
      `seal=${shown.seal}`,
      ...(name === "" ? [] : [`name=${name}`]),
      `code=${shown.code ? 1 : 0}`,
    ],
    "/",
  );

export const ENDS_WITH_INPUT = [
  "exec 3<&0 </dev/null",
  '"$0" "$@" & announcing=$!',
  '{ read -r _ <&3; kill "$announcing"; } 2>/dev/null &',
  "watching=$!",
  'wait "$announcing"',
  "ended=$?",
  'kill "$watching" 2>/dev/null',
  'exit "$ended"',
].join("\n");

export const endingWithInput = (run: Command): Command => ({
  ...run,
  program: SH,
  args: ["-c", ENDS_WITH_INPUT, run.program, ...run.args],
});

const same = (left: Shown, right: Shown): boolean =>
  left.relay === right.relay &&
  left.route === right.route &&
  left.seal === right.seal &&
  left.code === right.code;

const endedWords = (exit: Exit, errors: Uint8Array): string => {
  const said = new TextDecoder().decode(errors).trim().split("\n").at(-1) ?? "";
  return said === ""
    ? `dns-sd stopped: ${howItEnded(exit)}`
    : `dns-sd stopped: ${said}`;
};

export const restartDelayOf = (tries: number): number =>
  Math.min(RESTART_FIRST_MS * 2 ** tries, RESTART_MOST_MS);

type Run = {
  readonly shown: Shown;
  readonly name: string;
  piped: Piped | null;
  timer: unknown;
  tries: number;
};

export const announcer = (options: AnnouncerOptions): Announcer => {
  const { processes, files, clock } = options.world;
  const inTurn = serially();
  let run: Run | null = null;
  let stopped = false;
  let present: Promise<boolean> | null = null;

  const dnsSdHere = (): Promise<boolean> => {
    present ??= files.kind(DNS_SD).then((found) => found.kind !== "missing");
    return present;
  };

  const nameHere = async (): Promise<string> => {
    const output = await processes.run(
      command(SCUTIL, ["--get", "ComputerName"], "/"),
      null,
    );
    return succeeded(output)
      ? computerNameOf(new TextDecoder().decode(output.stdout))
      : "";
  };

  const wantedOf = async (state: AnnounceState): Promise<Shown | null> => {
    if (state.kind === "quiet") return null;
    const refused = announceRefusal(state);
    if (refused !== null) {
      options.report(ANNOUNCING, new Error(refused));
      return null;
    }
    if (isLoopbackRelay(state.relay)) return null;
    return (await dnsSdHere()) ? state : null;
  };

  const later = (current: Run): void => {
    const delay = restartDelayOf(current.tries);
    current.tries += 1;
    current.timer = clock.setTimeout(() => {
      inTurn(async () => {
        if (run !== current || current.piped !== null) return;
        current.timer = null;
        await start(current);
      }).catch((error: unknown) => options.report(ANNOUNCING, error));
    }, delay);
  };

  const watch = async (current: Run, piped: Piped): Promise<void> => {
    const [exit] = await Promise.all([
      piped.group.wait(),
      piped.output.pipeTo(new WritableStream()),
    ]);
    if (run !== current || current.piped !== piped) return;
    current.piped = null;
    options.report(ANNOUNCING, new Error(endedWords(exit, piped.errors())));
    later(current);
  };

  const start = async (current: Run): Promise<void> => {
    const started = await processes.pipe(
      endingWithInput(announceCommand(current.name, current.shown)),
    );
    if (started.kind !== "started") {
      options.report(ANNOUNCING, new Error(spawnFaultWords(started)));
      later(current);
      return;
    }
    current.piped = started.piped;
    void watch(current, started.piped).catch((error: unknown) =>
      options.report(ANNOUNCING, error),
    );
  };

  const end = async (): Promise<void> => {
    const ending = run;
    run = null;
    if (ending === null) return;
    if (ending.timer !== null) clock.clearTimeout(ending.timer);
    if (ending.piped !== null) await ending.piped.group.kill();
  };

  return {
    show: (state) =>
      inTurn(async () => {
        if (stopped) return;
        const wanted = await wantedOf(state);
        if (
          wanted === null
            ? run === null
            : run !== null && same(run.shown, wanted)
        )
          return;
        await end();
        if (wanted === null) return;
        const current: Run = {
          shown: wanted,
          name: await nameHere(),
          piped: null,
          timer: null,
          tries: 0,
        };
        run = current;
        await start(current);
      }),
    stop: () => {
      stopped = true;
      return inTurn(end);
    },
  };
};
