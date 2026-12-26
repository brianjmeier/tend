// Bun writer only. Hold the preceding end event until a second send has
// returned queued, then pause delivery or the opening writes.
import assert from "node:assert/strict";
import { mock } from "bun:test";
import { basename, dirname, resolve } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Files } from "../../../packages/world/src/index";
import type { Running } from "../../../packages/programs/src/index";

const home = process.cwd();
assert(home === process.env.HOME && home === process.env.TMPDIR);
assert(/^confined\.[A-Za-z0-9]{6}$/.test(basename(dirname(home))));
const adapter = resolve(
  import.meta.dir,
  "../../../packages/programs/src/claude-code/running.ts",
);
const { runningOver } = (await import(
  adapter
)) as typeof import("../../../packages/programs/src/claude-code/running");
const mode = readFileSync(home + "/mode", "utf8");
const hold = () => {
  writeFileSync(home + "/held", mode, { flag: "wx" });
  return new Promise<never>(() => {});
};
mock.module(adapter, () => ({
  runningOver(...args: Parameters<typeof runningOver>): Running {
    const real = runningOver(...args);
    return {
      ...real,
      async *events() {
        for await (const event of real.events()) {
          if (event.kind === "turn-ended" && existsSync(home + "/armed"))
            while (!existsSync(home + "/release")) await Bun.sleep(5);
          yield event;
        }
      },
      async deliver(input) {
        if (
          !existsSync(home + "/release") ||
          input.text !== readFileSync(home + "/target", "utf8")
        )
          return real.deliver(input);
        if (mode === "before-send") return hold();
        const receipt = await real.deliver(input);
        assert.equal(receipt.kind, "taken");
        if (mode === "after-effect") return hold();
        return receipt;
      },
    };
  },
}));

// This cut allows the owner to receive "taken". Both writes have been
// requested, but neither can have changed the last acknowledged snapshot.
if (mode === "opening-writes" || mode === "before-fence") {
  const world = resolve(import.meta.dir, "../../../packages/world/src/real.ts");
  const source = (await import(
    world
  )) as typeof import("../../../packages/world/src/real");
  const create = source.realWorld;
  const target = (name: string) =>
    existsSync(home + "/release") &&
    name.startsWith(readFileSync(home + "/folder", "utf8") + "/");
  const pending = new Set<string>();
  const block = (name: string) => {
    assert(!pending.has(name));
    pending.add(name);
    return pending.size === 2 ? hold() : new Promise<never>(() => {});
  };
  mock.module(world, () => ({
    ...source,
    realWorld() {
      const real = create();
      const files: Files = {
        ...real.files,
        writePrivate(path, bytes) {
          if (path.endsWith("/held.json") && target(path)) {
            const value = JSON.parse(new TextDecoder().decode(bytes));
            if (
              value.unseen?.words.some(
                (w: { id: string }) => w.id === "say-effect",
              )
            )
              return value.stopped
                ? mode === "before-fence"
                  ? hold()
                  : real.files.writePrivate(path, bytes)
                : block("held");
          }
          return real.files.writePrivate(path, bytes);
        },
        appendPrivate(path, bytes) {
          if (
            path.endsWith("/rows.ndjson") &&
            target(path) &&
            new TextDecoder().decode(bytes).includes('"say-effect"')
          )
            return block("transcript");
          return real.files.appendPrivate(path, bytes);
        },
      };
      return { ...real, files };
    },
  }));
}
