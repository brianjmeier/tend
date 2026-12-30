import { heldBy, ProgramName } from "../../../protocol/src/index";
import type { World } from "../../../world/src/index";
import {
  NONE,
  keyNameOf,
  resumeToken,
  type Credential,
  type CredentialName,
  type LaunchRefusal,
  type Capabilities,
  type Launch,
  type Program,
} from "../index";
import { FOUR_IMAGES } from "../attachments";
import { onDaemon } from "../environment";
import {
  admitted,
  launchArgs,
  launchEnv,
  prepare,
  TAG_VARIABLE,
  toolsAt,
} from "./launch";
import { exchanged, MODELS_CWD, unavailable } from "../models";
import type { HeldKey } from "../auth";
import { missing } from "../launch-refusals";
import { NO_KEY, onKey, type OnKey } from "./key-add-on";
import { hearing, MODELS_ARGS, modelsAsked } from "./models";
import { ownCall } from "./hook";
import { runningOver } from "./running";
import type { SpentSigns } from "../spent";
import { translating } from "./translate";

export const PI = ProgramName.spelled("pi");

const CAN: Capabilities = {
  ...NONE,
  steer: true,
  followUp: true,
  fork: true,
  blockingHook: true,
  toolsListChanged: true,
  compact: true,
  holdsNone: true,
};

export type PiOptions = {
  readonly name: ProgramName;
  readonly executable: string;
  readonly homes: string;
  readonly spent: SpentSigns;
  readonly api: (name: CredentialName) => Promise<HeldKey>;
};

const NO_KEY_HELD =
  "Tend cannot use the key for this provider: the key is gone, or Pi now reaches the provider at another address. Add the key again under Programs and models in Settings.";

const keyFor = async (
  world: World,
  options: PiOptions,
  credential: Credential,
  folder: string,
): Promise<OnKey | LaunchRefusal> => {
  const name = keyNameOf(credential);
  if (name === null) return NO_KEY;
  const held = await options.api(name);
  if (held !== null && held !== "unusable") return onKey(world, folder, held);
  return held === null && heldBy(credential).kind === "name"
    ? { args: [], env: [[TAG_VARIABLE, name]] }
    : missing(NO_KEY_HELD);
};

export const pi = (world: World, options: PiOptions): Program => ({
  name: options.name,
  kind: "pi",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(CAN, plan);
    if (admission.kind !== "admitted") return admission;
    const server = plan.server;
    const prepared = await prepare(
      world,
      plan,
      admission.hook,
      server,
      options.homes,
    );
    if (prepared.kind === "missing" || prepared.kind === "invalid")
      return prepared;
    const key = await keyFor(
      world,
      options,
      plan.route.credential,
      plan.folder,
    );
    if ("kind" in key) return key;
    const started = await world.processes.pipe({
      program: options.executable,
      args: [...key.args, ...launchArgs(plan, server, prepared)],
      cwd: plan.cwd,
      env: [...launchEnv(plan, world.env.vars(), prepared), ...key.env],
      stdin: new Uint8Array(),
    });
    if (started.kind === "not-found")
      return { kind: "missing", why: `Pi is not at ${started.program}` };
    if (started.kind === "denied")
      return {
        kind: "missing",
        why: `Pi at ${started.program} may not be run`,
      };
    if (started.kind === "other") return { kind: "missing", why: started.why };
    const launched = {
      guidance: prepared.guidance,
      toolsAt: toolsAt(server),
      mcp: plan.mcp,
      hook: admission.hook,
    };
    const opening = [
      { kind: "launched", launched } as const,
      { kind: "resumable", token: resumeToken(prepared.conversation) } as const,
    ];
    return {
      kind: "running",
      running: runningOver(
        started.piped,
        opening,
        prepared.skills,
        options.spent,
        signal,
      ),
    };
  },
  translate: translating(options.spent),
  ownCall,
  models: async (signal, credential = { kind: "own" }) => {
    const key = await keyFor(
      world,
      options,
      credential,
      `${options.homes}/${options.name}`,
    );
    if ("kind" in key) return unavailable(key.why);
    return exchanged(
      world,
      {
        who: "Pi",
        command: {
          program: options.executable,
          args: [...MODELS_ARGS, ...key.args],
          cwd: MODELS_CWD,
          env: [...onDaemon(world.env.vars()), ...key.env],
          stdin: new Uint8Array(),
        },
        asked: modelsAsked(),
        hear: hearing(),
      },
      signal,
    );
  },
});
