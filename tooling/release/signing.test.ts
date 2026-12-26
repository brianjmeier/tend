import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** The steps that hold signing keys, run whole against stand-ins for every program they start. */

const release = (name: string) => [
  process.execPath,
  resolve(import.meta.dir, `${name}.ts`),
];

/** Every stand-in writes down how it was asked, then does what its script waits for. */
const STAND_IN = `#!/bin/bash
name=\${0##*/}
{ printf '%s' "$name"; printf ' <%s>' "$@"; printf '\\n'; } >>"$STOOD/calls"
for secret in $SECRETS; do
  if [[ -n "\${!secret:-}" ]]; then echo "$name $secret" >>"$STOOD/seen"; fi
done
if [[ -n "\${FAILS:-}" && "$name $*" == *"$FAILS"* ]]; then echo "stood in and failed" >&2; exit 9; fi
if [[ -n "\${HANGS:-}" && "$name $*" == *"$HANGS"* ]]; then echo $$ >"$STOOD/hanging"; exec /bin/sleep 30; fi
last=\${@: -1}
kept() { { ls -l "$1" | cut -c1-10; cat "$1"; } >"$STOOD/kept-$2"; }
source "\${0%/*}/acts-$name"
`;

/** One file for all of them, since macOS inspects every new program when it first runs. */
const standInHome = mkdtempSync(join(tmpdir(), "tend-stand-in-"));
const STAND_IN_FILE = join(standInHome, "program");
writeFileSync(STAND_IN_FILE, STAND_IN, { mode: 0o755 });
afterAll(() => rmSync(standInHome, { recursive: true, force: true }));

let at = "";
let env: Record<string, string> = {};
let count = 0;

const put = (path: string, text: string) => {
  mkdirSync(dirname(join(at, path)), { recursive: true });
  writeFileSync(join(at, path), text);
};
const has = (path: string) => existsSync(join(at, path));
const textAt = (path: string) => readFileSync(join(at, path), "utf8");
const linesAt = (path: string) =>
  has(path) ? textAt(path).trim().split("\n") : [];
const modeAt = (path: string) =>
  (statSync(join(at, path)).mode & 0o777).toString(8);
const sha = (text: string) =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex");
const base64 = (text: string) => Buffer.from(text).toString("base64");

const standIn = (names: readonly string[], acts: string, folder = "bin") => {
  mkdirSync(join(at, folder), { recursive: true });
  for (const name of names) {
    rmSync(join(at, folder, name), { force: true });
    symlinkSync(STAND_IN_FILE, join(at, folder, name));
    writeFileSync(join(at, folder, `acts-${name}`), `${acts}\n`);
  }
};
/** What was started, in order, without the parts that differ on every run. */
const calls = () =>
  linesAt("stood/calls").map((line) =>
    line.replaceAll(at, "").replace(/(\/temp\/(?:tend-[a-z-]+))\.\w+/g, "$1"),
  );
const programsThatSaw = (secret: string) => [
  ...new Set(
    linesAt("stood/seen")
      .filter((line) => line.endsWith(` ${secret}`))
      .map((line) => line.split(" ")[0]!),
  ),
];
/** Everything left in the step's own folder. */
const left = (kind: string) =>
  readdirSync(join(at, "temp"))
    .filter((name) => name.startsWith(`${kind}.`))
    .flatMap((name) => readdirSync(join(at, "temp", name)))
    .sort();

const begin = (name: string, more: Record<string, string>) => {
  const words = join(at, `said-${count++}`);
  const said = openSync(words, "w");
  const child = Bun.spawn(release(name), {
    cwd: at,
    env: { ...env, ...more },
    stdio: ["ignore", said, said],
  });
  closeSync(said);
  return { child, words };
};
const run = async (name: string, more: Record<string, string> = {}) => {
  const { child, words } = begin(name, more);
  const code = await child.exited;
  return { code, said: readFileSync(words, "utf8") };
};
/** Tell the step to stop while one of its programs is still at work. */
const cancelled = async (name: string, hangs: string) => {
  const { child } = begin(name, { HANGS: hangs });
  while (!has("stood/hanging") && child.exitCode === null) await Bun.sleep(5);
  const asked = performance.now();
  child.kill("SIGTERM");
  await child.exited;
  const tookMs = performance.now() - asked;
  try {
    process.kill(Number(textAt("stood/hanging")), "SIGKILL");
  } catch {}
  return { stopped: child.exitCode !== 0, tookMs };
};

beforeEach(() => {
  at = realpathSync(mkdtempSync(join(tmpdir(), "tend-signing-")));
  for (const folder of ["temp", "stood", "home"]) mkdirSync(join(at, folder));
  env = {
    PATH: `${at}/bin:${dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: join(at, "home"),
    RUNNER_TEMP: join(at, "temp"),
    STOOD: join(at, "stood"),
    REAL_OPENSSL: Bun.which("openssl")!,
    REAL_SHASUM: Bun.which("shasum")!,
    SECRETS: "",
    GITHUB_ACTIONS: "true",
    RUNNER_ENVIRONMENT: "github-hosted",
  };
});
afterEach(() => rmSync(at, { recursive: true, force: true }));

const DECODES = `if [[ $name == base64 ]]; then "$REAL_OPENSSL" base64 -d -A; exit; fi
if [[ "$name $1" == "openssl base64" ]]; then "$REAL_OPENSSL" "$@"; exit; fi
if [[ "$name $1" == "openssl rand" ]]; then echo made-up-password; exit; fi
`;

/** Each way a step can be given too little. None of them may start a program. */
const refusesWithout = async (
  name: string,
  changes: readonly Record<string, string>[],
) => {
  const codes = await Promise.all(
    changes.map(async (change) => (await run(name, change)).code),
  );
  expect(changes.filter((_, index) => codes[index] === 0)).toEqual([]);
  expect(calls()).toEqual([]);
};

describe("notarizing the Mac app", () => {
  const BUILD = "1.2.3+872.abcabcab.0123456789ab";
  const APP = `.cache/tend/build/${BUILD}/Tend.app`;
  const SECRETS = [
    "APPLE_CERTIFICATE",
    "APPLE_CERTIFICATE_PASSWORD",
    "APPLE_API_PRIVATE_KEY",
  ];
  beforeEach(() => {
    Object.assign(env, {
      APPLE_CERTIFICATE: base64("the identity"),
      APPLE_CERTIFICATE_PASSWORD: "identity secret",
      APPLE_SIGNING_IDENTITY: "Developer ID Application: Sam Doe (ABCDE12345)",
      APPLE_API_ISSUER: "issuer",
      APPLE_API_PRIVATE_KEY: "-----BEGIN-----\nthe key\n-----END-----",
      APPLE_API_KEY_ID: "KEY1",
      SOURCE: "abcabcabcabc",
      VERSION: "1.2.3",
      DISTRIBUTION: "sam/tend",
      SECRETS: SECRETS.join(" "),
    });
    put(
      ".cache/tend/release/built.json",
      JSON.stringify({
        build: BUILD,
        commit: "abcabcabcabc",
        version: "1.2.3",
        repository: "sam/tend",
      }),
    );
    put(`${APP}/Contents/Info.plist`, "");
    standIn(
      [
        ...["security", "codesign", "bun", "ditto", "xcrun", "spctl"],
        ...["base64", "openssl"],
      ],
      `${DECODES}case "$name $1" in
  "security create-keychain") echo made >"$last" ;;
  "security delete-keychain") rm "$last" ;;
  "security import") kept "$2" identity ;;
  "security set-key-partition-list") echo "keychain contents" ;;
  "security find-identity") echo "  1) 00 \\"\${IDENTITY:-$APPLE_SIGNING_IDENTITY}\\"" ;;
  "codesign --display") printf '%s\\n' "Executable=x" "designated => \${GRANTED-anchor apple}" ;;
  "ditto -c") echo zip >"$last" ;;
  "xcrun notarytool") kept "$5" key; echo "{\\"status\\":\\"\${STATUS:-Accepted}\\"}" ;;
esac`,
    );
  });
  const signs = (...rest: string[]) =>
    [
      "codesign",
      ...[
        ..."--force --options runtime --timestamp --keychain".split(" "),
        "/temp/tend-sign/sign.keychain-db",
        ...["--sign", "Developer ID Application: Sam Doe (ABCDE12345)"],
        ...rest,
      ].map((one) => `<${one}>`),
    ].join(" ");
  const app = `/${APP}`;
  const programs = `${app}/Contents/MacOS`;
  const KEYCHAIN = "</temp/tend-sign/sign.keychain-db>";

  test("signs inside a keychain of its own, notarizes, and leaves no key behind", async () => {
    const { code, said } = await run("notarize");
    expect([code, said]).toEqual([0, expect.any(String)]);
    expect(calls()).toEqual([
      "base64 <-D>",
      "openssl <rand> <-hex> <32>",
      `security <create-keychain> <-p> <made-up-password> ${KEYCHAIN}`,
      `security <set-keychain-settings> <-lut> <7200> ${KEYCHAIN}`,
      `security <unlock-keychain> <-p> <made-up-password> ${KEYCHAIN}`,
      `security <import> </temp/tend-sign/identity.p12> <-k> ${KEYCHAIN} <-P> <identity secret> <-T> </usr/bin/codesign>`,
      `security <set-key-partition-list> <-S> <apple-tool:,apple:,codesign:> <-s> <-k> <made-up-password> ${KEYCHAIN}`,
      `security <list-keychains> <-d> <user> <-s> ${KEYCHAIN}`,
      `security <find-identity> <-v> <-p> <codesigning> ${KEYCHAIN}`,
      signs(
        "--entitlements",
        "tooling/release/daemon.plist",
        `${programs}/tend-daemon`,
      ),
      signs(
        "--entitlements",
        "tooling/release/daemon.plist",
        `${programs}/tend-runtime`,
      ),
      signs(
        "--entitlements",
        "tooling/release/computer.plist",
        `${programs}/tend-computer`,
      ),
      signs(`${programs}/cua-driver`),
      `bun <tooling/release/native-peers.ts> <${app}>`,
      signs(
        "--requirements",
        '=designated => (identifier "dev.tend.window" or identifier "tend-daemon") and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "ABCDE12345"',
        app,
      ),
      `codesign <--verify> <--strict> <--deep> <${app}>`,
      `codesign <--display> <--requirements> <-> <${app}>`,
      `codesign <--verify> <--test-requirement==anchor apple> <${programs}/tend-daemon>`,
      `ditto <-c> <-k> <--keepParent> <${app}> </temp/tend-sign/submission.zip>`,
      "xcrun <notarytool> <submit> </temp/tend-sign/submission.zip> <--key> </temp/tend-sign/AuthKey_KEY1.p8> <--key-id> <KEY1> <--issuer> <issuer> <--wait> <--timeout> <30m> <--output-format> <json>",
      `xcrun <stapler> <staple> <${app}>`,
      `xcrun <stapler> <validate> <${app}>`,
      `spctl <--assess> <--type> <execute> <${app}>`,
      `security <delete-keychain> ${KEYCHAIN}`,
    ]);
    expect(textAt("stood/kept-identity")).toBe("-rw-------\nthe identity");
    expect(textAt("stood/kept-key")).toBe(
      "-rw-------\n-----BEGIN-----\nthe key\n-----END-----\n",
    );
    expect(left("tend-sign")).toEqual(["submission.json", "submission.zip"]);
  });

  test("no program that signs or uploads is given a secret, and nothing prints one", async () => {
    const { said } = await run("notarize");
    for (const secret of SECRETS) {
      const saw = programsThatSaw(secret);
      for (const program of ["codesign", "bun", "ditto", "xcrun", "spctl"])
        expect([program, saw.includes(program)]).toEqual([program, false]);
    }
    const failed = await run("notarize", { FAILS: "security import" });
    for (const words of [said, failed.said])
      for (const secret of [
        ...["made-up-password", "identity secret", "the key"],
        ...["the identity", env["APPLE_CERTIFICATE"]!, "keychain contents"],
      ])
        expect(words).not.toContain(secret);
  });

  test.each([
    ["security import", "security <import>"],
    ["--deep", "codesign <--verify>"],
    ["notarytool", "xcrun <notarytool>"],
    ["native-peers.ts", "bun <tooling"],
  ])(
    "when %p fails, nothing after it runs and the keys are removed",
    async (fails, last) => {
      expect((await run("notarize", { FAILS: fails })).code).not.toBe(0);
      expect(calls().at(-2)).toStartWith(last);
      expect(calls().at(-1)).toStartWith("security <delete-keychain>");
      expect(left("tend-sign").filter((n) => !/^submission/.test(n))).toEqual(
        [],
      );
    },
  );

  test("told to stop while Apple still has the app, it removes the keys at once", async () => {
    const { stopped, tookMs } = await cancelled("notarize", "notarytool");
    expect(stopped).toBeTrue();
    expect(tookMs).toBeLessThan(5_000);
    expect(calls().at(-1)).toStartWith("security <delete-keychain>");
    expect(left("tend-sign").filter((n) => !/^submission/.test(n))).toEqual([]);
  });

  test("an identity the certificate does not hold is named as the cause", async () => {
    const { code, said } = await run("notarize", { IDENTITY: "someone else" });
    expect(code).not.toBe(0);
    expect(said).toContain(
      "APPLE_SIGNING_IDENTITY is not a valid code signing identity in the imported certificate",
    );
    expect(said).not.toContain("someone else");
    expect(calls().join("\n")).not.toContain("codesign <--force>");
  });

  test("an app Apple does not accept, or one with no requirement of its own, goes no further", async () => {
    expect((await run("notarize", { STATUS: "Invalid" })).code).not.toBe(0);
    expect(calls().join("\n")).not.toContain("stapler");
    rmSync(join(at, "stood/calls"));
    expect((await run("notarize", { GRANTED: "" })).code).not.toBe(0);
    expect(calls().join("\n")).not.toContain("ditto");
  });

  test("refuses a machine that is kept, a missing key and a build it did not test", async () => {
    await refusesWithout("notarize", [
      { GITHUB_ACTIONS: "" },
      { RUNNER_ENVIRONMENT: "self-hosted" },
      ...[...SECRETS, "APPLE_API_ISSUER", "APPLE_API_KEY_ID"].map((name) => ({
        [name]: "",
      })),
      { APPLE_SIGNING_IDENTITY: "Apple Development: Sam (ABCDE12345)" },
      { APPLE_SIGNING_IDENTITY: "Developer ID Application: Sam" },
      { APPLE_API_KEY_ID: "../key" },
      { SOURCE: "other" },
      { VERSION: "1x2.3" },
      { DISTRIBUTION: "other/tend" },
    ]);
    rmSync(join(at, APP), { recursive: true });
    mkdirSync(join(at, "elsewhere"));
    symlinkSync(join(at, "elsewhere"), join(at, APP));
    await refusesWithout("notarize", [{}]);
  });
});

describe("signing the desktop release", () => {
  const OUT = ".cache/tend/release/v1.2.3";
  const KEYS = [
    "TAURI_SIGNING_PRIVATE_KEY",
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
  ];
  beforeEach(() => {
    Object.assign(env, {
      VERSION: "1.2.3",
      DISTRIBUTION: "sam/tend",
      SOURCE: "abc",
      APPLE_MODE: "signed",
      APPLE_SIGNING_IDENTITY: "Developer ID Application: Sam",
      TAURI_SIGNING_PRIVATE_KEY: "updater key",
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "updater secret",
      SECRETS: KEYS.join(" "),
    });
    for (const target of ["linux-x64", "linux-arm64"]) {
      put(`temp/${target}/native/update.tar.gz`, `app ${target}`);
      put(`temp/${target}.tar.gz`, `peer ${target}`);
    }
    put("temp/macos-arm64.tar.gz", "peer macos-arm64");
    standIn(
      ["bun"],
      `out=.cache/tend/release/v1.2.3
case "$1 $2" in
  *release-main.ts*)
    mkdir -p "$out"
    printf mac >"$out/Tend.app.tar.gz"; printf sig >"$out/Tend.app.tar.gz.sig"
    printf '{"signedBy":"%s"}' "\${SIGNED_BY:-$APPLE_SIGNING_IDENTITY}" >.cache/tend/release/signed.json ;;
  *tauri*) printf sig >"$last.sig" ;;
  *desktop.ts*) printf manifest >"$out/latest.json" ;;
esac`,
    );
  });
  const signer = (target: string) =>
    `bun <node_modules/.bin/tauri> <signer> <sign> <${OUT}/Tend-1.2.3-${target}.tar.gz>`;

  test("signs each archive, then sums them once the updater key is gone", async () => {
    expect((await run("sign-desktop")).code).toBe(0);
    expect(calls()).toEqual([
      "bun <apps/channel/src/release-main.ts> <sign> <sam/tend> <abc> <1.2.3>",
      signer("linux-x64"),
      signer("linux-arm64"),
      `bun <tooling/release/desktop.ts> <assemble> <${OUT}>`,
    ]);
    expect(linesAt("stood/seen")).toEqual(
      [1, 2, 3].flatMap(() => KEYS.map((key) => `bun ${key}`)),
    );
    expect(textAt(`${OUT}/SHA256SUMS`)).toBe(
      [
        ["latest.json", "manifest"],
        ["./Tend-1.2.3-linux-arm64.tar.gz", "app linux-arm64"],
        ["./Tend-1.2.3-linux-x64.tar.gz", "app linux-x64"],
        ["./Tend.app.tar.gz", "mac"],
        ["./linux-arm64.tar.gz", "peer linux-arm64"],
        ["./linux-x64.tar.gz", "peer linux-x64"],
        ["./macos-arm64.tar.gz", "peer macos-arm64"],
        ["./Tend-1.2.3-linux-arm64.tar.gz.sig", "sig"],
        ["./Tend-1.2.3-linux-x64.tar.gz.sig", "sig"],
        ["./Tend.app.tar.gz.sig", "sig"],
      ]
        .map(([name, text]) => `${sha(text!)}  ${name}\n`)
        .join(""),
    );
    expect(readdirSync(join(at, "temp")).sort()).toEqual([
      "linux-arm64",
      "linux-x64",
    ]);
  });

  test("an unsigned release is signed ad hoc, and needs no Apple identity", async () => {
    const { code } = await run("sign-desktop", {
      APPLE_MODE: "unsigned",
      APPLE_SIGNING_IDENTITY: "",
      SIGNED_BY: "adhoc",
    });
    expect(code).toBe(0);
    expect(calls()[0]).toContain("<sign-adhoc>");
  });

  test("a Mac app signed by another identity stops before the updater key signs anything more", async () => {
    expect((await run("sign-desktop", { SIGNED_BY: "adhoc" })).code).not.toBe(
      0,
    );
    expect(calls()).toHaveLength(1);
  });

  test("a failed signature, or an archive that is empty or a link, stops the release", async () => {
    const { code, said } = await run("sign-desktop", { FAILS: "linux-x64" });
    expect(code).not.toBe(0);
    expect(said).not.toContain("updater");
    expect(calls()).toHaveLength(2);
    put("temp/linux-x64/native/update.tar.gz", "");
    expect((await run("sign-desktop")).code).not.toBe(0);
    put("temp/linux-x64/native/update.tar.gz", "app");
    put("temp/linux-arm64/native/update.tar.gz", "app");
    rmSync(join(at, "temp/linux-x64.tar.gz"));
    symlinkSync("linux-arm64.tar.gz", join(at, "temp/linux-x64.tar.gz"));
    expect((await run("sign-desktop")).code).not.toBe(0);
    expect(has(`${OUT}/SHA256SUMS`)).toBeFalse();
  });

  test("refuses a missing input or an unknown Apple mode", () =>
    refusesWithout("sign-desktop", [
      ...["VERSION", "DISTRIBUTION", "SOURCE", "RUNNER_TEMP"].map((name) => ({
        [name]: "",
      })),
      { APPLE_MODE: "" },
      { APPLE_MODE: "other" },
      { APPLE_SIGNING_IDENTITY: "" },
    ]));
});

describe("signing the Android builds", () => {
  const DIR = ".cache/tend/phone/android";
  const PASSWORDS = ["ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_PASSWORD"];
  beforeEach(() => {
    Object.assign(env, {
      ANDROID_HOME: join(at, "sdk"),
      ANDROID_KEYSTORE: base64("the keystore"),
      ANDROID_KEYSTORE_PASSWORD: "store secret",
      ANDROID_KEY_PASSWORD: "key secret",
      ANDROID_KEY_ALIAS: "tend",
      ANDROID_CERT_SHA256: "a".repeat(64),
      VERSION: "1.2.3",
      BUILD_NUMBER: "42",
      TEND_SIGN_PLAY_BUNDLE: "true",
      SECRETS: ["ANDROID_KEYSTORE", ...PASSWORDS].join(" "),
      // Signing Android builds also runs on Linux, and never asks which runner it is on.
      GITHUB_ACTIONS: "",
    });
    put(`${DIR}/unsigned.apk`, "apk");
    put(`${DIR}/unsigned.aab`, "aab");
    const acts = `${DECODES}case "$name $1" in
  "zipalign -P") printf aligned >"$last" ;;
  "apksigner sign") kept "$3" keystore; printf 'signed apk' >"\${11}" ;;
  "jarsigner -sigfile") printf 'signed aab' >"\${10}" ;;
esac`;
    standIn(["openssl", "jarsigner"], acts);
    standIn(["zipalign", "apksigner"], acts, "sdk/build-tools/35.0.0");
  });
  const TMP = "/temp/tend-apk";
  const PASSES = "<-storepass:env> <ANDROID_KEYSTORE_PASSWORD>";
  const APK = [
    "openssl <base64> <-d> <-A>",
    `zipalign <-P> <16> <4> <${DIR}/unsigned.apk> <${TMP}/aligned.apk>`,
    `apksigner <sign> <--ks> <${TMP}/release.keystore> <--ks-key-alias> <tend> <--ks-pass> <env:ANDROID_KEYSTORE_PASSWORD> <--key-pass> <env:ANDROID_KEY_PASSWORD> <--out> <${TMP}/signed.apk> <${TMP}/aligned.apk>`,
  ];
  const CHECKED = `zipalign <-c> <-P> <16> <4> <${TMP}/signed.apk>`;

  test("signs the APK and the Play bundle, sums both, and leaves no keystore", async () => {
    const { code, said } = await run("android-sign");
    expect([code, said]).toEqual([0, expect.any(String)]);
    expect(calls()).toEqual([
      ...APK,
      `jarsigner <-sigfile> <TEND> <-keystore> <${TMP}/release.keystore> ${PASSES} <-keypass:env> <ANDROID_KEY_PASSWORD> <-signedjar> <${TMP}/Tend-42.aab> <${DIR}/unsigned.aab> <tend>`,
      `jarsigner <-verify> <-strict> <-keystore> <${TMP}/release.keystore> ${PASSES} <${TMP}/Tend-42.aab> <tend>`,
      CHECKED,
    ]);
    expect(textAt("stood/kept-keystore")).toBe("-rw-------\nthe keystore");
    for (const [name, text] of [
      ["Tend-42.apk", "signed apk"],
      ["Tend-42.aab", "signed aab"],
    ] as const) {
      expect(textAt(`${DIR}/${name}`)).toBe(text);
      expect(textAt(`${DIR}/${name}.sha256`)).toBe(`${sha(text)}  ${name}\n`);
      expect([
        modeAt(`${DIR}/${name}`),
        modeAt(`${DIR}/${name}.sha256`),
      ]).toEqual(["600", "600"]);
    }
    expect(left("tend-apk")).toEqual([
      "Tend-42.aab",
      "aligned.apk",
      "signed.apk",
    ]);
  });

  test("the signers get the passwords by name only, and nothing gets the keystore or prints a secret", async () => {
    const { said } = await run("android-sign");
    expect(programsThatSaw("ANDROID_KEYSTORE")).not.toContain("apksigner");
    expect(programsThatSaw("ANDROID_KEYSTORE")).not.toContain("jarsigner");
    for (const secret of PASSWORDS) {
      expect(programsThatSaw(secret)).toEqual(
        expect.arrayContaining(["apksigner", "jarsigner"]),
      );
      // The last look at the signed APK comes after the passwords are gone.
      expect(linesAt("stood/seen").at(-1)).toStartWith("jarsigner");
    }
    const failed = await run("android-sign", { FAILS: "apksigner sign" });
    for (const words of [said, failed.said, calls().join("\n")])
      for (const secret of ["store secret", "key secret", "the keystore"])
        expect(words).not.toContain(secret);
  });

  test("signs only the APK unless the Play bundle was asked for", async () => {
    expect(
      (await run("android-sign", { TEND_SIGN_PLAY_BUNDLE: "" })).code,
    ).toBe(0);
    expect(calls()).toEqual([...APK, CHECKED]);
    expect(has(`${DIR}/Tend-42.aab`)).toBeFalse();
  });

  test.each(["apksigner sign", "jarsigner -verify", "zipalign -c"])(
    "when %p fails, no signed APK comes out and the keystore is removed",
    async (fails) => {
      expect((await run("android-sign", { FAILS: fails })).code).not.toBe(0);
      expect(has(`${DIR}/Tend-42.apk`)).toBeFalse();
      expect(left("tend-apk")).not.toContain("release.keystore");
    },
  );

  test("told to stop while signing, it removes the keystore at once", async () => {
    const { stopped, tookMs } = await cancelled("android-sign", "apksigner");
    expect(stopped).toBeTrue();
    expect(tookMs).toBeLessThan(5_000);
    expect(left("tend-apk")).not.toContain("release.keystore");
  });

  test("refuses a missing input, a build number Android cannot take, and files it would replace", async () => {
    await refusesWithout("android-sign", [
      ...[
        ...["ANDROID_HOME", "ANDROID_KEYSTORE", ...PASSWORDS, "RUNNER_TEMP"],
        ...["ANDROID_KEY_ALIAS", "ANDROID_CERT_SHA256", "VERSION"],
      ].map((name) => ({ [name]: "" })),
      ...["", "0", "042", "2100000001", "42x"].map((BUILD_NUMBER) => ({
        BUILD_NUMBER,
      })),
      { ANDROID_CERT_SHA256: "a".repeat(63) },
    ]);
    symlinkSync("nowhere", join(at, DIR, "Tend-42.apk"));
    await refusesWithout("android-sign", [{}]);
    rmSync(join(at, DIR, "Tend-42.apk"));
    put(`${DIR}/unsigned.apk`, "");
    await refusesWithout("android-sign", [{}]);
  });

  test("a Play bundle that is missing, or already signed, stops before it is signed", async () => {
    put(`${DIR}/Tend-42.aab`, "earlier");
    expect((await run("android-sign")).code).not.toBe(0);
    rmSync(join(at, DIR, "Tend-42.aab"));
    rmSync(join(at, DIR, "unsigned.aab"));
    expect((await run("android-sign")).code).not.toBe(0);
    expect(calls().join("\n")).not.toContain("jarsigner");
    expect(has(`${DIR}/Tend-42.apk`)).toBeFalse();
    expect(left("tend-apk")).not.toContain("release.keystore");
  });
});

describe("loading the iPhone signing identity", () => {
  const PROFILES =
    "home/Library/Developer/Xcode/UserData/Provisioning Profiles";
  const uuid = (n: number) => `0000000${n}-aaaa-BBBB-0000-000000000000`;
  const profile = (n: number, id: string, beta = "true") =>
    base64(`UUID=${uuid(n)}\nid=TEAM1.${id}\nbeta=${beta}\n`);
  beforeEach(() => {
    Object.assign(env, {
      GITHUB_ENV: join(at, "github-env"),
      IOS_CERTIFICATE: base64("the identity"),
      IOS_CERTIFICATE_PASSWORD: "identity secret",
      IOS_MOBILE_PROVISION: profile(1, "dev.tend.window"),
      IOS_WIDGET_PROVISION: profile(2, "dev.tend.window.widget"),
      IOS_SHARE_PROVISION: profile(3, "dev.tend.window.share"),
      APPLE_DEVELOPMENT_TEAM: "TEAM1",
      SECRETS:
        "IOS_CERTIFICATE IOS_CERTIFICATE_PASSWORD IOS_MOBILE_PROVISION IOS_WIDGET_PROVISION IOS_SHARE_PROVISION",
    });
    put("github-env", "EARLIER=1\n");
    put("native/shell/tauri.conf.json", '{"identifier":"dev.tend.window"}');
    standIn(
      ["security", "base64", "openssl", "plutil"],
      `${DECODES}case "$name $1 $2" in
  "security cms -D") cat "$4" ;;
  "security create-keychain -p") echo made >"$last" ;;
  "security import "*) kept "$2" identity ;;
  "security set-key-partition-list "*) echo "keychain contents" ;;
  "plutil -extract identifier") echo dev.tend.window ;;
  "plutil -extract UUID") sed -n 's/^UUID=//p' "$last" ;;
  "plutil -extract Entitlements.application-identifier") sed -n 's/^id=//p' "$last" ;;
  "plutil -extract Entitlements.beta-reports-active") sed -n 's/^beta=//p' "$last" ;;
esac`,
    );
  });
  const KEYCHAIN = "</temp/tend-ios/distribution.keychain-db>";
  const securityCalls = () =>
    calls().filter((line) => line.startsWith("security"));

  test("installs the three profiles, names them for the build, and loads the identity into its own keychain", async () => {
    const { code, said } = await run("ios-identity");
    expect([code, said]).toEqual([0, expect.any(String)]);
    expect(textAt("github-env")).toBe(
      `EARLIER=1\nAPPLE_PROVISIONING_PROFILE=${uuid(1)}\nAPPLE_WIDGET_PROVISIONING_PROFILE=${uuid(2)}\nAPPLE_SHARE_PROVISIONING_PROFILE=${uuid(3)}\n`,
    );
    expect(readdirSync(join(at, PROFILES)).sort()).toEqual(
      [1, 2, 3].map((n) => `${uuid(n)}.mobileprovision`),
    );
    expect(textAt(`${PROFILES}/${uuid(2)}.mobileprovision`)).toContain(
      "dev.tend.window.widget",
    );
    expect(modeAt(`${PROFILES}/${uuid(1)}.mobileprovision`)).toBe("600");
    expect(securityCalls().slice(3)).toEqual([
      `security <create-keychain> <-p> <made-up-password> ${KEYCHAIN}`,
      `security <set-keychain-settings> <-lut> <7200> ${KEYCHAIN}`,
      `security <unlock-keychain> <-p> <made-up-password> ${KEYCHAIN}`,
      `security <import> </temp/tend-ios/ios.p12> <-k> ${KEYCHAIN} <-P> <identity secret> <-T> </usr/bin/codesign>`,
      `security <set-key-partition-list> <-S> <apple-tool:,apple:,codesign:> <-s> <-k> <made-up-password> ${KEYCHAIN}`,
      `security <list-keychains> <-d> <user> <-s> ${KEYCHAIN}`,
    ]);
    expect(textAt("stood/kept-identity")).toBe("-rw-------\nthe identity");
    // The next step signs with this keychain, so only the identity file goes.
    expect(left("tend-ios")).toContain("distribution.keychain-db");
    expect(left("tend-ios")).not.toContain("ios.p12");
    for (const secret of [
      ...["made-up-password", "identity secret", "the identity"],
      "keychain contents",
    ])
      expect(said).not.toContain(secret);
  });

  test("a team without extension profiles loads the app's alone, but never one of the two", async () => {
    const none = { IOS_WIDGET_PROVISION: "", IOS_SHARE_PROVISION: "" };
    expect((await run("ios-identity", none)).code).toBe(0);
    expect(linesAt("github-env")).toEqual([
      "EARLIER=1",
      `APPLE_PROVISIONING_PROFILE=${uuid(1)}`,
    ]);
    rmSync(join(at, "stood/calls"));
    await refusesWithout("ios-identity", [
      { IOS_WIDGET_PROVISION: "" },
      { IOS_SHARE_PROVISION: "" },
    ]);
  });

  test("a profile for another app, or not for the App Store, is not installed", async () => {
    for (const wrong of [
      profile(1, "dev.other"),
      profile(1, "dev.tend.window", "false"),
      base64("UUID=../../x\nid=TEAM1.dev.tend.window\nbeta=true\n"),
    ]) {
      const { code } = await run("ios-identity", {
        IOS_MOBILE_PROVISION: wrong,
      });
      expect(code).not.toBe(0);
      expect(readdirSync(join(at, PROFILES))).toEqual([]);
      expect(textAt("github-env")).toBe("EARLIER=1\n");
      expect(left("tend-ios")).not.toContain("ios.p12");
    }
  });

  test("a failed import, or being told to stop during it, still removes the identity file", async () => {
    const { code, said } = await run("ios-identity", {
      FAILS: "security import",
    });
    expect(code).not.toBe(0);
    expect(said).not.toContain("identity secret");
    expect(calls().at(-1)).toStartWith("security <import>");
    const { stopped, tookMs } = await cancelled(
      "ios-identity",
      "security import",
    );
    expect(stopped).toBeTrue();
    expect(tookMs).toBeLessThan(5_000);
    expect(left("tend-ios")).not.toContain("ios.p12");
  });

  test("refuses a machine that is kept and a missing input", () =>
    refusesWithout("ios-identity", [
      { GITHUB_ACTIONS: "" },
      { RUNNER_ENVIRONMENT: "self-hosted" },
      ...[
        ...["RUNNER_TEMP", "GITHUB_ENV", "IOS_CERTIFICATE"],
        ...["IOS_CERTIFICATE_PASSWORD", "IOS_MOBILE_PROVISION"],
        "APPLE_DEVELOPMENT_TEAM",
      ].map((name) => ({ [name]: "" })),
    ]));
});

describe("encrypting the Android key for Google Play", () => {
  const TMP = "/temp/tend-play-key";
  const PEM = "tooling/release/play-encryption-key.pem";
  const PEPK =
    "aaccc0774b240aa5304bdad2a49865e92f229ca73209ecb6eaafe75dc858e24e";
  beforeEach(() => {
    Object.assign(env, {
      ANDROID_KEYSTORE: base64("the keystore"),
      ANDROID_KEYSTORE_PASSWORD: "store secret",
      ANDROID_KEY_PASSWORD: "key secret",
      ANDROID_KEY_ALIAS: "tend",
      ANDROID_CERT_SHA256: "Ab".repeat(32),
      SECRETS:
        "ANDROID_KEYSTORE ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD",
    });
    mkdirSync(join(at, dirname(PEM)), { recursive: true });
    copyFileSync(
      resolve(import.meta.dir, "play-encryption-key.pem"),
      join(at, PEM),
    );
    standIn(
      ["curl", "shasum", "openssl", "keytool", "java", "unzip"],
      `${DECODES}case "$name $1" in
  "curl -fsSL") printf jar >"$5" ;;
  "shasum -a")
    asked=$(cat)
    if [[ "$asked" == "${PEPK}  "*/pepk.jar ]]; then exit "\${WRONG_JAR:-0}"; fi
    "$REAL_SHASUM" "$@" <<<"$asked" ;;
  "keytool -exportcert") kept "$4" keystore; echo the certificate ;;
  "openssl x509")
    [[ "$(cat)" == "the certificate" ]] || exit 3
    echo "sha256 Fingerprint=\${PRINT:-$(printf 'AB:%.0s' {1..31})AB}" ;;
  "java -jar") printf "\${ZIP-zip}" >"\${7#--output=}" ;;
esac`,
    );
  });
  const JAVA = `java <-jar> <${TMP}/pepk.jar> <--keystore=${TMP}/release.keystore> <--alias=tend> <--keystore-pass=store secret> <--key-pass=key secret> <--output=/temp/play/encrypted-key.zip> <--include-cert> <--rsa-aes-encryption> <--encryption-key-path=${PEM}>`;

  test("checks Google's key and tool, then the keystore's certificate, before it encrypts", async () => {
    const { code, said } = await run("play-signing-key");
    expect([code, said]).toEqual([0, expect.any(String)]);
    // keytool feeds openssl, so either may be written down first.
    const all = calls();
    const asked = [
      ...all.slice(0, 4),
      ...all.slice(4, 6).sort(),
      ...all.slice(6),
    ];
    expect(asked).toEqual([
      "shasum <-a> <256> <-c> <->",
      `curl <-fsSL> <--proto> <=https> <-o> <${TMP}/pepk.jar> <https://www.gstatic.com/play-apps-publisher-rapid/signing-tool/prod/pepk.jar>`,
      "shasum <-a> <256> <-c> <->",
      "openssl <base64> <-d> <-A>",
      `keytool <-exportcert> <-rfc> <-keystore> <${TMP}/release.keystore> <-storepass:env> <ANDROID_KEYSTORE_PASSWORD> <-alias> <tend>`,
      "openssl <x509> <-noout> <-fingerprint> <-sha256>",
      JAVA,
      "unzip <-l> </temp/play/encrypted-key.zip>",
    ]);
    expect(textAt("stood/kept-keystore")).toBe("-rw-------\nthe keystore");
    expect(modeAt("temp/play/encrypted-key.zip")).toBe("600");
    expect(left("tend-play-key")).toEqual(["pepk.jar"]);
    expect(programsThatSaw("ANDROID_KEYSTORE")).not.toContain("java");
    for (const secret of ["store secret", "key secret", "the keystore"])
      expect(said).not.toContain(secret);
  });

  test("a changed tool or key from Google stops before the keystore is written", async () => {
    expect((await run("play-signing-key", { WRONG_JAR: "1" })).code).not.toBe(
      0,
    );
    expect(calls()).toHaveLength(3);
    put(PEM, "another key");
    rmSync(join(at, "stood/calls"));
    expect((await run("play-signing-key")).code).not.toBe(0);
    expect(calls()).toHaveLength(1);
  });

  test("a keystore with another certificate is not encrypted", async () => {
    const { code, said } = await run("play-signing-key", { PRINT: "00:11" });
    expect(code).not.toBe(0);
    expect(said).toContain(
      "The keystore does not hold the trusted signing certificate",
    );
    expect(calls().join("\n")).not.toContain("java");
    expect(left("tend-play-key")).toEqual(["pepk.jar"]);
  });

  test("a failed encryption, an empty result or being told to stop removes the keystore and says no password", async () => {
    const ways: Record<string, string>[] = [
      { FAILS: "java -jar" },
      { ZIP: "" },
    ];
    for (const how of ways) {
      const { code, said } = await run("play-signing-key", how);
      expect(code).not.toBe(0);
      expect(said).not.toContain("secret");
      expect(calls().at(-1)).toBe(JAVA);
      expect(left("tend-play-key")).not.toContain("release.keystore");
    }
    const { stopped, tookMs } = await cancelled("play-signing-key", "java");
    expect(stopped).toBeTrue();
    expect(tookMs).toBeLessThan(5_000);
    expect(left("tend-play-key")).not.toContain("release.keystore");
  });

  test("refuses a machine that is kept, a missing input and a fingerprint that is not one", () =>
    refusesWithout("play-signing-key", [
      { GITHUB_ACTIONS: "" },
      { RUNNER_ENVIRONMENT: "self-hosted" },
      ...[
        ...["ANDROID_KEYSTORE", "ANDROID_KEYSTORE_PASSWORD", "RUNNER_TEMP"],
        ...["ANDROID_KEY_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_CERT_SHA256"],
      ].map((name) => ({ [name]: "" })),
      { ANDROID_CERT_SHA256: "a".repeat(63) },
    ]));
});

test("a step that holds keys reads nothing but this checkout, so it needs no installed package", async () => {
  const seen = new Set<string>();
  const outside: string[] = [];
  const read = async (path: string): Promise<void> => {
    if (seen.has(path)) return;
    seen.add(path);
    const loader = new Bun.Transpiler({ loader: "ts" });
    for (const one of loader.scanImports(await Bun.file(path).text()))
      if (one.path.startsWith("."))
        await read(resolve(dirname(path), `${one.path}.ts`));
      else if (!/^(node:.*|bun)$/.test(one.path)) outside.push(one.path);
  };
  for (const name of [
    ...["notarize", "sign-desktop", "android-sign", "ios-identity"],
    ...["play-signing-key", "nixpkgs"],
  ])
    await read(resolve(import.meta.dir, `${name}.ts`));
  expect(seen.size).toBeGreaterThan(6);
  expect(outside).toEqual([]);
});
