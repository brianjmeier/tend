// Loaded into only the child Bun writer. Run the real transaction and kill
// that process at a specified point. Never synthesize a destination row.
import assert from "node:assert/strict";
import { mock } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const home = process.cwd();
assert(home === process.env.HOME && home === process.env.TMPDIR);
assert(/^confined\.[A-Za-z0-9]{6}$/.test(basename(dirname(home))));
const path = resolve(
  import.meta.dir,
  "../../../apps/daemon/src/state/store.ts",
);
const store = (await import(
  path
)) as typeof import("../../../apps/daemon/src/state/store");
const land = store.land;
const marker = home + "/cut.json";
mock.module(path, () => ({
  ...store,
  land(...[db, change]: Parameters<typeof land>) {
    if (!existsSync(marker)) return land(db, change);
    const { key, cut, receipt } = JSON.parse(readFileSync(marker, "utf8"));
    if (!change.upserts.has(key)) return land(db, change);
    const interrupt = () => {
      writeFileSync(home + "/reached", cut, { flag: "wx" });
      process.kill(process.pid, "SIGKILL");
      throw Error("SIGKILL failed");
    };
    if (cut === "before") interrupt();
    if (cut === "effect" || cut === "receipt") {
      const writes: string[] = [];
      land(
        {
          ...db,
          run(statement) {
            db.run(statement);
            const part = statement.parameters[0];
            if (part === key || part === receipt) writes.push(String(part));
            if (part === (cut === "effect" ? key : receipt)) {
              assert.deepEqual(
                writes,
                cut === "effect" ? [key] : [key, receipt],
              );
              interrupt();
            }
          },
        },
        change,
      );
      throw Error("Missing transaction cut");
    }
    land(db, change);
    assert.equal(cut, "committed");
    interrupt();
  },
}));
