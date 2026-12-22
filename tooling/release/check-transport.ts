import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { loopbackSsh } from "./linked-upgrade";

const scratch = await mkdtemp("/tmp/tl-test-");
try {
  const far = scratch + "/far";
  await mkdir(far);
  const reach = await loopbackSsh(scratch, far, "/usr/bin:/bin");
  const invoke = (alias: string) =>
    Bun.spawnSync(
      [
        `${reach.bin}/ssh`,
        "-o",
        "ConnectTimeout=2",
        "--",
        alias,
        'printf "%s|%s" "$HOME" "$(pwd -P)"',
      ],
      {
        env: { PATH: "/usr/bin:/bin", HOME: scratch + "/ssh" },
        timeout: 5000,
      },
    );
  try {
    const run = invoke(reach.alias);
    if (
      run.exitCode !== 0 ||
      run.stdout.toString() !== far + "|" + (await realpath(far))
    )
      throw new Error("SSH did not enter the isolated home");
    if (invoke("example.invalid").exitCode === 0)
      throw new Error("SSH accepted a different target");
  } finally {
    await reach.stop();
  }
  if (invoke(reach.alias).exitCode === 0)
    throw new Error("The SSH listener is still accepting connections");
} finally {
  await rm(scratch, { recursive: true, force: true });
}
