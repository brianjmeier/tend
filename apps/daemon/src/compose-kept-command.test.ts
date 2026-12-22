import { afterEach, describe, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";

import {
  questionsOf,
  type Call,
  type Json,
} from "../../../packages/protocol/src/index";
import { KEPT_COMMANDS } from "./runtime/index";
import {
  cleanupScratch,
  FAKE_REPO,
  firstData,
  homeOf,
  kindOfBody,
  linkedPairOn,
  realBuild,
  RULES_CHECK,
  stateValuesOf,
  rpc,
  rulesCode,
  SDK,
  startOn,
  tendyToken,
  until,
  whyOfBody,
  type Severable,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const SCRIPT = "/stand-in/keeper";

const KEEPER = `import { defineToolkit, done, text } from "tend";

export default defineToolkit({
  id: "keeper",
  name: "Keeper",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "machines",
      id: "keeper.script",
      label: "The keeper's script",
      default: "keeper",
      control: { kind: "text", trims: true },
      refuses: () => null,
      critical: { why: "it names the script run here", runs: "reviewed" },
    },
  ],
  secrets: [],
  tools: {
    run: {
      says: "Runs the script.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => {
        const script = tend.setting("keeper.script", text);
        if (script.kind === "refused") return { kind: "refused", refusal: script.refusal };
        const may = await tend.keptCommand({
          setting: "keeper.script",
          line: script.value,
          adds: "a port to open",
          cwd: "/",
        });
        return may.kind === "done" ? done("ran", script.value) : may;
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
`;

describe("a command kept in a setting at Home, needed by a Tendy there", () => {
  const code = async (): Promise<string> => {
    const at = await rulesCode();
    await writeFile(`${at}/toolkits/keeper.ts`, KEEPER);
    const builder = await readFile(`${at}/roles/builder.ts`, "utf8");
    await writeFile(
      `${at}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, `"shelf.put", "keeper.run"`),
    );
    return at;
  };

  const planted = async () => {
    const pair = await linkedPairOn(
      await code(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const chosen: readonly (readonly [string, Json])[] = [
      ["keeper.script", SCRIPT],
      [
        "safety-rules.rules",
        [{ kind: "tool", tier: "allow", pattern: "keeper.run *" }],
      ],
    ];
    for (const [id, value] of chosen)
      await rpc(pair.home, "settings.write", pair.home.app, {
        tendy: home,
        id,
        path: [],
        value,
      });
    const builder = await startOn(pair.home, home, "local", "reviewing");
    const open = async (): Promise<unknown> =>
      (
        await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
          call: "keeper.run",
          input: {},
        })
      ).body;
    return { pair, home, builder, open };
  };

  const checkAtHome = async (pair: Severable): Promise<string> => {
    const [text] = await until(
      async () =>
        pair.home.program
          .deliveries()
          .map((one) => one.text)
          .filter((one) => RULES_CHECK.test(one)),
      (seen) => seen.length > 0,
    );
    return text ?? "";
  };

  const answers = async (
    pair: Severable,
    text: string,
    verdict: "allow" | "refuse",
  ): Promise<void> => {
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 1), {
      call: "safety-rules.verdict",
      input: {
        check: RULES_CHECK.exec(text)?.[1] ?? "",
        verdict,
        reason: "It reaches the person's own box.",
        words: [],
        presses: [],
      },
    });
  };

  const asksAtHome = (
    pair: Severable,
    enough: (asks: readonly Call[]) => boolean,
  ): Promise<readonly Call[]> =>
    until(
      async () => (await firstData(pair.home)).data.asks as readonly Call[],
      enough,
    );

  test("Safety's reviewer reads which setting keeps it, and once it is allowed the call that waited runs it", async () => {
    const { pair, open } = await planted();
    const opening = open();
    const text = await checkAtHome(pair);
    await answers(pair, text, "allow");
    const opened = await opening;
    await pair.stop();
    expect(opened).toEqual({ kind: "done", done: { ran: SCRIPT } });
    expect(text).toContain("The keeper's script (keeper.script)");
    expect(text).toContain(SCRIPT);
  });

  test("refused, it does not run, the Tendy hears which setting and why, and the person is asked, where allowing it lets the next call run", async () => {
    const { pair, open } = await planted();
    const opening = open();
    await answers(pair, await checkAtHome(pair), "refuse");
    const said = whyOfBody((await opening) as Json);
    const ask = (await asksAtHome(pair, (asks) => asks.length > 0))[0]!;
    const answered = await rpc(pair.home, "asks.answer", pair.home.app, {
      ask: ask.id,
      version: ask.version,
      replies: [{ kind: "picked", labels: ["Allow this value"], words: "" }],
    });
    const opened = await open();
    await pair.stop();
    expect(said).toContain(
      "Safety refused the command kept in The keeper's script (keeper.script, set in Home), so Tend did not run it: It reaches the person's own box.",
    );
    expect(questionsOf(ask)[0]?.question).toBe(
      "Safety stopped the command kept in The keeper's script, set in Home. Let Tend run it?",
    );
    expect(ask.context).toContain(
      `│ command: ${SCRIPT}\n\nAfter it, Tend adds a port to open.`,
    );
    expect([answered.status, kindOfBody(opened as Json)]).toEqual([
      200,
      "done",
    ]);
  });

  test("refused, the ask at Home closes once Home's setting no longer holds that script", async () => {
    const { pair, home, open } = await planted();
    const opening = open();
    await answers(pair, await checkAtHome(pair), "refuse");
    await opening;
    const asked = await asksAtHome(pair, (asks) => asks.length > 0);
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "keeper.script",
      path: [],
      value: null,
    });
    const left = await asksAtHome(pair, (asks) => asks.length === 0);
    await pair.stop();
    expect([asked.length, left]).toEqual([1, []]);
  });

  test("refused by the person, and restarted since, Home ends that refusal once its setting holds another script, and Safety's own stands", async () => {
    const { pair, home, open } = await planted();
    const opening = open();
    await answers(pair, await checkAtHome(pair), "refuse");
    await opening;
    const ask = (await asksAtHome(pair, (asks) => asks.length > 0))[0]!;
    await rpc(pair.home, "asks.answer", pair.home.app, {
      ask: ask.id,
      version: ask.version,
      replies: [{ kind: "picked", labels: ["Refuse"], words: "" }],
    });
    const stands = whyOfBody((await open()) as Json);
    const again = await pair.restartHome();
    const verdicts = async (): Promise<readonly string[]> => {
      const kept = (await stateValuesOf(again)).get(KEPT_COMMANDS);
      return Array.isArray(kept)
        ? (
            kept as readonly {
              readonly by: string;
              readonly verdict: string;
            }[]
          ).map((one) => `${one.by}: ${one.verdict}`)
        : [];
    };
    const before = await verdicts();
    await rpc(again, "settings.write", again.app, {
      tendy: home,
      id: "keeper.script",
      path: [],
      value: "other-script",
    });
    const after = await until(
      verdicts,
      (now) => !now.includes("person: refused"),
    );
    await pair.stop();
    expect([stands, before, after]).toEqual([
      expect.stringContaining("The person refused the command kept in"),
      ["person: refused", "reviewer: refused"],
      ["person: unjudged", "reviewer: refused"],
    ]);
  });
});
