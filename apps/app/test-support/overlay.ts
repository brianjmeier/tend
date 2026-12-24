import {
  SayId,
  SettingId,
  type Json,
  type TendyId,
  type ListedSetting,
  type Control,
  tendJobListed,
} from "../../../packages/protocol/src/index";
import { OVERLAY_ON_SETTING } from "../../../packages/protocol/src/overlay";
import { macHelperOf } from "../../../packages/world/src/index";
import { connectedApp } from "./connected-app";
import {
  callAs,
  homeTendy,
  PERSON,
  start,
  tendyOf,
  transcript,
  yoloAtHome,
} from "../../../tests/acceptance/steps";

export const overlaySetting = (
  id: string,
  value: string | boolean,
  control: Control,
  initial: string | boolean,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label: id, control, value },
  heading: "Tend",
  job: tendJobListed("look"),
  chosen: true,
  from: { kind: "machine" },
  above: { kind: "default" },
  passes: null,
  aboveValue: initial,
  default: initial,
  items: null,
  critical: null,
});

export const overlayHome = async (...settings: SettingId[]) => {
  const { client, daemons } = await connectedApp();
  const daemon = daemons.daemon(0);
  const home = await homeTendy(daemon);
  const { processes, world, clock } = daemons.world(0);
  const helper = macHelperOf(world.program);
  if (helper === null)
    throw new Error("The test daemon needs a computer helper");
  const program = daemons.program(0);
  const write = async (id: SettingId, value: Json): Promise<void> => {
    const answer = await daemon.call(
      "settings.writeHere",
      { id, path: [], value },
      PERSON,
    );
    if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  };
  await write(SettingId.spelled(OVERLAY_ON_SETTING), "on");
  for (const id of settings) await write(id, true);
  const microphone = async () => {
    const mic = await processes.piped();
    return {
      asked: async (): Promise<string> => {
        const line = await mic.sent.getReader().read();
        return line.done ? "" : new TextDecoder().decode(line.value);
      },
      speak: (...words: string[]) =>
        mic.says.write(
          new TextEncoder().encode(
            words
              .map(
                (said) =>
                  JSON.stringify({ kind: "heard", said, final: true }) + "\n",
              )
              .join(""),
          ),
        ),
      end: () => processes.end(mic.group, { kind: "code", code: 0 }),
    };
  };
  return {
    client,
    clock,
    id: home,
    program,
    write,
    microphone,
    stop: daemons.stop,
    listen: () => processes.scriptOnce(helper, [], { kind: "runs" }),
    show: (title: string) => {
      const glance = {
        kind: "seen",
        app: "Terminal",
        of: [],
        pid: 70,
        title,
        text: `${title} output`,
        fingerprint: btoa("x".repeat(256)),
      };
      processes.script(helper, {
        kind: "answers",
        to: ({ stdin }) => ({
          exit: { kind: "code", code: 0 },
          stdout: new TextEncoder().encode(
            JSON.stringify(
              JSON.parse(new TextDecoder().decode(stdin)).action === "still"
                ? { still: true }
                : glance,
            ),
          ),
          stderr: new Uint8Array(),
        }),
      });
    },
    unallowed: (app: string) =>
      processes.script(helper, {
        kind: "ends",
        output: {
          exit: { kind: "code", code: 0 },
          stdout: new TextEncoder().encode(
            JSON.stringify({ kind: "named", app }),
          ),
          stderr: new Uint8Array(),
        },
      }),
    allow: () =>
      processes.script(helper, {
        kind: "ends",
        output: {
          exit: { kind: "code", code: 0 },
          stdout: new TextEncoder().encode(
            JSON.stringify({
              screen: true,
              accessibility: true,
              microphone: true,
              speech: true,
            }),
          ),
          stderr: new Uint8Array(),
        },
      }),
    refuse: (why: string) =>
      processes.script(helper, {
        kind: "ends",
        output: {
          exit: { kind: "code", code: 1 },
          stdout: new Uint8Array(),
          stderr: new TextEncoder().encode(why),
        },
      }),
    ask: async (words: string) => {
      const answer = await daemon.call(
        "tendies.say",
        {
          tendy: home,
          words,
          id: SayId.spelled(world.ids.mint()),
          goes: "now",
          files: [],
          pointed: [],
        },
        PERSON,
      );
      if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
    },
    builder: async () => {
      await yoloAtHome(daemon);
      return start(
        daemon,
        home,
        "builder",
        "Put the page up.",
        "local",
        PERSON,
      );
    },
    mail: async (from: TendyId, words: string) => {
      const answer = await callAs(daemon, from, "crew.mail", {
        to: home,
        body: words,
      });
      if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
    },
    state: async () => (await tendyOf(daemon, home))?.state.kind,
    rows: () => transcript(daemon, home),
  };
};
