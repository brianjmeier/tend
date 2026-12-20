import { sign } from "node:crypto";
import { readFileSync } from "node:fs";

type Build = {
  readonly attributes: {
    readonly processingState: string;
    readonly expired: boolean;
    readonly version: string;
  };
};
type Find = () => Promise<readonly Build[]>;

export const buildFilters = (app: string, version: string, number: string) => {
  if (
    !/^[1-9]\d*$/.test(app) ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !/^[1-9]\d*$/.test(number)
  )
    throw new Error("Invalid TestFlight build identity");
  return {
    "filter[app]": app,
    "filter[version]": number,
    "filter[preReleaseVersion.version]": version,
    "filter[preReleaseVersion.platform]": "IOS",
  };
};

export const requireUnusedBuild = async (number: string, find: Find) => {
  if ((await find()).length !== 0)
    throw new Error(
      "TestFlight already has build " +
        number +
        ". Review the previous upload before retrying.",
    );
};

export const waitForTestFlight = async (
  number: string,
  find: Find,
  sleep: () => Promise<void>,
) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const builds = await find();
    if (builds.length > 1)
      throw new Error("Ambiguous TestFlight build identity");
    const build = builds[0]?.attributes;
    if (build) {
      if (build.version !== number || build.expired !== false)
        throw new Error("Unexpected or expired TestFlight build");
      if (build.processingState === "VALID") return;
      if (build.processingState !== "PROCESSING")
        throw new Error("Apple rejected the build: " + build.processingState);
    }
    await sleep();
  }
  throw new Error(
    "TestFlight did not finish processing the build within 30 minutes",
  );
};

const needed = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
};

const token = (key: string, now: number) => {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({
    alg: "ES256",
    kid: needed("ASC_KEY_ID"),
    typ: "JWT",
  });
  const payload =
    header +
    "." +
    encode({
      iss: needed("ASC_ISSUER"),
      iat: now,
      exp: now + 600,
      aud: "appstoreconnect-v1",
    });
  return (
    payload +
    "." +
    sign("sha256", Buffer.from(payload), {
      key,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url")
  );
};

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode !== "check" && mode !== "wait")
    throw new Error("Expected check or wait");
  const key = readFileSync(needed("ASC_KEY_PATH"), "utf8");
  const number = needed("BUILD_NUMBER");
  const bundle = JSON.parse(
    readFileSync("native/shell/tauri.conf.json", "utf8"),
  ).identifier;
  const request = async (path: string, fields: Record<string, string>) => {
    const url =
      "https://api.appstoreconnect.apple.com/v1/" +
      path +
      "?" +
      new URLSearchParams({ ...fields, limit: "2" });
    const response = await fetch(url, {
      headers: {
        Authorization: "Bearer " + token(key, Math.floor(Date.now() / 1000)),
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok)
      throw new Error("App Store Connect returned HTTP " + response.status);
    const body = await response.json();
    if (!Array.isArray(body.data))
      throw new Error("Unexpected App Store Connect response");
    return body.data;
  };
  const apps = await request("apps", { "filter[bundleId]": bundle });
  if (apps.length !== 1 || apps[0].attributes.bundleId !== bundle)
    throw new Error("Expected one App Store Connect app for " + bundle);
  const filters = buildFilters(apps[0].id, needed("VERSION"), number);
  const find = () => request("builds", filters);
  if (mode === "check") await requireUnusedBuild(number, find);
  else {
    await waitForTestFlight(number, find, () => Bun.sleep(30000));
    console.log("TestFlight processed build " + number);
  }
}
