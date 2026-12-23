import { afterEach, expect, test } from "bun:test";
import { cp, readFile, writeFile } from "node:fs/promises";
import type { Json } from "../../../packages/protocol/src/index";
import {
  ACCEPTANCE,
  cleanupScratch,
  DEVBOX,
  FAKE_REPO,
  homeOf,
  leapedUntil,
  leaping,
  linkedPairOn,
  realBuild,
  rpc,
  rpcAnswer,
  scratch,
  SDK,
  startOn,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

/** As follow-ups does: once a Tendy ends, its own code asks the person in the garden that Tendy stood in. */
const LEFT_TOOL = `import { defineToolkit, done, stampOf } from "tend"

export default defineToolkit({
  id: "left",
  name: "Left",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    peek: { says: "Peeks.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("peeked", true) },
    later: { says: "Leaves it.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("later", true) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async (tend, { tendy }) => {
    const raised = await tend.gardenTrouble({
      key: "left " + tendy,
      holdsUp: null,
      context: "A ticket is left.",
      questions: [{ question: "Start on the ticket now?", several: false, options: [{ label: "Later", consequence: "Nothing starts.", lean: false, whole: null, call: { tool: "left.later", input: {} } }] }],
      wait: { kind: "nothing" },
      answerBy: stampOf(tend.world.clock.now() + 86_400_000),
    })
    if (raised.kind === "refused") throw new Error(raised.refusal.why)
  },
})
`;

const codeWithLeft = async (): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await writeFile(`${code}/toolkits/left.ts`, LEFT_TOOL);
  const role = `${code}/roles/builder.ts`;
  const builder = await readFile(role, "utf8");
  await writeFile(
    role,
    builder.replace(`"shelf.peek",`, `"shelf.peek", "left.peek",`),
  );
  return code;
};

test.each(["a garden", "Home"] as const)(
  "a card that a toolkit raises itself on the Mac, over %s on another machine, opens and is answered only there, and that garden hears its answer once",
  async (over) => {
    const pair = await linkedPairOn(
      await codeWithLeft(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      over === "Home" ? "devbox" : "dialing",
    );
    const { home: mac, clock } = pair;
    const call = async (name: string, input: Json) =>
      (await leaping(clock, rpc(mac, name as never, mac.app, input as never)))
        .body;
    try {
      const home = await homeOf(mac);
      const garden =
        over === "Home"
          ? home
          : await leaping(clock, startOn(mac, home, DEVBOX, "yolo"));
      const inIt = await leaping(clock, startOn(mac, garden, "local", "yolo"));
      expect(
        await call("tendies.end", { tendy: inIt, why: "done" }),
      ).toMatchObject({ kind: "done" });
      const [card] = await leapedUntil(
        clock,
        async () =>
          (await rpcAnswer(mac, "asks.list", mac.app, {})).filter(
            (one) => one.key === `left ${inIt}`,
          ),
        (asks) => asks.length > 0,
      );
      expect(card!.from).toBe(garden);
      const far = pair.far();
      await leaping(
        clock,
        rpc(far, "asks.answer", far.app, {
          ask: card!.id,
          version: card!.version,
          replies: [{ kind: "picked", labels: ["Later"], words: "" }],
        }),
      );
      expect(
        (await rpcAnswer(mac, "asks.list", mac.app, {})).map((one) => one.id),
      ).toContain(card!.id);
      expect(
        await call("asks.answer", {
          ask: card!.id,
          version: card!.version,
          replies: [{ kind: "picked", labels: ["Later"], words: "" }],
        }),
      ).toMatchObject({ ask: card!.id });
      const heard = await leapedUntil(
        clock,
        async () =>
          pair
            .far()
            .program.deliveries()
            .map((one) => one.text)
            .filter((text) => text.includes(card!.id)),
        (all) => all.length > 0,
      );
      expect(heard).toHaveLength(1);
      expect(heard[0]).toContain("→ Later");
      expect(pair.reports).toEqual([]);
    } finally {
      await pair.stop();
    }
  },
);
