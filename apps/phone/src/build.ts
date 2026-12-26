import { BUILT_PAGE, confOf, SHELL, type Conf } from "../../pack/src/app";
import {
  handedOn,
  nameOf,
  outputWords,
  succeeded,
  type Command,
  type Env,
  type Files,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { jsonOf, refused, type Refused } from "./answers";
import {
  builtSurfaceRefusals,
  withSurfaces,
  type Surfaces,
} from "./ios-surfaces";

export type PhoneWorld = {
  readonly files: Files;
  readonly processes: Processes;
  readonly env: Env;
};

export type AppTools = { readonly plutil: string; readonly codesign: string };

export type BuildAsked = AppTools & {
  readonly repo: string;
  readonly node: string | null;
};

export type AppAt = {
  readonly cwd: string;
  readonly app: string;
  readonly conf: Conf;
  readonly env: Command["env"];
};

export type Built = { readonly kind: "built"; readonly app: string } | Refused;

export type Signing =
  { readonly kind: "none" } | { readonly kind: "team"; readonly team: string };

export type PrepareAsked = {
  readonly repo: string;
  readonly node: string | null;
  readonly pageBuiltBy: string;
};

export type Prepared =
  | {
      readonly kind: "prepared";
      readonly conf: Conf;
      readonly env: Command["env"];
      readonly run: (args: readonly string[]) => Promise<Output>;
    }
  | Refused;

export const SCHEME = "tend";

export const TAURI_CLI = "node_modules/@tauri-apps/cli/tauri.js";

export const GENERATED = `${SHELL}/gen/apple`;

const PROJECT = `${GENERATED}/project.yml`;

const LAUNCHER = `${GENERATED}/tauri`;

const RUST_PHASE = "node tauri ios xcode-script";

const APP_ICONS = `${GENERATED}/Assets.xcassets/AppIcon.appiconset`;

export const PHONE_ICONS = `${SHELL}/icons/phone.json`;

const SCRATCH_ICONS = ".cache/phone/icons";

const SIMULATOR_TARGET = "aarch64-sim";

const SIMULATOR_BUILD = `${GENERATED}/build/arm64-sim`;

const SIMULATOR_SURFACES: Surfaces = {
  kind: "on",
  push: "development",
  signing: { kind: "unsigned" },
  version: { short: VERSION_PIN, build: VERSION_PIN },
};

export const NO_XCODEGEN =
  "The Xcode project is made again by xcodegen, and xcodegen is not on the PATH.";

export const HANDED_ON = [
  "PATH",
  "HOME",
  "USER",
  "TMPDIR",
  "DEVELOPER_DIR",
  "CARGO_HOME",
  "CARGO_BUILD_JOBS",
  "CARGO_INCREMENTAL",
  "CARGO_PROFILE_DEV_DEBUG",
  "CARGO_PROFILE_RELEASE_DEBUG",
  "RUSTUP_HOME",
] as const;

const BOTH_FAMILIES = [1, 2] as const;

const LOCAL_NETWORKING = "NSAllowsLocalNetworking";

const IPAD_TURNS = [
  "UIInterfaceOrientationPortrait",
  "UIInterfaceOrientationLandscapeLeft",
  "UIInterfaceOrientationLandscapeRight",
] as const;

const PERMISSION = /^NS.*UsageDescription$/;

const CAMERA = "NSCameraUsageDescription";

const LOCAL_NETWORK = "NSLocalNetworkUsageDescription";

const ASKED_PERMISSIONS: readonly string[] = [CAMERA, LOCAL_NETWORK];

const BONJOUR_SERVICE = "_tend._tcp";

export const SENDING_TASK = "dev.tend.window.sending";

const PROJECT_TEAM = /^\s*DEVELOPMENT_TEAM\s*:\s*["']?([^"'\s]*)["']?\s*$/gm;

const SIGNED_TEAM = /^TeamIdentifier=(.*)$/m;

const NO_TEAM = "not set";

export const appOf = (repo: string, conf: Conf): string =>
  `${repo}/${SIMULATOR_BUILD}/${conf.name}.app`;

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

export const recordOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

const registers = (info: Record<string, unknown>, scheme: string): boolean =>
  listOf(info.CFBundleURLTypes).some((type) =>
    listOf(recordOf(type)?.CFBundleURLSchemes).includes(scheme),
  );

export type Needs = readonly (readonly [boolean, string])[];

export const unmet = (needs: Needs): readonly string[] =>
  needs.flatMap(([held, why]) => (held ? [] : [why]));

export const infoRefusals = (plist: unknown, conf: Conf): readonly string[] => {
  const info = recordOf(plist);
  if (info === null) return ["it is not a dictionary"];
  const transport = recordOf(info.NSAppTransportSecurity) ?? {};
  const bonjour = listOf(info.NSBonjourServices);
  const said = (key: string): boolean => {
    const why = info[key];
    return typeof why === "string" && why.trim() !== "";
  };
  const needs: Needs = [
    [
      info.CFBundleIdentifier === conf.identifier,
      `its bundle id is not ${conf.identifier}`,
    ],
    [info.CFBundleName === conf.name, `its name is not ${conf.name}`],
    [
      registers(info, SCHEME),
      `it does not register the ${SCHEME} link, so a pairing link would not open it`,
    ],
    [
      transport[LOCAL_NETWORKING] === true,
      "it does not allow local networking, so the simulator could not reach a relay on this Mac",
    ],
    [
      BOTH_FAMILIES.every((family) =>
        listOf(info.UIDeviceFamily).includes(family),
      ),
      "it is not built for both the iPhone and the iPad",
    ],
    [
      !("UIBackgroundModes" in info),
      "it asks to run in the background with UIBackgroundModes, and the phone app has nothing to do there: remove it",
    ],
    [
      listOf(info.BGTaskSchedulerPermittedIdentifiers).includes(SENDING_TASK),
      `it does not name ${SENDING_TASK} in BGTaskSchedulerPermittedIdentifiers, so iOS would refuse to keep sending for long once Tend is left`,
    ],
    [
      said(CAMERA),
      `it does not say with ${CAMERA} why it asks for the camera, so scanning a pairing code would stop the app`,
    ],
    [
      said(LOCAL_NETWORK),
      `it does not say with ${LOCAL_NETWORK} why it looks on the local network, so it could not find a computer on the Wi-Fi`,
    ],
    [
      bonjour.includes(BONJOUR_SERVICE),
      `it does not name ${BONJOUR_SERVICE} in NSBonjourServices, so it could not find a computer on the Wi-Fi`,
    ],
  ];
  const unturned = IPAD_TURNS.filter(
    (turn) =>
      !listOf(info["UISupportedInterfaceOrientations~ipad"]).includes(turn),
  );
  const turns =
    unturned.length === 0
      ? []
      : [`it does not let the iPad turn to ${unturned.join(", ")}`];
  const permissions = Object.keys(info)
    .filter((key) => PERMISSION.test(key) && !ASKED_PERMISSIONS.includes(key))
    .map(
      (key) =>
        `it asks for a permission with ${key}, and the phone app asks only for the camera and the local network: remove it`,
    );
  const services = bonjour
    .filter((service) => service !== BONJOUR_SERVICE)
    .map(
      (service) =>
        `it looks for ${String(service)} with NSBonjourServices, and it may look for ${BONJOUR_SERVICE} only`,
    );
  const transported = Object.keys(transport)
    .filter((key) => key !== LOCAL_NETWORKING)
    .map(
      (key) =>
        `its App Transport Security holds ${key}, and it may allow local networking only`,
    );
  return [
    ...unmet(needs),
    ...turns,
    ...transported,
    ...permissions,
    ...services,
  ];
};

const tauri = (
  node: string,
  cli: string,
  cwd: string,
  args: readonly string[],
  env: Command["env"],
): Command => ({
  program: node,
  args: [cli, ...args],
  cwd,
  env,
  stdin: new Uint8Array(),
});

const launcherOf = (cli: string): string =>
  `#!/usr/bin/env node\nimport(${JSON.stringify(cli)})\n`;

const teamIn = (project: string): string | null =>
  [...project.matchAll(PROJECT_TEAM)]
    .map((found) => found[1]!)
    .find((team) => team !== "") ?? null;

const namedTeam = (team: string | null): string =>
  team === null ? "no Apple team" : `the Apple team ${team}`;

const teamRefusal = (
  path: string,
  team: string | null,
  signing: Signing,
): string | null => {
  if (signing.kind === "none")
    return team === null
      ? null
      : `${path} names the Apple team ${team} as its DEVELOPMENT_TEAM, and a simulator build is made for none: see that neither APPLE_DEVELOPMENT_TEAM nor bundle.iOS.developmentTeam is set, and build again.`;
  return team === signing.team
    ? null
    : `${path} names ${namedTeam(team)} as its DEVELOPMENT_TEAM, and this build is signed for ${signing.team}: see that APPLE_DEVELOPMENT_TEAM reaches tauri ios init, and build again.`;
};

const withLauncher = async (
  files: Files,
  repo: string,
  cli: string,
  signing: Signing,
): Promise<string | null> => {
  const project = new TextDecoder().decode(
    await files.read(`${repo}/${PROJECT}`),
  );
  const refusal = teamRefusal(`${repo}/${PROJECT}`, teamIn(project), signing);
  if (refusal !== null) return refusal;
  if (!project.includes(RUST_PHASE))
    return `${repo}/${PROJECT} no longer builds its Rust code with "${RUST_PHASE}", so the launcher Tend gives it would not be called: the Tauri template moved, and apps/phone/src/build.ts must follow it.`;
  await files.writeAtomic(`${repo}/${LAUNCHER}`, encoded(launcherOf(cli)));
  return null;
};

const withTendIcons = async (files: Files, repo: string): Promise<void> => {
  for (const icon of await files.list(`${repo}/${SCRATCH_ICONS}/ios`))
    await files.writeAtomic(
      `${repo}/${APP_ICONS}/${nameOf(icon)}`,
      await files.read(icon),
    );
};

const teamEnv = (signing: Signing): Command["env"] =>
  signing.kind === "none" ? [] : [["APPLE_DEVELOPMENT_TEAM", signing.team]];

export const programOnPath = async (
  world: PhoneWorld,
  name: string,
): Promise<string | null> => {
  const searched = world.env.var("PATH");
  if (searched === null) return null;
  for (const folder of searched.split(":").filter((one) => one !== "")) {
    const path = `${folder}/${name}`;
    if (
      (await world.files.kind(path)).kind !== "missing" &&
      (await world.files.isProgram(path))
    )
      return path;
  }
  return null;
};

export const regenerated = (
  world: PhoneWorld,
  xcodegen: string,
  repo: string,
  env: Command["env"],
): Promise<Output> =>
  world.processes.run(
    {
      program: xcodegen,
      args: ["generate", "--spec", "project.yml"],
      cwd: `${repo}/${GENERATED}`,
      env,
      stdin: new Uint8Array(),
    },
    null,
  );

export const preparedProject = async (
  world: PhoneWorld,
  asked: PrepareAsked,
  signing: Signing,
  surfaces: Surfaces,
): Promise<Prepared> => {
  const { files, processes } = world;
  const { repo } = asked;
  const shell = `${repo}/${SHELL}`;
  const cli = `${repo}/${TAURI_CLI}`;
  if ((await files.kind(`${repo}/${BUILT_PAGE}/index.html`)).kind !== "file")
    return refused(
      `The page is not built at ${repo}/${BUILT_PAGE}: ${asked.pageBuiltBy}`,
    );
  if ((await files.kind(cli)).kind !== "file")
    return refused(`The Tauri CLI is not at ${cli}: run bun install.`);
  const node = asked.node;
  if (node === null)
    return refused("The Tauri CLI runs on Node, and node is not on the PATH.");
  const conf = await confOf(files, repo);
  if (typeof conf === "string") return refused(conf);
  const env = [...handedOn(world.env, HANDED_ON), ...teamEnv(signing)];
  const run = (args: readonly string[]) =>
    processes.run(tauri(node, cli, shell, args, env), null);
  const made = await run(["ios", "init", "--ci"]);
  if (!succeeded(made))
    return refused(`The Xcode project was not made: ${outputWords(made)}`);
  const drifted = await withLauncher(files, repo, cli, signing);
  if (drifted !== null) return refused(drifted);
  const unjoined = await withSurfaces(
    files,
    `${repo}/${GENERATED}`,
    conf.identifier,
    surfaces,
  );
  if (unjoined !== null) return refused(unjoined);
  const drawn = await run([
    "icon",
    `${repo}/${PHONE_ICONS}`,
    "--output",
    `${repo}/${SCRATCH_ICONS}`,
  ]);
  if (!succeeded(drawn))
    return refused(
      `Tend's icon was not drawn for the phone: ${outputWords(drawn)}`,
    );
  await withTendIcons(files, repo);
  return { kind: "prepared", conf, env, run };
};

export const buildForSimulator = async (
  world: PhoneWorld,
  asked: BuildAsked,
): Promise<Built> => {
  const { repo } = asked;
  const xcodegen = await programOnPath(world, "xcodegen");
  if (xcodegen === null) return refused(NO_XCODEGEN);
  const prepared = await preparedProject(
    world,
    {
      repo,
      node: asked.node,
      pageBuiltBy: "run bun run build:phone-sim, which builds it first.",
    },
    { kind: "none" },
    SIMULATOR_SURFACES,
  );
  if (prepared.kind === "refused") return prepared;
  const { conf, env, run } = prepared;
  const generated = await regenerated(world, xcodegen, repo, env);
  if (!succeeded(generated))
    return refused(
      `The Xcode project with Tend's widget, share sheet and push was not made: ${outputWords(generated)}`,
    );
  const app = appOf(repo, conf);
  await world.files.remove(app);
  const built = await run([
    "ios",
    "build",
    "--debug",
    "--target",
    SIMULATOR_TARGET,
    "--ci",
  ]);
  if (!succeeded(built))
    return refused(
      `The app did not build for the simulator: ${outputWords(built)}`,
    );
  const wrong = await appRefusal(
    world,
    asked,
    { cwd: repo, app, conf, env },
    { kind: "none" },
    () => [],
  );
  if (wrong !== null) return wrong;
  const missing = await builtSurfaceRefusals(
    world.files,
    app,
    SIMULATOR_SURFACES,
  );
  return missing.length === 0
    ? { kind: "built", app }
    : refused(bulleted(`${app} is not what ${conf.name} needs`, missing));
};

export const bulleted = (why: string, refusals: readonly string[]): string =>
  `${why}:\n${refusals.map((one) => `- ${one}`).join("\n")}`;

const signedTeamOf = (signing: Signing): string =>
  signing.kind === "none" ? NO_TEAM : signing.team;

const signedForWords = (signing: Signing): string =>
  signing.kind === "none"
    ? "a simulator build is signed for none"
    : `this build is signed for ${signing.team}`;

export const appRefusal = async (
  world: PhoneWorld,
  tools: AppTools,
  at: AppAt,
  signing: Signing,
  more: (info: Record<string, unknown>) => readonly string[],
): Promise<Refused | null> => {
  const { app, conf, cwd, env } = at;
  const run = (program: string, args: readonly string[]) =>
    world.processes.run(
      { program, args, cwd, env, stdin: new Uint8Array() },
      null,
    );
  const read = await run(tools.plutil, [
    "-convert",
    "json",
    "-o",
    "-",
    `${app}/Info.plist`,
  ]);
  if (!succeeded(read))
    return refused(`${app}/Info.plist could not be read: ${outputWords(read)}`);
  const plist = jsonOf<unknown>(read, `${app}/Info.plist, as plutil read it,`);
  if (plist.kind === "refused") return plist;
  const info = recordOf(plist.value);
  const refusals =
    info === null
      ? infoRefusals(plist.value, conf)
      : [...infoRefusals(info, conf), ...more(info)];
  if (refusals.length > 0)
    return refused(
      bulleted(`${app}/Info.plist is not what ${conf.name} needs`, refusals),
    );
  const signature = await run(tools.codesign, ["-dv", app]);
  if (!succeeded(signature))
    return refused(
      `The signature of ${app} could not be read: ${outputWords(signature)}`,
    );
  const signedFor =
    SIGNED_TEAM.exec(new TextDecoder().decode(signature.stderr))?.[1] ?? null;
  if (signedFor === null)
    return refused(
      `codesign did not say which Apple team ${app} is signed for.`,
    );
  if (signedFor !== signedTeamOf(signing))
    return refused(
      `${app} is signed for the Apple team ${signedFor}, and ${signedForWords(signing)}.`,
    );
  return null;
};
