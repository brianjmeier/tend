import { expect, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { realWorld } from "../../../../packages/world/src/real";
import { LEASE_WORKER, sdkFilesIn } from "../../../pack/src/index";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { superviseLeases } from "./worker";

const root = resolve(import.meta.dir, "../../../..");
const empty = async () => ({});
async function until(done: () => boolean) {
  const end = Date.now() + 5000;
  while (!done()) {
    if (Date.now() >= end) throw new Error("Worker did not stop");
    await Bun.sleep(25);
  }
}

// Only the files in a release archive are present. This also checks the
// TypeScript loader under node_modules and restart after a broken pipe.
test("one private MCP worker for both toolkits, with lazy startup, migration and recovery", async () => {
  const under = mkdtempSync(join(tmpdir(), "lh-packed-"));
  const code = join(under, "code");
  const world = realWorld();
  const runtime = createDaemonRuntime();
  try {
    const sdk = await sdkFilesIn(world.files, root);
    expect(
      sdk.kind === "carried" &&
        sdk.paths.some((name) => name.startsWith("node_modules/leasehold/")),
    ).toBe(false);
    for (const name of LEASE_WORKER) {
      const path = join(code, name);
      mkdirSync(dirname(path), { recursive: true });
      copyFileSync(join(root, name), path);
    }
    const worker = superviseLeases(
      world,
      runtime.scope("serve"),
      code,
      under,
      () => {},
    );
    expect(worker.port("other")).toBeUndefined();
    const chrome = worker.port("browsers")!;
    const db = worker.port("databases")!;
    expect(await chrome("held", {}, empty)).toEqual({
      records: {},
      revision: 0,
    });
    expect(worker.pid()).toBeNull();
    const owner = "agent";
    const row = {
      tendy: owner,
      needs: "db",
      state: { kind: "stopped", unusedFor: 60 },
      block: 3,
    };
    const seed = async () => ({ agent: row });
    const [old, request] = await Promise.all([
      db("held", {}, seed),
      chrome(
        "lease",
        {
          owner,
          fields: { tendy: owner, spec: { needs: "headless" } },
          wanted: "test",
          workdir: under,
        },
        empty,
      ),
    ]);
    expect(old.records).toEqual({ agent: row });
    expect(request.record).toMatchObject({ spec: { needs: "headless" } });
    const first = worker.pid()!;
    expect(first).toBeGreaterThan(1);
    await chrome("keep", { owner, kept: true }, empty);
    expect(worker.pid()).toBe(first);
    expect(existsSync(under + "/leasehold/leasehold.sock")).toBe(false);
    process.kill(first, "SIGKILL");
    await until(() => worker.pid() === null);
    const recovered = await chrome("held", {}, empty);
    expect(recovered.records).toMatchObject({ agent: { kept: true } });
    expect((await db("held", {}, empty)).records).toEqual({ agent: row });
    expect(worker.pid()).not.toBe(first);
    await runtime.dispose();
    expect(worker.pid()).toBeNull();
    await expect(chrome("held", {}, empty)).rejects.toThrow("stopping");
  } finally {
    await runtime.dispose();
    rmSync(under, { recursive: true, force: true });
  }
}, 20000);
