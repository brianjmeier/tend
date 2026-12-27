import { ProgramName } from "../../../protocol/src/index";
import type { World } from "../../../world/src/index";
import { FOUR_IMAGES } from "../attachments";
import { fieldsOf, textOf, type Fields } from "../fields";
import {
  NONE,
  renderGuidance,
  resumeToken,
  type Capabilities,
  type Launch,
  type LaunchPlan,
  type Program,
} from "../index";
import { missing } from "../launch-refusals";
import { got, versionOf, type Got, type Opened } from "../acp/session";
import type { Rpc } from "../rpc";
import type { Judge } from "../acp/hook";
import { ownCall } from "./hook";
import {
  admitted,
  INITIALIZE,
  launchArgs,
  launchEnv,
  mcpServers,
  prepared,
  sessionMeta,
  supportsResume,
  supportsSystemPromptAppend,
  toolsAt,
  versionRefusal,
} from "./launch";
import { antigravityModels } from "./models";
import { conversation } from "./running";
import { translate } from "./translate";

export const ANTIGRAVITY = ProgramName.spelled("antigravity");

const CAN: Capabilities = {
  ...NONE,
  fork: true,
  ownApprovalAsks: true,
  compact: true,
};

export type AntigravityOptions = {
  readonly name: ProgramName;
  readonly executable: string;
  readonly homes: string;
  readonly judge: Judge;
};

const optionValueOf = (result: Fields, configId: string): string | null => {
  if (!Array.isArray(result.configOptions)) return null;
  const option = result.configOptions
    .map(fieldsOf)
    .find((entry) => entry.id === configId || entry.category === configId);
  return option === undefined ? null : textOf(option.currentValue);
};

const alignedOption = async (
  rpc: Rpc,
  who: string,
  sessionId: string,
  result: Fields,
  configId: string,
  label: string,
  wanted: string | null,
): Promise<Exclude<Got, { kind: "refused" }>> => {
  if (wanted === null || optionValueOf(result, configId) === wanted)
    return { kind: "got", result };
  const switched = got(
    who,
    `select ${label} ${wanted}`,
    await rpc.request("session/set_config_option", {
      sessionId,
      configId,
      value: wanted,
    }).answered,
  );
  if (switched.kind === "refused")
    return missing(`${who} could not use ${label} ${wanted}: ${switched.why}`);
  return switched;
};

const alignedRoute = async (
  rpc: Rpc,
  who: string,
  sessionId: string,
  result: Fields,
  plan: LaunchPlan,
): Promise<Opened> => {
  const afterModel = await alignedOption(
    rpc,
    who,
    sessionId,
    result,
    "model",
    "model",
    plan.route.model,
  );
  if (afterModel.kind !== "got") return afterModel;
  const afterEffort = await alignedOption(
    rpc,
    who,
    sessionId,
    afterModel.result,
    "thought_level",
    "effort",
    plan.route.effort,
  );
  if (afterEffort.kind !== "got") return afterEffort;
  return { kind: "opened", conversation: sessionId };
};

type Opening = {
  readonly method: string;
  readonly doing: string;
  readonly from: string | null;
  readonly known: string | null;
};

const openingOf = (
  resume: LaunchPlan["resume"],
  initialized: Fields,
): Opening => {
  if (resume?.kind === "continue")
    return {
      method: supportsResume(initialized) ? "session/resume" : "session/load",
      doing: `reopen its conversation ${resume.token}`,
      from: resume.token,
      known: resume.token,
    };
  if (resume?.kind === "fork")
    return {
      method: "session/fork",
      doing: `fork its conversation ${resume.token}`,
      from: resume.token,
      known: null,
    };
  return {
    method: "session/new",
    doing: "open a conversation",
    from: null,
    known: null,
  };
};

const opened = async (
  rpc: Rpc,
  plan: LaunchPlan,
  server: string,
): Promise<Opened> => {
  const hello = got(
    "Antigravity",
    "start",
    await rpc.request("initialize", INITIALIZE).answered,
  );
  if (hello.kind === "refused")
    return missing(`Antigravity would not start: ${hello.why}`);
  if (hello.kind !== "got") return hello;
  const version = versionOf(hello.result);
  const tooOld = versionRefusal(version);
  if (tooOld !== null) return tooOld;
  const who = version === null ? "Antigravity" : `Antigravity ${version}`;
  if (!supportsSystemPromptAppend(hello.result))
    return missing(
      `${who} cannot receive Tend’s guidance. Update the Antigravity CLI and try again.`,
    );
  const opening = openingOf(plan.resume, hello.result);
  const params = {
    ...(opening.from === null ? {} : { sessionId: opening.from }),
    cwd: plan.cwd,
    mcpServers: mcpServers(plan, server),
    _meta: sessionMeta(plan, server),
  };
  const answered = got(
    who,
    opening.doing,
    await rpc.request(opening.method, params).answered,
  );
  if (answered.kind === "refused")
    return missing(`${who} could not ${opening.doing}: ${answered.why}`);
  if (answered.kind !== "got") return answered;
  const id = opening.known ?? textOf(answered.result.sessionId);
  if (id === null)
    return missing(
      `${who} could not ${opening.doing}: it named no conversation`,
    );
  return alignedRoute(rpc, who, id, answered.result, plan);
};

export const antigravity = (
  world: World,
  options: AntigravityOptions,
): Program => ({
  name: options.name,
  kind: "antigravity",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const admission = admitted(plan);
    if (admission.kind !== "admitted") return admission;
    const daemon = world.env.vars();
    const written = await prepared(world, plan, options.homes);
    if (written !== null) return written;
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan),
      cwd: plan.cwd,
      env: launchEnv(plan, daemon),
      stdin: new Uint8Array(),
    });
    if (started.kind === "not-found")
      return missing(`Antigravity is not at ${started.program}`);
    if (started.kind === "denied")
      return missing(`Antigravity at ${started.program} may not be run`);
    if (started.kind === "other") return missing(started.why);
    const server = plan.server;
    const at = toolsAt(server);
    const launched = {
      guidance: renderGuidance(plan.guidance, at),
      toolsAt: at,
      mcp: plan.mcp,
      hook: admission.hook,
    };
    const asking = {
      clock: world.clock,
      hook: admission.hook,
      judge: options.judge,
      cwd: plan.cwd,
      server,
    };
    const talk = conversation(started.piped, launched, asking, signal);
    const named = await opened(talk.rpc, plan, server);
    if (named.kind !== "opened") {
      talk.end();
      return named;
    }
    const running = talk.running(named.conversation);
    talk.opened(resumeToken(named.conversation));
    return { kind: "running", running };
  },
  translate,
  ownCall: (tool, input) => ownCall(tool, input, "other"),
  models: (signal) => antigravityModels(world, options.executable, signal),
});
