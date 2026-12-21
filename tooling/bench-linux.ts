// Runs on the Linux peer architecture in an isolated builder. Use the same
// build identity and SDK tree as the macOS Home under test.
import { join } from "node:path";
import {
  archiveName,
  daemonCompile,
  hostTarget,
  sdkDigest,
  shippedDigest,
} from "../apps/pack/src/index";
import { packedHere } from "../apps/daemon/src/machines/placer";
import { parseCommitId } from "../packages/world/src/index";
import { realWorld } from "../packages/world/src/real";

const [out, build, sha] = process.argv.slice(2);
const host = hostTarget(process.platform, process.arch);
const commit = parseCommitId(sha ?? "");
if (
  process.platform !== "linux" ||
  !host ||
  !out ||
  !build ||
  typeof commit !== "string"
)
  throw new Error(
    "Expected a Linux runner, output folder, build and source commit",
  );
const { files } = realWorld();
const repo = process.cwd();
const code = join(out, "code");
const sdk = await sdkDigest(files, code);
if (sdk.kind === "refused") throw new Error(sdk.why);
const digest = await shippedDigest(files, code);
if (digest !== (await shippedDigest(files, repo)))
  throw new Error("Shipped modules differ from the Home build");
const variants = ["portable", "core", "native"] as const;
for (const variant of variants) {
  const program = join(out, variant, "tend-daemon");
  const command = daemonCompile(
    repo,
    process.execPath,
    [],
    build,
    sdk.digest,
    commit,
    variant === "portable" ? host.target : "native",
    program,
    variant === "native" ? digest : undefined,
  );
  const compile = Bun.spawnSync([command.program, ...command.args]);
  if (!compile.success) throw new Error(compile.stderr.toString().slice(-3000));
  const runtime =
    variant === "portable" ? undefined : join(out, "portable", "tend-daemon");
  const { bytes, sha256 } = await packedHere(files, program, code, runtime);
  const archive = {
    system: host.folder,
    path: archiveName(host.folder),
    bytes: bytes.length,
    sha256,
  };
  await Bun.write(join(out, variant, archive.path), bytes);
  await Bun.write(join(out, variant, "archive.json"), JSON.stringify(archive));
  console.log(variant, archive);
}
