import { readFileSync } from "node:fs";
import { appStoreConnect, needed } from "./app-store-connect";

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

/** The number counts main's commits, so a build that has it was made from this commit. */
export const isUploaded = async (
  number: string,
  find: Find,
): Promise<boolean> => {
  const [build, ...others] = await find();
  if (build === undefined) return false;
  const { expired, processingState, version } = build.attributes;
  if (
    others.length > 0 ||
    version !== number ||
    expired ||
    !["VALID", "PROCESSING"].includes(processingState)
  )
    throw new Error(
      `TestFlight has build ${number}, and it cannot be used. Look at it in App Store Connect.`,
    );
  return true;
};

export const waitForTestFlight = async (
  number: string,
  find: Find,
  sleep: () => Promise<void>,
) => {
  for (let attempt = 0; attempt < 180; attempt++) {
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

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode !== "check" && mode !== "wait")
    throw new Error("Expected check or wait");
  const key = readFileSync(needed("ASC_KEY_PATH"), "utf8");
  const number = needed("BUILD_NUMBER");
  const api = appStoreConnect(key);
  const app = await api.app();
  const filters = buildFilters(app, needed("VERSION"), number);
  const find = () => api.list<Build>("builds", filters);
  if (mode === "check")
    console.log((await isUploaded(number, find)) ? "uploaded" : "missing");
  else {
    await waitForTestFlight(number, find, () => Bun.sleep(10000));
    console.log("TestFlight processed build " + number);
  }
}
