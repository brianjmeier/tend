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
