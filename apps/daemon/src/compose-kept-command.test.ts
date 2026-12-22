import { afterEach, describe, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  questionsOf,
  type Call,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import type { Safety } from "./gate/index";
import { KEPT_COMMANDS } from "./runtime/index";
import {
  cleanupScratch,
  FAKE_REPO,
  firstData,
  homeOf,
  kindOfBody,
  LEAP_BUDGET,
  LEAP_MS,
  linesOf,
  linkedPairOn,
  listedOn,
  realBuild,
  ROOT,
  RULES_CHECK,
  sayOf,
  stateValuesOf,
  rpc,
  rulesCode,
  SDK,
  startOn,
  tendyToken,
  TUNNEL_SCRIPT,
  tunnelled,
  until,
  whyOfBody,
  type Severable,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

describe("a tunnel script someone chose at Home, needed by a Tendy on devbox", () => {
  const code = async (): Promise<string> => {
    const at = await rulesCode();
    await writeFile(
      `${at}/toolkits/tunnels.ts`,
      await readFile(join(ROOT, "toolkits/tunnels/index.ts"), "utf8"),
    );
    const builder = await readFile(`${at}/roles/builder.ts`, "utf8");
    await writeFile(
      `${at}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, `"shelf.put", "tunnels.tunnel"`),
    );
    return at;
  };

  const planted = async (safety: Safety = "reviewing") => {
    const pair = await linkedPairOn(
      await code(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const chosen: readonly (readonly [string, Json])[] = [
      ["tunnels.script", TUNNEL_SCRIPT],
      ["tunnels.host", "work.example"],
      ["tunnels.user", "builder"],
      [
        "safety-rules.rules",
        ["tunnels.tunnel *", "tunnels.openHere *"].map((pattern) => ({
          kind: "tool",
          tier: "allow",
          pattern,
        })),
      ],
    ];
    for (const [id, value] of chosen)
      await rpc(pair.home, "settings.write", pair.home.app, {
        tendy: home,
        id,
        path: [],
        value,
      });
    const far = await startOn(pair.home, home, "devbox", safety);
    await listedOn(pair.home, far);
    const open = async (): Promise<unknown> =>
      (
        await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), {
          call: "tunnels.tunnel",
          input: { port: 3000 },
        })
      ).body;
    return { pair, home, far, open };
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
    await rpc(pair.home, "tools.call", tendyToken(pair.home, 0), {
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

  const ranAt = (pair: Severable): readonly string[] =>
    tunnelled
      .filter((one) => one.under === pair.home.under)
      .map((one) => one.args.join(" "));

  const asksAtHome = (
    pair: Severable,
    enough: (asks: readonly Call[]) => boolean,
  ): Promise<readonly Call[]> =>
    until(
      async () => (await firstData(pair.home)).data.asks as readonly Call[],
      enough,
    );

  const reviewerOf = (
    lines: Awaited<ReturnType<typeof linesOf>>,
    tendy: TendyId,
  ) =>
    lines.find(
      (one) => one.parent === tendy && String(one.role) === "safety-reviewer",
    );

  test("Home's reviewer judges it before its first run, and once the Tendy ends, its tunnel closes under the kept allow and Home's reviewer of it ends", async () => {
    const { pair, far, open } = await planted();
    const opening = open();
    const text = await checkAtHome(pair);
    const before = ranAt(pair);
    const reviewer = reviewerOf(await linesOf(pair.home), far);
    await answers(pair, text, "allow");
    const opened = await opening;
    await rpc(pair.far(), "tendies.end", pair.far().app, {
      tendy: far,
      why: "shipped",
    });
    await until(
      async () => ranAt(pair),
      (ran) => ran.includes("stop 3000"),
    );
    const toReviewer = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      async () =>
        kindOfBody(
          (
            await rpc(pair.home, "tendies.say", pair.home.app, {
              tendy: reviewer!.id,
              words: "still there?",
              id: sayOf("still there?"),
              goes: "now",
              files: [],
              pointed: [],
            })
          ).body,
        ),
      (seen) => seen === "refused gone",
    );
    await pair.stop();
    expect([
      before,
      reviewer?.machine,
      kindOfBody(opened as Json),
      toReviewer,
    ]).toEqual([[], "local", "done", "refused gone"]);
    expect(text).toContain("The tunnel script on this Mac (tunnels.script)");
    expect(text).toContain(TUNNEL_SCRIPT);
  });

  test("where Safety lets every call of the Tendy through, it runs unjudged, and once the Tendy ends its tunnel closes though Home reviews each call", async () => {
    const { pair, far, open } = await planted("yolo");
    const opened = kindOfBody((await open()) as Json);
    await rpc(pair.far(), "tendies.end", pair.far().app, {
      tendy: far,
      why: "shipped",
    });
    const ran = await until(
      async () => ranAt(pair),
      (seen) => seen.includes("stop 3000"),
    );
    const checks = pair.home.program
      .deliveries()
      .filter((one) => RULES_CHECK.test(one.text));
    await pair.stop();
    expect([opened, ran, checks]).toEqual([
      "done",
      ["3000", "ls", "ls", "stop 3000"],
      [],
    ]);
  });

  test("refused, it does not run, the Tendy on devbox hears which setting and why, and the person is asked at Home, where allowing it lets the next call run", async () => {
    const { pair, open } = await planted();
    const opening = open();
    await answers(pair, await checkAtHome(pair), "refuse");
    const said = whyOfBody((await opening) as Json);
    const ask = (await asksAtHome(pair, (asks) => asks.length > 0))[0]!;
    const before = ranAt(pair);
    const answered = await rpc(pair.home, "asks.answer", pair.home.app, {
      ask: ask.id,
      version: ask.version,
      replies: [{ kind: "picked", labels: ["Allow this value"], words: "" }],
    });
    const opened = await open();
    await pair.stop();
    expect(said).toContain(
      "Safety refused the command kept in The tunnel script on this Mac (tunnels.script, set in Home), so Tend did not run it: It reaches the person's own box.",
    );
    expect(questionsOf(ask)[0]?.question).toBe(
      "Safety stopped the command kept in The tunnel script on this Mac, set in Home. Let Tend run it?",
    );
    expect(ask.context).toContain(
      `│ command: ${TUNNEL_SCRIPT}\n\nAfter it, Tend adds a port to open, \`ls\` to list, or \`stop\` and a port to close.`,
    );
    expect([before, answered.status, kindOfBody(opened as Json)]).toEqual([
      [],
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
      id: "tunnels.script",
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
      id: "tunnels.script",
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
