// Run with tooling/reliability/confined. The child commits each received
// frame to a file, then exits before acknowledging it on the output pipe.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  conversations,
  routeNamesOf,
  type Delivery,
} from "../../../apps/daemon/src/turns/index";
import { FOUR_IMAGES } from "../../../packages/programs/src/attachments";
import { runningOver } from "../../../packages/programs/src/claude-code/running";
import { NONE } from "../../../packages/programs/src/index";
import { lines } from "../../../packages/programs/src/lines";
import { NO_SIGNS } from "../../../packages/programs/src/spent";
import {
  PERSON,
  ProgramName,
  SayId,
  TendyId,
} from "../../../packages/protocol/src/index";
import { command } from "../../../packages/world/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { bounded } from "../support/daemon";

const home = process.cwd();
assert(home === process.env.HOME && home === process.env.TMPDIR);
assert(/^confined\.[A-Za-z0-9]{6}$/.test(basename(home)));
const world = realWorld();

function message(words: string): Delivery {
  return {
    by: PERSON,
    kind: "words",
    id: SayId.spelled("say-" + words),
    words,
    goes: "now",
    files: [],
    pointed: [],
    letter: null,
    pressed: null,
    from: "here",
    seen: null,
  };
}

async function exercise(mode: "prompt" | "steer") {
  const id = TendyId.spelled("t-" + mode);
  const input = message("second");
  const effects = async () =>
    (await readFile(home + "/" + mode, "utf8")).trim().split("\n");
  const attempts: string[][] = [];
  for (const restart of [false, true]) {
    const life = new AbortController();
    const events: string[] = [];
    const reports: unknown[] = [];
    const unexpected = (): never => {
      throw new Error("unexpected service call");
    };
    const talks = conversations(
      world,
      home + "/turns",
      { prepare: unexpected, onTheirWay: () => [] },
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (_, why) => why,
      },
      unexpected,
      life.signal,
      () => {},
      unexpected,
      unexpected,
      (_, error) => reports.push(error),
      () =>
        routeNamesOf(
          (x) => x,
          () => null,
        ),
      (_, work) => work(),
    );
    assert.deepEqual(await talks.readEdges([id]), []);
    const steer = !restart && mode === "steer";
    const script = [
      "IFS= read -r initialize || exit 71",
      ...(steer
        ? [
            "IFS= read -r opening || exit 72",
            `id=\${opening#*'"uuid":"'}`,
            `printf '{"type":"user","isReplay":true,"uuid":"%s","message":{"role":"user","content":"first"}}\\n' "\${id%%'"'*}"`,
          ]
        : []),
      "IFS= read -r frame || exit 0",
      `printf '%s\\n' "$frame" >> ${mode} || exit 73`,
      "exit 1",
    ].join("\n");
    const child = await world.processes.pipe(
      command("/bin/sh", ["-c", script], home),
    );
    assert.equal(child.kind, "started");
    try {
      const adapter = runningOver(
        child.piped,
        lines(child.piped.output),
        {},
        {
          guidance: "",
          toolsAt: "",
          mcp: { command: "", args: [], env: { TEND_TENDY_TOKEN: "" } },
          hook: null,
        },
        NO_SIGNS,
        async () => "unknown",
        world.clock,
        world.ids,
        life.signal,
      );
      const started = Promise.withResolvers<void>();
      const ended = Promise.withResolvers<void>();
      const talk = talks.open(
        id,
        {
          ...adapter,
          events: async function* () {
            for await (const event of adapter.events()) {
              events.push(event.kind);
              yield event;
              if (event.kind === "turn-started") started.resolve();
            }
            ended.resolve();
          },
        },
        { ...NONE, steer: true },
        FOUR_IMAGES,
        {
          program: ProgramName.spelled("claude-code"),
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      );
      await talks.drain();
      if (steer) {
        assert.equal((await talk.deliver(message("first"))).kind, "started");
        await bounded(started.promise, 5000);
      }
      if (restart) {
        await talk.carry();
        await child.piped.input.close();
      } else {
        assert.equal(
          (await talk.deliver(input)).kind,
          steer ? "steered" : "started",
        );
      }
      await bounded(ended.promise, 5000);
      await talks.drain();
      const observed = await effects();
      assert.equal(observed.length, 1, "unconfirmed frame written twice");
      assert.equal(
        JSON.parse(observed[0]!).message.content[0].text,
        input.words,
      );
      assert.deepEqual(await child.piped.group.wait(), {
        kind: "code",
        code: restart ? 0 : 1,
      });
      assert.deepEqual(events, [
        "launched",
        ...(steer ? ["turn-started"] : []),
        "exited",
      ]);
      assert.deepEqual(reports, []);
      attempts.push(events);
      if (restart) {
        assert.equal(talks.edge(id)?.edge, "stopped");
        const rows = (await talk.page(null)).rows.map(({ row }) => row);
        assert.equal(
          rows.filter((r) => r.kind === "person" && r.id === input.id).length,
          1,
        );
        assert.equal(
          rows.filter(
            (r) =>
              r.kind === "note" && r.words.startsWith("Delivery unconfirmed."),
          ).length,
          1,
        );
      }
    } finally {
      life.abort();
      await child.piped.group.wait();
    }
  }
  return { mode, attempts, effects: (await effects()).length };
}

console.log(
  JSON.stringify([await exercise("prompt"), await exercise("steer")]),
);
