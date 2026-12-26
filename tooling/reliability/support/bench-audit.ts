// The deterministic stand-in sends one thinking row and one completed reply
// per turn. Read the persisted bytes after shutdown, independent of the host's
// cache and the protocol transcript decoder. Never emit row contents or IDs.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { REPO } from "../support/daemon";
import type { TranscriptRow } from "../../../packages/protocol/src/index";

export function transcriptIndex(text: string, waves: number) {
  assert(text.endsWith("\n"), "Missing final newline");
  const lines = text.slice(0, -1).split("\n");
  assert.equal(
    lines.length,
    5 * (waves + 1),
    "Incorrect number of durable rows",
  );
  const rows = lines.map((line) => {
    let decoded: { at: string; row: TranscriptRow };
    try {
      decoded = JSON.parse(line);
    } catch {
      throw new Error("Malformed persisted row");
    }
    assert(
      typeof decoded.at === "string" && Number.isFinite(Date.parse(decoded.at)),
      "Invalid persisted timestamp",
    );
    return decoded.row;
  });
  const first = rows[1]!;
  assert(first.kind === "person" && first.id);
  const id = /^say-0-(\d+)$/.exec(first.id);
  assert(id, "Missing stand-in warmup");
  const index = Number(id[1]);
  for (let wave = 0; wave <= waves; wave++) {
    const [open, person, thinking, reply, end] = rows.slice(
      5 * wave,
      5 * wave + 5,
    );
    assert(
      open?.kind === "turn" && open.edge === "opened",
      "Missing turn start",
    );
    assert(
      person?.kind === "person" &&
        person.id === "say-" + wave + "-" + index &&
        person.words === "tick-" + wave + "-" + index,
      "Wrong or duplicate delivery",
    );
    assert(thinking?.kind === "thinking", "Missing thinking row");
    assert(
      reply?.kind === "agent" &&
        reply.words === "I heard: tick-" + wave + "-" + index &&
        reply.ended.kind === "whole",
      "Missing complete reply",
    );
    assert(
      end?.kind === "turn" && end.edge === "ended",
      "Missing terminal row",
    );
  }
  return index;
}

export async function audit(under: string, agents: number, waves: number) {
  const root = join(under, "conversations");
  const files = await readdir(root, { withFileTypes: true });
  const ids = new Set<number>();
  for (const child of files) {
    if (!child.isDirectory()) continue;
    const file = join(root, child.name, "rows.ndjson");
    if (!(await Bun.file(file).exists())) continue;
    const index = transcriptIndex(await readFile(file, "utf8"), waves);
    assert(index < agents && !ids.has(index), "Unexpected stand-in transcript");
    ids.add(index);
  }
  assert.equal(ids.size, agents, "Missing durable transcript");
}

export async function hostDigest() {
  const hash = createHash("sha256");
  const files = ["apps/daemon", "packages/programs"]
    .flatMap((root) => {
      const source = new Bun.Glob(root + "/src/**/*.ts");
      const found = Array.from(source.scanSync({ cwd: REPO, onlyFiles: true }));
      assert(found.length > 0, "Missing " + root + " source");
      return found;
    })
    .filter((path) => !path.endsWith(".test.ts"))
    .sort();
  for (const path of files)
    hash
      .update(path)
      .update("\0")
      .update(await readFile(join(REPO, path)))
      .update("\0");
  return hash.digest("hex");
}

export async function sameInputs<T extends object, U>(
  run: (inputs: U) => Promise<T>,
  read: () => Promise<U>,
) {
  const inputs = await read();
  const result = await run(inputs);
  assert.deepEqual(
    await read(),
    inputs,
    "Measured sources changed during the run",
  );
  return { ...result, inputs };
}
