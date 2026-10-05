import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { expect, test } from "bun:test";

const source = new URL("../build-mobile.sh", import.meta.url).pathname;

const executable = async (path, body) => {
  await writeFile(path, `#!/usr/bin/env bash\nset -euo pipefail\n${body}\n`);
  await chmod(path, 0o755);
};

const pairedWorld = async ({ failIos = false, failWeb = false, failPreparation = false, failRecheck = false } = {}) => {
  const root = await mkdtemp(join(tmpdir(), "tend-mobile-pair-test-"));
  const mobile = join(root, "apps/mobile");
  const bin = join(root, "bin");
  const log = join(root, "calls");
  await mkdir(mobile, { recursive: true });
  await mkdir(bin);
  await copyFile(source, join(mobile, "build-mobile.sh"));
  await chmod(join(mobile, "build-mobile.sh"), 0o755);
  await executable(
    join(bin, "bun"),
    `[[ "$PWD" == "$TEST_PROJECT_ROOT" ]]
[[ "$#" -eq 2 && "$1" == "run" ]]
case "$2" in
  tooling/build/prepare-wry-android.ts)
    [[ "$TEST_PREPARATION_FAIL" == "0" ]] || exit 32
    if [[ "$TEST_RECHECK_FAIL" == "1" && -f "$TEST_LOG" && "$(cat "$TEST_LOG")" == *ipa* ]]; then exit 33; fi
    printf "native-sources\\n" >> "$TEST_LOG"
    mkdir -p .cache/native-sources
    printf '{"verified":"wry-0.55.1"}\\n' > .cache/native-sources/wry-0.55.1.receipt.json
    ;;
  build:mobile)
    printf "web\\n" >> "$TEST_LOG"
    [[ "$TEST_WEB_FAIL" == "0" ]] || exit 31
    ;;
  *) exit 34 ;;
esac`,
  );
  await executable(
    join(mobile, "build-apk.sh"),
    '[[ "$TEND_MOBILE_PAIRED_BUILD" == "1" ]]\nprintf "apk\\n" >> "$TEST_LOG"\nprintf "apk" > "$TEND_MOBILE_OUTPUT"',
  );
  await executable(
    join(mobile, "build-ipa.sh"),
    failIos
      ? 'printf "ipa\\n" >> "$TEST_LOG"\nexit 23'
      : '[[ "$TEND_MOBILE_PAIRED_BUILD" == "1" ]]\nprintf "ipa\\n" >> "$TEST_LOG"\nprintf "ipa" > "$TEND_MOBILE_OUTPUT"',
  );
  const stdoutPath = join(root, "stdout");
  const stderrPath = join(root, "stderr");
  const process = Bun.spawn([
    "bash",
    "-c",
    'exec bash "$1" >"$2" 2>"$3"',
    "build-mobile-test",
    join(mobile, "build-mobile.sh"),
    stdoutPath,
    stderrPath,
  ], {
    env: {
      ...Bun.env,
      PATH: `${bin}:${Bun.env.PATH}`,
      TEST_LOG: log,
      TEST_PROJECT_ROOT: root,
      TEST_WEB_FAIL: failWeb ? "1" : "0",
      TEST_PREPARATION_FAIL: failPreparation ? "1" : "0",
      TEST_RECHECK_FAIL: failRecheck ? "1" : "0",
    },
    stdout: "ignore",
    stderr: "ignore",
  });
  const exitCode = await process.exited;
  const [stdout, stderr] = await Promise.all([
    readFile(stdoutPath, "utf8"),
    readFile(stderrPath, "utf8"),
  ]);
  return { root, mobile, log, exitCode, stdout, stderr };
};

test("publishes one release directory only after both mobile artifacts succeed", async () => {
  const world = await pairedWorld();
  expect(world.exitCode).toBe(0);
  expect(await readFile(world.log, "utf8")).toBe("native-sources\nweb\napk\nipa\nnative-sources\n");

  const releases = (await readdir(join(world.mobile, "dist"))).filter((name) =>
    name.startsWith("Tend-mobile-"),
  );
  expect(releases).toHaveLength(1);
  const release = join(world.mobile, "dist", releases[0]);
  expect(await readFile(join(release, "Tend-mobile.apk"), "utf8")).toBe("apk");
  expect(await readFile(join(release, "Tend-mobile.ipa"), "utf8")).toBe("ipa");
  expect(await readFile(join(release, "SHA256SUMS"), "utf8")).toContain(
    "Tend-mobile.apk",
  );
  expect(world.stdout).toContain(`${release}/Tend-mobile.apk`);
  expect(world.stdout).toContain(`${release}/Tend-mobile.ipa`);
  expect(await readFile(join(release, "Wry-source-receipt.json"), "utf8")).toContain("wry-0.55.1");
  expect(await readFile(join(release, "SHA256SUMS"), "utf8")).toContain("Wry-source-receipt.json");
  expect(world.stderr).toBe("");
});

test("does not publish an APK when the matching IPA fails", async () => {
  const world = await pairedWorld({ failIos: true });
  expect(world.exitCode).toBe(23);
  expect(await readFile(world.log, "utf8")).toBe("native-sources\nweb\napk\nipa\n");
  const entries = await readdir(join(world.mobile, "dist"));
  expect(entries.some((name) => name.startsWith("Tend-mobile-"))).toBe(false);
});

test("does not start native builds or publish artifacts when the web build fails", async () => {
  const world = await pairedWorld({ failWeb: true });
  expect(world.exitCode).toBe(31);
  expect(await readFile(world.log, "utf8")).toBe("native-sources\nweb\n");
  expect(await readdir(world.mobile)).not.toContain("dist");
  expect(world.stdout).toBe("");
  expect(world.stderr).toBe("");
});

test("refuses both native builds if source preparation fails", async () => {
  const world = await pairedWorld({ failPreparation: true });
  expect(world.exitCode).toBe(32);
  expect(await readdir(world.mobile)).not.toContain("dist");
});

test("refuses publication if source revalidation fails after native builds", async () => {
  const world = await pairedWorld({ failRecheck: true });
  expect(world.exitCode).toBe(33);
  expect(await readFile(world.log, "utf8")).toBe("native-sources\nweb\napk\nipa\n");
  expect((await readdir(join(world.mobile, "dist"))).some(name => name.startsWith("Tend-mobile-"))).toBe(false);
});

for (const entrypoint of ["build-apk.sh", "build-ipa.sh"]) {
  test(`${entrypoint} redirects to the paired build`, async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-mobile-entrypoint-test-"));
    const log = join(root, "calls");
    await copyFile(new URL(`../${entrypoint}`, import.meta.url).pathname, join(root, entrypoint));
    await executable(
      join(root, "build-mobile.sh"),
      'printf "paired\\n" >> "$TEST_LOG"',
    );

    const process = Bun.spawn(["bash", join(root, entrypoint)], {
      env: { ...Bun.env, TEST_LOG: log },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exitCode, stderr] = await Promise.all([
      process.exited,
      new Response(process.stderr).text(),
    ]);

    expect(exitCode).toBe(0);
    expect(await readFile(log, "utf8")).toBe("paired\n");
    expect(stderr).toBe("");
  });
}

test("the Android patch lets status-bar icons follow the system appearance", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-android-patch-test-"));
  const java = join(root, "app/src/main/java/dev/michiadas/tend/mobile");
  await mkdir(java, { recursive: true });
  await writeFile(
    join(root, "app/build.gradle.kts"),
    `android {
  defaultConfig {
    manifestPlaceholders["usesCleartextTraffic"] = "false"
  }
  buildTypes {
    getByName("release") {
    }
  }
}
`,
  );
  await writeFile(
    join(java, "MainActivity.kt"),
    `package dev.michiadas.tend.mobile

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false
  }
}
`,
  );

  await writeFile(
    join(root, "app/src/main/AndroidManifest.xml"),
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application><activity android:name=".MainActivity" android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode" /></application></manifest>',
  );

  const process = Bun.spawn([
    "bash",
    "-c",
    'source "$1"; gen_patch_android "$2"; gen_patch_android "$2"',
    "gen-patch-test",
    new URL("../gen-patch.sh", import.meta.url).pathname,
    root,
  ], { stdout: "ignore", stderr: "pipe" });
  const [exitCode, stderr] = await Promise.all([
    process.exited,
    new Response(process.stderr).text(),
  ]);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);

  const activity = await readFile(join(java, "MainActivity.kt"), "utf8");
  expect(activity).toContain("    enableEdgeToEdge()\n    super.onCreate(savedInstanceState)\n  }");
  expect(activity).not.toContain("isAppearanceLightStatusBars");
});
