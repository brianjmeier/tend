import { chmod, copyFile, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { expect, test } from "bun:test";

const source = new URL("../build-mobile.sh", import.meta.url).pathname;

const executable = async (path, body) => {
  await writeFile(path, `#!/usr/bin/env bash\nset -euo pipefail\n${body}\n`);
  await chmod(path, 0o755);
};

const pairedWorld = async ({ failIos = false } = {}) => {
  const root = await mkdtemp(join(tmpdir(), "tend-mobile-pair-test-"));
  const log = join(root, "calls");
  await copyFile(source, join(root, "build-mobile.sh"));
  await chmod(join(root, "build-mobile.sh"), 0o755);
  await executable(
    join(root, "build-apk.sh"),
    '[[ "$TEND_MOBILE_PAIRED_BUILD" == "1" ]]\nprintf "apk\\n" >> "$TEST_LOG"\nprintf "apk" > "$TEND_MOBILE_OUTPUT"',
  );
  await executable(
    join(root, "build-ipa.sh"),
    failIos
      ? 'printf "ipa\\n" >> "$TEST_LOG"\nexit 23'
      : '[[ "$TEND_MOBILE_PAIRED_BUILD" == "1" ]]\nprintf "ipa\\n" >> "$TEST_LOG"\nprintf "ipa" > "$TEND_MOBILE_OUTPUT"',
  );
  const process = Bun.spawn(["bash", join(root, "build-mobile.sh")], {
    env: { ...Bun.env, TEST_LOG: log },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    process.exited,
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
  ]);
  return { root, log, exitCode, stdout, stderr };
};

test("publishes one release directory only after both mobile artifacts succeed", async () => {
  const world = await pairedWorld();
  expect(world.exitCode).toBe(0);
  expect(await readFile(world.log, "utf8")).toBe("apk\nipa\n");

  const releases = (await readdir(join(world.root, "dist"))).filter((name) =>
    name.startsWith("Tend-mobile-"),
  );
  expect(releases).toHaveLength(1);
  const release = join(world.root, "dist", releases[0]);
  expect(await readFile(join(release, "Tend-mobile.apk"), "utf8")).toBe("apk");
  expect(await readFile(join(release, "Tend-mobile.ipa"), "utf8")).toBe("ipa");
  expect(await readFile(join(release, "SHA256SUMS"), "utf8")).toContain(
    "Tend-mobile.apk",
  );
  expect(world.stdout).toContain(`${release}/Tend-mobile.apk`);
  expect(world.stdout).toContain(`${release}/Tend-mobile.ipa`);
  expect(world.stderr).toBe("");
});

test("does not publish an APK when the matching IPA fails", async () => {
  const world = await pairedWorld({ failIos: true });
  expect(world.exitCode).toBe(23);
  expect(await readFile(world.log, "utf8")).toBe("apk\nipa\n");
  const entries = await readdir(join(world.root, "dist"));
  expect(entries.some((name) => name.startsWith("Tend-mobile-"))).toBe(false);
});
