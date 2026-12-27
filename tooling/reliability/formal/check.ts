// Optional direct check. The pinned checker lives outside the product.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

async function verify() {
  const [cli] = Bun.argv.slice(2);
  assert(
    cli && isAbsolute(cli),
    "Pass the absolute path to tla-ts/dist/cli.js",
  );
  const here = dirname(cli);
  const pkg = await Bun.file(resolve(here, "../package.json")).json();
  assert.equal(pkg.name, "tla-ts");
  assert.equal(pkg.version, "0.0.26");
  const { compile, check } = await import(resolve(here, "index.js"));
  const fileName = resolve(import.meta.dir, "rounds.tla.ts");
  const spec = await compile({
    fileName,
    source: readFileSync(fileName, "utf8"),
  });
  assert.deepEqual(spec.notes, []);
  assert.equal(spec.exportCounts.partlyChecked, 0);
  assert.equal(spec.exportCounts.called, 13);
  assert.equal(spec.exportCounts.functions, 13);
  assert.match(spec.config, /^INVARIANT retained$/m);
  const edges: Record<string, number> = {};
  type State = { getFingerprint(): bigint };
  const warnings: string[] = [];
  const result = await check({
    ...spec,
    workers: 1,
    onProgress(event: { kind: string; text?: string }) {
      if (event.kind === "warning" || event.kind === "exception")
        warnings.push(event.text ?? event.kind);
    },
    stateGraph: {
      addInitialState() {},
      addStep(from: State, to: State, action?: { name: string }) {
        if (action && from.getFingerprint() !== to.getFingerprint())
          edges[action.name] = (edges[action.name] ?? 0) + 1;
      },
    },
  });
  const {
    status,
    generatedStates,
    distinctStates,
    queuedStates,
    violation,
    failure,
  } = result;
  const trace = violation?.trace.map(
    (s: { action?: string }) => s.action ?? "initial",
  );
  assert(!failure, failure?.message);
  assert.deepEqual(warnings, []);
  console.log(
    JSON.stringify({
      checker: pkg.version,
      status,
      generatedStates,
      distinctStates,
      queuedStates,
      edges,
      violation: violation?.name,
      trace,
    }),
  );
  if (
    status === "invariant-violation" &&
    violation?.name === "retained" &&
    trace?.length
  )
    process.exit(1);
  assert.equal(status, "success");
  // Zero through three distinct commits in recency order. Each has
  // two rounds and two sources of confirmation. A round-0 action
  // changes exactly the 41 states without its commit.
  const states = 1 + 3 * 4 + 6 * 4 ** 2 + 6 * 4 ** 3;
  assert.deepEqual(
    [generatedStates, distinctStates, queuedStates],
    [1849, states, 0],
  );
  assert.equal(Object.keys(edges).length, 12);
  for (const head of ["A", "B", "C"]) {
    assert.equal(edges["post" + head], 41);
    assert.equal(edges["mark" + head], 41);
    assert.equal(edges["later" + head], 267);
    assert.equal(edges["markLater" + head], 267);
  }
}

await verify().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 2;
});
