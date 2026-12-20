import { resolve } from "node:path";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { loopbackSsh } from "./linked-upgrade";

const root = resolve(import.meta.dir, "../..");
const harness = resolve(import.meta.dir, "desktop-upgrade.py");

for (const [from, to, why] of [
  ["0.2.0", "0.2.0", "must advance"],
  ["0.2.1", "0.2.0", "must advance"],
  ["0.1.77", "0.1.78", "missing"],
] as const) {
  const result = Bun.spawnSync(
    [
      "python3",
      harness,
      "/absent/old",
      "/absent/candidate",
      from,
      to,
      "/absent/driver",
    ],
    { cwd: root, stdout: "pipe", stderr: "pipe" },
  );
  if (result.exitCode === 0 || !result.stderr.toString().includes(why))
    throw new Error("desktop preflight: " + result.stderr.toString());
}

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
