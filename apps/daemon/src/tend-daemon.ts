import { buildOf, itselfOf, modeOf, versionOf } from "./itself";

declare const TEND_BUILT_AS: string | undefined;

declare const TEND_SDK_AS: string | undefined;

declare const TEND_FROM_AS: string | undefined;

const itself = itselfOf({
  execPath: process.execPath,
  main: Bun.main,
  built: typeof TEND_BUILT_AS === "string" ? TEND_BUILT_AS : null,
  sdk: typeof TEND_SDK_AS === "string" ? TEND_SDK_AS : null,
  from: typeof TEND_FROM_AS === "string" ? TEND_FROM_AS : null,
});
if (typeof itself === "string") {
  process.stderr.write(`${itself}\n`);
  process.exit(2);
}

const mode = modeOf(process.argv.slice(2));

if (mode.kind === "isolate") {
  const { runIsolateChild } = await import("./isolate/child");
  await runIsolateChild(Bun.stdin.stream(), (line) => {
    process.stdout.write(line);
  });
  process.exit(0);
} else if (mode.kind === "helper") {
  const { runHelper } = await import("../../helper/src/main");
  await runHelper(mode.args);
} else if (mode.kind === "version") {
  const named = versionOf(itself, mode.args);
  if (named.kind === "refused") {
    process.stderr.write(`${named.why}\n`);
    process.exit(2);
  }
  process.stdout.write(`${named.build}\n`);
  process.exit(0);
} else if (mode.kind === "data-build") {
  const [under] = mode.args;
  if (!under?.startsWith("/"))
    throw new Error("Expected the absolute path of the data folder");
  const { dataBuild } = await import("./state/index");
  const { realWorld } = await import("../../../packages/world/src/real");
  const { installUnder, stateDir } =
    await import("../../../packages/world/src/install");
  const build = await dataBuild(realWorld(), stateDir(installUnder(under)));
  process.stdout.write(`${build ?? ""}\n`);
} else if (mode.kind === "fetch-peer") {
  const [url, path, sha, size] = mode.args;
  if (!url || !path || !sha || !size)
    throw new Error("Expected peer URL, path, digest and size");
  const { downloadArchive } = await import("./machines/download");
  const { realWorld } = await import("../../../packages/world/src/real");
  const stop = new AbortController();
  process.once("SIGTERM", () => stop.abort());
  await downloadArchive(
    url,
    path,
    sha,
    Number(size),
    realWorld().clock,
    stop.signal,
  );
} else if (mode.kind === "pack-peer") {
  const [code, path, expected, previous] = mode.args;
  if (itself.kind !== "compiled" || !code || !path || !expected)
    throw new Error("Expected the peer code, cache path and archive digest");
  const { prepareArchive } = await import("./machines/local-archive");
  const { realWorld } = await import("../../../packages/world/src/real");
  const result = await prepareArchive(
    realWorld().files,
    itself.file,
    code,
    path,
    expected,
    previous ? JSON.parse(previous) : undefined,
  );
  process.stdout.write(JSON.stringify(result) + "\n");
} else if (mode.kind === "prepare") {
  const named = buildOf(itself, null);
  if (named.kind === "refused") {
    process.stderr.write(`${named.why}\n`);
    process.exit(2);
  }
  const { tmpdir } = await import("node:os");
  const { realWorld } = await import("../../../packages/world/src/real");
  const { runPrepare } = await import("./prepare/index");
  const { compilerOf } = await import("./prepare/code");
  process.exit(
    await runPrepare(
      realWorld(),
      mode.args,
      named.build,
      compilerOf(itself),
      tmpdir(),
      (to, text) =>
        (to === "out" ? process.stdout : process.stderr).write(text),
    ),
  );
} else {
  const { runDaemon } = await import("./main");
  await runDaemon(mode.args, itself);
}
