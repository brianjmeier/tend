import { LANES } from "../../../packages/pipe/src/index";
import { lines } from "../../../packages/programs/src/lines";
import { ADAPTERS, doorOf } from "../../../packages/programs/src/adapters";
import { KINDS } from "../../../packages/programs/src/entries";
import { realWorld } from "../../../packages/world/src/real";
import { TAKE_OVER_MS } from "../../daemon/src/machines/take-over";
import { holderLine } from "../../daemon/src/state/holder";
import { hook } from "./hook";
import { handOver } from "./lane";
import { relay } from "./relay";
import { IF_FREE, startApart } from "./start";
import { REAL_SIGNALS, stopHere, type StopHow } from "./stop";

const TOKEN = "TEND_TENDY_TOKEN";
const USAGE = `usage: tend-daemon helper mcp --socket <path> | tend-daemon helper hook --socket <path> --kind <kind> [--server <name>] | tend-daemon helper lane --socket <path> <${LANES.join("|")}> | tend-daemon helper start --log <path> [--if-free <state folder>] -- <daemon command…> | tend-daemon helper stop --state <folder> (--ask | --kill <pid>)`;

const howOf = (words: readonly string[]): StopHow | null => {
  if (words.length === 1 && words[0] === "--ask") return { kind: "ask" };
  const pid = Number(words[1]);
  return words.length === 2 &&
    words[0] === "--kill" &&
    Number.isSafeInteger(pid) &&
    pid > 1
    ? { kind: "kill", pid }
    : null;
};

const refuse = (why: string): never => {
  process.stderr.write(`tend helper: ${why}\n`);
  process.exit(2);
};

const written = (
  stream: NodeJS.WriteStream,
  text: string | Uint8Array,
): Promise<void> =>
  new Promise((resolve, reject) => {
    if (text.length === 0) resolve();
    else stream.write(text, (error) => (error ? reject(error) : resolve()));
  });

export const runHelper = async (args: readonly string[]): Promise<void> => {
  const [job, ...rest] = args;
  const world = realWorld();

  if (job === "mcp") {
    const [flag, socket] = rest;
    if (flag !== "--socket" || socket === undefined || rest.length !== 2)
      refuse(USAGE);
    const token = world.env.var(TOKEN) ?? refuse(`${TOKEN} is not set`);
    await relay({
      http: world.http,
      socket: socket ?? "",
      token,
      lines: lines(Bun.stdin.stream()),
      write: (line) => written(process.stdout, `${line}\n`),
    });
  } else if (job === "hook") {
    const [socketFlag, socket, kindFlag, kind, ...more] = rest;
    const [serverFlag, server] = more;
    if (
      socketFlag !== "--socket" ||
      socket === undefined ||
      kindFlag !== "--kind" ||
      kind === undefined ||
      (more.length !== 0 && (more.length !== 2 || serverFlag !== "--server"))
    )
      refuse(USAGE);
    const door =
      doorOf(ADAPTERS, kind ?? "") ??
      refuse(`the hook speaks for ${KINDS.join(", ")}, not ${kind}`);
    const said = await hook({
      http: world.http,
      clock: world.clock,
      socket: socket ?? "",
      token: world.env.var(TOKEN),
      door,
      server: server ?? null,
      stdin: await Bun.stdin.text(),
    });
    await written(process.stdout, said.stdout);
    await written(process.stderr, said.stderr);
    process.exit(said.code);
  } else if (job === "lane") {
    const [flag, socket, named] = rest;
    if (flag !== "--socket" || socket === undefined || rest.length !== 3)
      refuse(USAGE);
    const lane = LANES.find((known) => known === named) ?? refuse(USAGE);
    const dialed = await world.sockets.dial(socket ?? "");
    if (dialed.kind === "dialed")
      await handOver(dialed.wire, lane, Bun.stdin.stream(), (bytes) =>
        written(process.stdout, bytes),
      );
    else refuse(`the daemon does not answer on ${socket}: ${dialed.why}`);
    process.exit(0);
  } else if (job === "start") {
    const [flag, log, ...more] = rest;
    const state = more[0] === IF_FREE ? more[1] : null;
    const [apart, ...daemon] = state === null ? more : more.slice(2);
    if (
      flag !== "--log" ||
      log === undefined ||
      state === undefined ||
      apart !== "--" ||
      daemon.length === 0
    )
      refuse(USAGE);
    const ifFree =
      typeof state !== "string"
        ? null
        : {
            state,
            holder: holderLine({
              pid: process.pid,
              words: `the tend helper's start with pid ${process.pid}`,
            }),
          };
    const said = await startApart(
      world,
      log ?? "",
      daemon,
      Bun.stdin.stream(),
      ifFree,
    );
    await written(process.stdout, said.stdout);
    await written(process.stderr, said.stderr);
    process.exit(said.code);
  } else if (job === "stop") {
    const [flag, state, ...told] = rest;
    const how = howOf(told);
    if (flag !== "--state" || state === undefined || how === null)
      refuse(USAGE);
    else {
      const said = await stopHere(
        world,
        state,
        how,
        REAL_SIGNALS,
        holderLine({
          pid: process.pid,
          words: `the tend helper's stop with pid ${process.pid}`,
        }),
        TAKE_OVER_MS,
      );
      await written(process.stdout, said.stdout);
      await written(process.stderr, said.stderr);
      process.exit(said.code);
    }
  } else {
    refuse(USAGE);
  }
};
