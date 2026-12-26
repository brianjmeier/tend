import { describe, expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import { isRefused } from "../../../../packages/client/src/index";
import { SettingId } from "../../../../packages/protocol/src/index";
import { allowingOf, notAllowedWords, sensesFirst } from "./senses";

const LISTEN = SettingId.spelled("overlay.listen");
const WATCH = SettingId.spelled("overlay.watch");
const KEYS = SettingId.spelled("overlay.keys");

const asking = (script: Script) => {
  const client = fakeClient({ reachable: true, script, stream: [], live: [] });
  const written: string[] = [];
  const write = sensesFirst(client.call, async (id, value) => {
    written.push(`${id} ${JSON.stringify(value)}`);
    return "written";
  });
  return {
    client,
    written,
    write,
    asked: () =>
      client.calls
        .filter((call) => call.name === "overlay.allow")
        .map((call) => call.input),
  };
};

const allowing = (allowed: {
  readonly screen: boolean;
  readonly accessibility: boolean;
  readonly microphone: boolean;
  readonly speech: boolean;
}): Script => ({ "overlay.allow": () => answered(allowed) });

describe("turning listening or watching on in Settings", () => {
  test("asks macOS for that sense first, from the window, and writes the switch once it is allowed", async () => {
    const run = asking(
      allowing({
        screen: true,
        accessibility: true,
        microphone: true,
        speech: true,
      }),
    );
    expect([
      await run.write(LISTEN, true),
      await run.write(WATCH, true),
    ]).toEqual(["written", "written"]);
    expect([run.asked(), run.written]).toEqual([
      [{ senses: ["hearing"] }, { senses: ["seeing"] }],
      ["overlay.listen true", "overlay.watch true"],
    ]);
  });

  test("what macOS refused keeps the switch off and is named, Accessibility too, since without it nobody can tell whether a file panel is up", async () => {
    const run = asking(
      allowing({
        screen: false,
        accessibility: false,
        microphone: true,
        speech: false,
      }),
    );
    const listened = await run.write(LISTEN, true);
    const watched = await run.write(WATCH, true);
    expect([
      isRefused(listened) && listened.why,
      isRefused(watched) && watched.why,
      run.written,
    ]).toEqual([
      notAllowedWords(["Speech Recognition"]),
      notAllowedWords(["Screen Recording", "Accessibility"]),
      [],
    ]);
  });

  test("turning a sense off, or any other setting, asks macOS nothing", async () => {
    const run = asking(
      allowing({
        screen: false,
        accessibility: false,
        microphone: false,
        speech: false,
      }),
    );
    expect([
      await run.write(LISTEN, false),
      await run.write(KEYS, "Control+Option+KeyT"),
    ]).toEqual(["written", "written"]);
    expect(run.asked()).toEqual([]);
  });

  test("a Mac that cannot be asked refuses in its own words and writes nothing", async () => {
    const run = asking({
      "overlay.allow": () =>
        failed(
          400,
          "invalid",
          "Glancing at the screen and listening need Tend for macOS with its tend-computer helper.",
        ),
    });
    const answer = await run.write(LISTEN, true);
    expect([isRefused(answer) && answer.why, run.written]).toEqual([
      "Glancing at the screen and listening need Tend for macOS with its tend-computer helper.",
      [],
    ]);
  });
});

describe("asking macOS at the first use that needs a sense", () => {
  const GRANTED = {
    screen: true,
    accessibility: true,
    microphone: true,
    speech: true,
  };

  const using = (script: Script) => {
    const run = asking(script);
    return { ...run, allow: allowingOf(run.client.call) };
  };

  test("what macOS already allows is only looked up, so nobody is asked anything", async () => {
    const run = using(allowing(GRANTED));
    expect([
      await run.allow("hearing"),
      await run.allow("seeing"),
      run.asked(),
    ]).toEqual([null, null, [{ senses: [] }, { senses: [] }]]);
  });

  test("what is missing is asked for once, and allowed there it is used at once", async () => {
    let microphone = false;
    const run = using({
      "overlay.allow": (input) => {
        if ((input as { senses: readonly string[] }).senses.length > 0)
          microphone = true;
        return answered({ ...GRANTED, microphone });
      },
    });
    expect([await run.allow("hearing"), run.asked()]).toEqual([
      null,
      [{ senses: [] }, { senses: ["hearing"] }],
    ]);
  });

  test("what macOS refused is named, and a Mac that cannot be asked says why in its own words", async () => {
    const denied = using(
      allowing({ ...GRANTED, microphone: false, speech: false, screen: false }),
    );
    const away = using({
      "overlay.allow": () => failed(400, "invalid", "This needs the Mac app."),
    });
    expect([
      await denied.allow("hearing"),
      await denied.allow("seeing"),
      await away.allow("seeing"),
      away.asked(),
    ]).toEqual([
      "macOS did not allow Microphone, Speech Recognition. Allow Tend in System Settings under Privacy & Security.",
      "macOS did not allow Screen Recording. Allow Tend in System Settings under Privacy & Security. If Tend is already on under Screen Recording, remove it there and add it again.",
      "This needs the Mac app.",
      [{ senses: [] }],
    ]);
  });
});
