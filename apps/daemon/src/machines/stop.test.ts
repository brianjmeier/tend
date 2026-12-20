import { afterEach, describe, expect, test } from "bun:test";

import { fakePipe } from "../../../../packages/pipe/src/fake";
import type { Pipe } from "../../../../packages/pipe/src/index";
import { manualClock, FAKE_START } from "../../../../packages/world/src/fake";
import type { MachineId, Output } from "../../../../packages/world/src/index";
import {
  parkedPipe,
  parking,
  stateOfDaemon,
  stopFar,
  stopScript,
  type Stopper,
} from "./stop";

const STOPPED_WORDS =
  "it was stopped from the machine you sit at, and Start in its settings starts it again";

const devbox = "devbox" as MachineId;
const STOPPER: Stopper = {
  helper: ["/opt/tend", "helper"],
  state: "/far/tend/state",
};
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const lives: AbortController[] = [];

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort());
});

const lifeOf = (): AbortSignal => {
  const life = new AbortController();
  lives.push(life);
  return life.signal;
};

const said = (code: number, stdout: string, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: encoder.encode(stdout),
  stderr: encoder.encode(stderr),
});

const shelled = (
  output: Output,
): { readonly pipe: Pipe; readonly scripts: string[] } => {
  const pipe = fakePipe();
  const scripts: string[] = [];
  pipe.shell(devbox, (script) => {
    scripts.push(decoder.decode(script));
    return output;
  });
  return { pipe, scripts };
};

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
};

describe("Home stops a linked machine's daemon through the helper there, not through the daemon", () => {
  test("the script runs the helper's stop on the far state folder, asking or killing a named pid", () => {
    expect(decoder.decode(stopScript(STOPPER, { kind: "ask" }))).toBe(
      "exec '/opt/tend' 'helper' 'stop' '--state' '/far/tend/state' '--ask'\n",
    );
    expect(
      decoder.decode(stopScript(STOPPER, { kind: "kill", pid: 4242 })),
    ).toBe(
      "exec '/opt/tend' 'helper' 'stop' '--state' '/far/tend/state' '--kill' '4242'\n",
    );
  });

  test("the helper's answers read as stopped, nothing running, or still held by a pid", async () => {
    const clock = manualClock(FAKE_START);
    const answers = await Promise.all(
      [
        said(0, "stopped\n", ""),
        said(0, "nothing-running\n", ""),
        said(
          3,
          "still-held 4242\n",
          "the daemon with pid 4242 was asked to stop and still holds /far/tend/state after 30 s\n",
        ),
      ].map((output) =>
        stopFar(
          shelled(output).pipe,
          devbox,
          STOPPER,
          { kind: "ask" },
          clock,
          lifeOf(),
        ),
      ),
    );
    expect(answers).toEqual([
      { kind: "stopped" },
      { kind: "nothingRunning" },
      { kind: "stillHeld", pid: 4242 },
    ]);
  });

  test("a helper that fails, or a machine that cannot be reached, is refused in words", async () => {
    const clock = manualClock(FAKE_START);
    const failing = await stopFar(
      shelled(
        said(
          1,
          "",
          "/far/tend/state is held by someone, which names no pid to stop\n",
        ),
      ).pipe,
      devbox,
      STOPPER,
      { kind: "ask" },
      clock,
      lifeOf(),
    );
    const unreached = await stopFar(
      fakePipe(),
      devbox,
      STOPPER,
      { kind: "ask" },
      clock,
      lifeOf(),
    );
    expect(failing).toEqual({
      kind: "refused",
      why: "devbox refused the stop: /far/tend/state is held by someone, which names no pid to stop",
    });
    expect(
      unreached.kind === "refused" ? unreached.why : unreached.kind,
    ).toContain("devbox");
  });

  test("the state folder is read from the --under the far daemon is started with", () => {
    expect(
      stateOfDaemon([
        "/opt/tend",
        "--under",
        "/far/tend",
        "--code",
        "/far/code",
      ]),
    ).toEqual({ kind: "read", state: "/far/tend/state" });
    expect(stateOfDaemon(["/opt/tend", "--code", "/far/code"]).kind).toBe(
      "refused",
    );
  });
});

describe("a parked link opens no lane until it is let go", () => {
  test("lanes opened while parked are refused at once, saying the machine is stopped, a run goes through, and once unparked lanes open", async () => {
    const pipe = fakePipe();
    pipe.shell(devbox, () => said(0, "ran\n", ""));
    pipe.serve(devbox);
    const parked = parking(true);
    const gated = parkedPipe(pipe, parked);
    const refusedWhile = await gated.open(devbox, "control", lifeOf());
    const ran = await gated.run(devbox, encoder.encode("true"), lifeOf());
    parked.unpark();
    expect([
      refusedWhile,
      ran.kind,
      (await gated.open(devbox, "control", lifeOf())).kind,
    ]).toEqual([{ kind: "refused", why: STOPPED_WORDS }, "ran", "opened"]);
  });

  test("waiting for a parked link ends when it is unparked, or with its signal", async () => {
    const parked = parking(true);
    let woken = false;
    void parked.until(lifeOf()).then(() => {
      woken = true;
    });
    await settle();
    const before = woken;
    parked.unpark();
    await settle();
    const stop = new AbortController();
    parked.park();
    const waiting = parked.until(stop.signal);
    stop.abort(new Error("the link was stopped"));
    expect([
      before,
      woken,
      await waiting.then(
        () => "woken",
        (error: unknown) => (error as Error).message,
      ),
    ]).toEqual([false, true, "the link was stopped"]);
  });
});
