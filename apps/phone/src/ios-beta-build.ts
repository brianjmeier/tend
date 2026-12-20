import type { Conf } from "../../pack/src/app";
import {
  outputWords,
  succeeded,
  type Clock,
  type Output,
} from "../../../packages/world/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { refused, type Found, type Refused } from "./answers";
import {
  appRefusal,
  bulleted,
  GENERATED,
  listOf,
  NO_XCODEGEN,
  preparedProject,
  regenerated,
  unmet,
  type AppTools,
  type PhoneWorld,
} from "./build";
import {
  appexOf,
  builtSurfaceRefusals,
  EXTENSIONS,
  extensionIdOf,
  surfaceIds,
  type Surfaces,
} from "./ios-surfaces";

export type BetaWorld = PhoneWorld & { readonly clock: Pick<Clock, "now"> };

export type BetaAsked = AppTools & {
  readonly repo: string;
  readonly build: string;
  readonly node: string | null;
  readonly xcodegen: string | null;
  readonly xcodebuild: string;
  readonly unzip: string;
  readonly security: string;
};

export type Beta = { readonly kind: "built"; readonly ipa: string } | Refused;

const IPA_FOLDER = ".cache/tend/phone/ios";

export const IPA = `${IPA_FOLDER}/Tend.ipa`;

const UNPACKED = ".cache/phone/ipa";

const DEVICE_TARGET = "aarch64";

const DEVICE_BUILD = `${GENERATED}/build`;

const EXPORT_METHOD = "app-store-connect";

const DISTRIBUTION = "Apple Distribution";

const DEVICE_PLATFORM = "iPhoneOS";

const BUILD_NUMBER = /^[1-9][0-9]*$/;

const TEAM_NAME = "APPLE_DEVELOPMENT_TEAM";

const PROFILE_NAME = "APPLE_PROVISIONING_PROFILE";

const WIDGET_PROFILE_NAME = "APPLE_WIDGET_PROVISIONING_PROFILE";

const SHARE_PROFILE_NAME = "APPLE_SHARE_PROVISIONING_PROFILE";

const PUSH_KEY = "Entitlements.aps-environment";

const GROUPS_KEY = "com.apple.security.application-groups";

const TEAM_LINE =
  /^([ \t]*)DEVELOPMENT_TEAM[ \t]*:[ \t]*["']?([^"'\s]*)["']?[ \t]*$/gm;

const SIGNING_LINE =
  /^[ \t]*"?(CODE_SIGN_STYLE|CODE_SIGN_IDENTITY\[sdk=iphoneos\*\]|PROVISIONING_PROFILE_SPECIFIER\[sdk=iphoneos\*\])"?[ \t]*:.*\n/gm;

export const signedProject = (
  project: string,
  team: string,
  profile: string,
): string | null => {
  const unsigned = project.replace(SIGNING_LINE, "");
  const line = [...unsigned.matchAll(TEAM_LINE)].find(
    (found) => found[2] === team,
  );
  if (line === undefined) return null;
  const end = line.index + line[0].length;
  const settings = [
    "CODE_SIGN_STYLE: Manual",
    `"CODE_SIGN_IDENTITY[sdk=iphoneos*]": ${JSON.stringify(DISTRIBUTION)}`,
    `"PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]": ${JSON.stringify(profile)}`,
  ];
  return `${unsigned.slice(0, end)}${settings.map((setting) => `\n${line[1]}${setting}`).join("")}${unsigned.slice(end)}`;
};

const releaseRefusals =
  (build: string) =>
  (info: Record<string, unknown>): readonly string[] =>
    unmet([
      [
        info.CFBundleShortVersionString === VERSION_PIN,
        `its version is not ${VERSION_PIN}`,
      ],
      [info.CFBundleVersion === build, `its build number is not ${build}`],
      [
        listOf(info.CFBundleSupportedPlatforms).includes(DEVICE_PLATFORM),
        "it is not built for an iPhone or iPad device",
      ],
    ]);

const PROFILE_KEYS = {
  expires: ["ExpirationDate", "raw"],
  teams: ["TeamIdentifier", "json"],
  app: ["Entitlements.application-identifier", "raw"],
  debuggable: ["Entitlements.get-task-allow", "raw"],
  testFlight: ["Entitlements.beta-reports-active", "raw"],
  devices: ["ProvisionedDevices", "json"],
  allDevices: ["ProvisionsAllDevices", "raw"],
} as const;

export type Profile = {
  readonly [field in keyof typeof PROFILE_KEYS]: string | null;
};

const ABSENT = "No value at that key path";

const jsonListIn = (text: string | null): readonly unknown[] => {
  if (text === null) return [];
  try {
    return listOf(JSON.parse(text));
  } catch {
    return [];
  }
};

const expiryRefusals = (
  expires: string | null,
  now: number,
): readonly string[] => {
  if (expires === null) return ["it names no expiry date"];
  const at = Date.parse(expires);
  if (Number.isNaN(at)) return [`its expiry date ${expires} is not a date`];
  return at > now ? [] : [`it expired at ${expires}`];
};

export const profileRefusals = (
  profile: Profile,
  team: string,
  conf: Conf,
  now: number,
): readonly string[] => {
  const app = `${team}.${conf.identifier}`;
  const unfit = unmet([
    [
      profile.debuggable === "false",
      "it does not forbid a debugger (get-task-allow is not false), so it is a development profile",
    ],
    [
      profile.devices === null,
      "it lists devices, so it is for development or ad hoc builds",
    ],
    [
      profile.allDevices === null || profile.allDevices === "false",
      "it provisions all devices, so it is an enterprise profile",
    ],
    [
      jsonListIn(profile.teams).includes(team),
      `it is not for the Apple team ${team}`,
    ],
    [profile.app === app, `it is not for the app ${app}`],
    [
      profile.testFlight === "true",
      "it does not allow TestFlight (beta-reports-active)",
    ],
  ]);
  return [...unfit, ...expiryRefusals(profile.expires, now)];
};

type Extract = (key: string, format: "raw" | "json") => Promise<Output>;

const profileOf = async (
  extract: Extract,
  embedded: string,
): Promise<Found<Profile>> => {
  const fields: [string, string | null][] = [];
  for (const [field, [key, format]] of Object.entries(PROFILE_KEYS)) {
    const read = await extract(key, format);
    const held = succeeded(read);
    if (!held && !outputWords(read).includes(ABSENT))
      return refused(
        `${key} could not be read from ${embedded}: ${outputWords(read)}`,
      );
    fields.push([
      field,
      held ? new TextDecoder().decode(read.stdout).trim() : null,
    ]);
  }
  return { kind: "found", value: Object.fromEntries(fields) as Profile };
};

const setIn = (world: PhoneWorld, name: string): string | null => {
  const value = world.env.var(name);
  return value === "" ? null : value;
};

// The widget, share sheet and push need their own profiles and capabilities, so a signed build carries them only when both profiles are named.
export const betaSurfaces = (
  team: string,
  widget: string | null,
  share: string | null,
  build: string,
): Surfaces | Refused => {
  if (widget === null && share === null) return { kind: "off" };
  if (widget === null || share === null) {
    const [set, unset] =
      widget === null
        ? [SHARE_PROFILE_NAME, WIDGET_PROFILE_NAME]
        : [WIDGET_PROFILE_NAME, SHARE_PROFILE_NAME];
    return refused(
      `${set} is set and ${unset} is not: name both profiles to ship the widget, share sheet and push, or neither to ship without them.`,
    );
  }
  return {
    kind: "on",
    push: "production",
    signing: { kind: "profiles", team, widget, share },
    version: { short: VERSION_PIN, build },
  };
};

const groupsOf = (read: Output): readonly unknown[] => {
  if (!succeeded(read)) return [];
  try {
    const entitlements: unknown = JSON.parse(
      new TextDecoder().decode(read.stdout),
    );
    return typeof entitlements === "object" &&
      entitlements !== null &&
      GROUPS_KEY in entitlements
      ? listOf(entitlements[GROUPS_KEY])
      : [];
  } catch {
    return [];
  }
};

const groupRefusals = async (
  extract: Extract,
  group: string,
): Promise<readonly string[]> => {
  const read = await extract("Entitlements", "json");
  const groups = groupsOf(read);
  return groups.includes(group)
    ? []
    : [
        `it does not hold the app group ${group}, so the widget and share sheet could not reach the app`,
      ];
};

const appEntitlementRefusals = async (
  extract: Extract,
  identifier: string,
): Promise<readonly string[]> => {
  const push = await extract(PUSH_KEY, "raw");
  const pushes =
    succeeded(push) &&
    new TextDecoder().decode(push.stdout).trim() === "production";
  const pushRefusals = pushes
    ? []
    : [
        "it does not allow production push (aps-environment), so APNs would refuse the app's token",
      ];
  return [
    ...pushRefusals,
    ...(await groupRefusals(extract, surfaceIds(identifier).group)),
  ];
};

export const buildForTestFlight = async (
  world: BetaWorld,
  asked: BetaAsked,
): Promise<Beta> => {
  const { files, processes } = world;
  const { repo, build } = asked;
  if (!BUILD_NUMBER.test(build))
    return refused(
      `${JSON.stringify(build)} is not a build number: give a positive whole number, higher than the last one sent to App Store Connect.`,
    );
  const team = setIn(world, TEAM_NAME);
  if (team === null)
    return refused(
      `${TEAM_NAME} is not set, and a TestFlight build is signed with it.`,
    );
  const profile = setIn(world, PROFILE_NAME);
  if (profile === null)
    return refused(
      `${PROFILE_NAME} is not set, and a TestFlight build is signed with it.`,
    );
  const surfaces = betaSurfaces(
    team,
    setIn(world, WIDGET_PROFILE_NAME),
    setIn(world, SHARE_PROFILE_NAME),
    build,
  );
  if (surfaces.kind === "refused") return surfaces;
  const xcodegen = asked.xcodegen;
  if (xcodegen === null) return refused(NO_XCODEGEN);
  const ipa = `${repo}/${IPA}`;
  const unpacked = `${repo}/${UNPACKED}`;
  await files.remove(ipa);
  await files.remove(unpacked);
  const signing = { kind: "team", team } as const;
  const prepared = await preparedProject(
    world,
    { repo, node: asked.node, pageBuiltBy: "run bun run build:page first." },
    signing,
    surfaces,
  );
  if (prepared.kind === "refused") return prepared;
  const { conf, env, run } = prepared;
  const tool = (
    program: string,
    args: readonly string[],
    cwd: string,
    stdin: Uint8Array,
  ) => processes.run({ program, args, cwd, env, stdin }, null);
  const archive = `${repo}/${DEVICE_BUILD}/tend-window_iOS.xcarchive`;
  const options = `${repo}/${DEVICE_BUILD}/ExportOptions.plist`;
  const folder = `${repo}/${DEVICE_BUILD}/testflight`;
  await files.remove(archive);
  await files.remove(folder);
  const project = `${repo}/${GENERATED}/project.yml`;
  const signed = signedProject(
    new TextDecoder().decode(await files.read(project)),
    team,
    profile,
  );
  if (signed === null)
    return refused(
      `${project} has no DEVELOPMENT_TEAM line for ${team} to sign beside: the Tauri template moved, and apps/phone/src/ios-beta-build.ts must follow it.`,
    );
  await files.writeAtomic(project, new TextEncoder().encode(signed));
  const generated = await regenerated(world, xcodegen, repo, env);
  if (!succeeded(generated))
    return refused(
      `The signed Xcode project was not made: ${outputWords(generated)}`,
    );
  const release = JSON.stringify({
    version: VERSION_PIN,
    bundle: { iOS: { bundleVersion: build } },
  });
  const built = await run([
    "ios",
    "build",
    "--target",
    DEVICE_TARGET,
    "--archive-only",
    "--config",
    release,
    "--ci",
  ]);
  if (!succeeded(built))
    return refused(
      `The app did not build for TestFlight: ${outputWords(built)}`,
    );
  // Xcode signs every executable again at export. Tauri's default export only maps the app.
  const provisioningProfiles: Record<string, string> = {
    [conf.identifier]: profile,
  };
  if (surfaces.kind === "on" && surfaces.signing.kind === "profiles") {
    const ids = surfaceIds(conf.identifier);
    provisioningProfiles[ids.widget] = surfaces.signing.widget;
    provisioningProfiles[ids.share] = surfaces.signing.share;
  }
  const settings = {
    method: EXPORT_METHOD,
    destination: "export",
    teamID: team,
    signingStyle: "manual",
    signingCertificate: DISTRIBUTION,
    manageAppVersionAndBuildNumber: false,
    provisioningProfiles,
  };
  const plist = await tool(
    asked.plutil,
    ["-convert", "xml1", "-o", options, "-"],
    repo,
    new TextEncoder().encode(JSON.stringify(settings)),
  );
  if (!succeeded(plist))
    return refused(
      `Could not write the TestFlight export settings: ${outputWords(plist)}`,
    );
  await files.createDirAll(folder);
  const result = await tool(
    asked.xcodebuild,
    [
      "-exportArchive",
      "-archivePath",
      archive,
      "-exportOptionsPlist",
      options,
      "-exportPath",
      folder,
    ],
    repo,
    new Uint8Array(),
  );
  if (!succeeded(result))
    return refused(
      `Xcode could not export the TestFlight archive: ${outputWords(result)}`,
    );
  const exports = (await files.list(folder)).filter((path) =>
    path.endsWith(".ipa"),
  );
  const [exported] = exports;
  if (
    exports.length !== 1 ||
    !exported ||
    (await files.kind(exported)).kind !== "file"
  )
    return refused(`Expected one exported IPA under ${folder}.`);
  const opened = await tool(
    asked.unzip,
    ["-q", exported, "-d", unpacked],
    repo,
    new Uint8Array(),
  );
  if (!succeeded(opened))
    return refused(`${exported} could not be opened: ${outputWords(opened)}`);
  const app = `${unpacked}/Payload/${conf.name}.app`;
  const sealed = await tool(
    asked.codesign,
    ["--verify", "--deep", "--strict", app],
    repo,
    new Uint8Array(),
  );
  if (!succeeded(sealed))
    return refused(`${app} is not soundly signed: ${outputWords(sealed)}`);
  const wrong = await appRefusal(
    world,
    asked,
    { cwd: repo, app, conf, env },
    signing,
    releaseRefusals(build),
  );
  if (wrong !== null) return wrong;
  const missing = await builtSurfaceRefusals(files, app, surfaces);
  if (missing.length > 0)
    return refused(bulleted(`${app} is not what ${conf.name} needs`, missing));
  const profileIn = async (embedded: string): Promise<Found<Extract>> => {
    const decoded = await tool(
      asked.security,
      ["cms", "-D", "-i", embedded],
      repo,
      new Uint8Array(),
    );
    if (!succeeded(decoded))
      return refused(`${embedded} could not be read: ${outputWords(decoded)}`);
    return {
      kind: "found",
      value: (key, format) =>
        tool(
          asked.plutil,
          ["-extract", key, format, "-o", "-", "-"],
          repo,
          decoded.stdout,
        ),
    };
  };
  const checked = async (
    embedded: string,
    identifier: string,
    entitled: (extract: Extract) => Promise<readonly string[]>,
  ): Promise<Refused | null> => {
    const extract = await profileIn(embedded);
    if (extract.kind === "refused") return extract;
    const profileRead = await profileOf(extract.value, embedded);
    if (profileRead.kind === "refused") return profileRead;
    const refusals = [
      ...profileRefusals(
        profileRead.value,
        team,
        { ...conf, identifier },
        world.clock.now(),
      ),
      ...(await entitled(extract.value)),
    ];
    return refusals.length === 0
      ? null
      : refused(
          bulleted(
            `${embedded} is not an App Store Connect profile for ${conf.name}`,
            refusals,
          ),
        );
  };
  const appWrong = await checked(
    `${app}/embedded.mobileprovision`,
    conf.identifier,
    (extract) =>
      surfaces.kind === "on"
        ? appEntitlementRefusals(extract, conf.identifier)
        : Promise.resolve([]),
  );
  if (appWrong !== null) return appWrong;
  if (surfaces.kind === "on") {
    const ids = surfaceIds(conf.identifier);
    for (const extension of EXTENSIONS) {
      const extensionWrong = await checked(
        `${appexOf(app, extension)}/embedded.mobileprovision`,
        extensionIdOf(ids, extension),
        (extract) => groupRefusals(extract, ids.group),
      );
      if (extensionWrong !== null) return extensionWrong;
    }
  }
  await files.createDirAll(`${repo}/${IPA_FOLDER}`);
  await files.rename(exported, ipa);
  return { kind: "built", ipa };
};
