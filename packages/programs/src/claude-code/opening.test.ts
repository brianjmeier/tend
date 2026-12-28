import { describe, expect, test } from "bun:test";

import { command } from "../../../world/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
import { fieldsOf, type Fields } from "../fields";
import { lineBytes, lines } from "../lines";
import { began, OPENS_WITHIN_MS, SPEAKS_WITHIN_MS } from "./opening";

const PROGRAM = "/bin/claude";

/** Tend's own settings, as Claude Code later says what is in effect. */
const tendsOwn = (word: string): Fields => ({
  disableAllHooks: false,
  env: { MODE: "0" },
  hooks: { SessionStart: [{ word }], PreToolUse: [{ matcher: "x" }] },
});

const starting = async (w: FakeWorld, settings: Fields) => {
  w.processes.script(PROGRAM, { kind: "runs" });
  let word = "";
  const beginning = began(
    w.world,
    (asked) => {
      word = asked;
      return {
        command: command(PROGRAM, [asked], "/work"),
        settings: tendsOwn(asked),
      };
    },
    settings,
    new AbortController().signal,
  );
  const program = await w.processes.piped();
  return { beginning, program, word };
};

const says = (program: PipedProgram, frame: object): Promise<void> =>
  program.says.write(lineBytes(JSON.stringify(frame)));

const spoken = (word: string): object => ({
  type: "system",
  subtype: "hook_response",
  output: JSON.stringify({ suppressOutput: true, word }),
});

/** Answers what it is asked, refuses this setting, and at the end says what is in effect. */
const taking = (
  program: PipedProgram,
  refuses: string | null,
  effective: Fields,
): readonly string[] => {
  const asked: string[] = [];
  void (async () => {
    for await (const line of lines(program.sent)) {
      const { request_id: id, request } = JSON.parse(line);
      const key = Object.keys(fieldsOf(request.settings))[0] ?? null;
      asked.push(key ?? request.subtype);
      await says(program, {
        type: "control_response",
        response: {
          subtype: key !== null && key === refuses ? "error" : "success",
          request_id: id,
          response: { effective },
        },
      });
    }
  })();
  return asked;
};

describe("Claude Code is given over once Tend's gate is in force", () => {
  test("which its own word says, before anything is written to it, and then takes each setting on its own", async () => {
    const w = fakeWorld(FAKE_START);
    const { beginning, program, word } = await starting(w, {
      model: 7,
      language: "nl",
      permissions: { deny: ["Read(.env)"] },
    });
    await says(program, { type: "system", subtype: "early" });
    await says(program, spoken(word));
    const asked = taking(program, "model", {
      ...tendsOwn(word),
      language: "nl",
      env: { MODE: "0", OTHER: "1" },
    });
    const open = await beginning;
    expect(asked).toEqual([
      "get_settings",
      "permissions",
      "model",
      "language",
      "get_settings",
    ]);
    if (open.kind !== "open") throw new Error(open.kind);
    expect(open.refused).toEqual(["model"]);
    await says(program, { type: "system", subtype: "later" });
    const heard: unknown[] = [];
    for await (const line of open.lines) {
      const { type, subtype } = JSON.parse(line);
      if (type === "system") heard.push(subtype);
      if (heard.length === 2) break;
    }
    expect(heard).toEqual(["early", "later"]);
  });

  test("and where a value of what forbids is refused, that one alone is left out, by name", async () => {
    const w = fakeWorld(FAKE_START);
    const { beginning, program, word } = await starting(w, {
      sandbox: { enabled: "yes", network: { deniedDomains: ["a", 7, "b"] } },
    });
    let has: unknown = null;
    void (async () => {
      for await (const line of lines(program.sent)) {
        const { request_id: id, request } = JSON.parse(line);
        const given = JSON.stringify(request.settings ?? {});
        const isOdd = /"yes"|7/.test(given);
        if (request.settings !== undefined && !isOdd) has = request.settings;
        await says(program, {
          type: "control_response",
          response: {
            subtype: isOdd ? "error" : "success",
            request_id: id,
            response: { effective: tendsOwn(word) },
          },
        });
      }
    })();
    await says(program, spoken(word));
    const open = await beginning;
    expect([open.kind === "open" && open.refused, has]).toEqual([
      ["sandbox.enabled", "sandbox.network.deniedDomains 7"],
      { sandbox: { network: { deniedDomains: ["a", "b"] } } },
    ]);
  });

  for (const [what, change] of [
    ["its hook is gone", { hooks: { SessionStart: [], PreToolUse: [] } }],
    ["hooks are switched off", { disableAllHooks: true }],
    ["one of its modes is another", { env: { MODE: "1" } }],
  ] as const)
    test(`and only while Tend's own settings still stand after the project's: where ${what} it is ended`, async () => {
      const w = fakeWorld(FAKE_START);
      const { beginning, program, word } = await starting(w, { model: "x" });
      taking(program, null, { ...tendsOwn(word), ...change });
      await says(program, spoken(word));
      expect((await beginning).kind).toBe("shut");
    });

  test("and is never asked to take what is Tend's own to set", async () => {
    for (const own of [{ hooks: {} }, { disableAllHooks: true }]) {
      const w = fakeWorld(FAKE_START);
      const { beginning, program, word } = await starting(w, own);
      const asked = taking(program, null, tendsOwn(word));
      await says(program, spoken(word));
      expect([(await beginning).kind, asked]).toEqual([
        "shut",
        ["get_settings"],
      ]);
    }
  });

  test("and one that ended before it took a word says itself why", async () => {
    const w = fakeWorld(FAKE_START);
    const { processes } = w.world;
    const world = {
      ...w.world,
      processes: {
        ...processes,
        pipe: async (...asked: Parameters<typeof processes.pipe>) => {
          const started = await processes.pipe(...asked);
          if (started.kind !== "started") return started;
          const { piped } = started;
          const write = async () => {
            throw new Error("the pipe is closed");
          };
          return {
            ...started,
            piped: { ...piped, input: { ...piped.input, write } },
          };
        },
      },
    };
    const { beginning, program } = await starting({ ...w, world }, {});
    await program.errors.write(new TextEncoder().encode("no such file\n"));
    w.processes.end(program.group, { kind: "code", code: 1 });
    expect(await beginning).toEqual({ kind: "ended", why: "no such file" });
  });

  for (const [how, after] of [
    ["another word", SPEAKS_WITHIN_MS],
    ["silence once it is up", SPEAKS_WITHIN_MS],
    ["silence from the start", OPENS_WITHIN_MS],
    ["the end", 0],
  ] as const)
    test(`and never without it: with ${how} it is ended, and was told nothing`, async () => {
      const w = fakeWorld(FAKE_START);
      const { beginning, program, word } = await starting(w, { model: "x" });
      const told: string[] = [];
      void (async () => {
        for await (const line of lines(program.sent)) {
          const { request_id: id, request } = JSON.parse(line);
          told.push(request.subtype);
          if (how !== "silence from the start")
            await says(program, {
              type: "control_response",
              response: {
                subtype: "success",
                request_id: id,
                response: { word },
              },
            });
        }
      })();
      if (how === "another word") {
        await says(program, spoken("another"));
        await says(program, { type: "user", message: { content: word } });
      }
      if (how === "the end")
        w.processes.end(program.group, { kind: "code", code: 1 });
      const waits = (): number => (after === SPEAKS_WITHIN_MS ? 2 : 1);
      while (after > 0 && w.clock.pending().length < waits())
        await new Promise<void>((resolve) => setImmediate(resolve));
      w.clock.advance(after);
      expect([(await beginning).kind, told]).toEqual([
        how === "the end" ? "ended" : "shut",
        ["get_settings"],
      ]);
    });
});
