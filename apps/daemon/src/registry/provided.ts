import {
  optionsForTool,
  pickForTool,
} from "../../../../packages/protocol/src/index";
import type { LookAsked } from "../../../../packages/protocol/src/overlay";
import type {
  Answer,
  Errand,
  ModelsAskedAgain,
  TendyId,
  TendyStart,
} from "../../../../packages/protocol/src/index";
import {
  derivedToolkit,
  derivedAsking,
  type ProcedurePort,
} from "../../../../packages/tend/src/derived";
import { moveToolkits, type Moves } from "../../../../packages/tend/src/moves";
import { startsByTheTool } from "../../../../packages/tend/src/starting";
import type { Tend } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { viewsToolkit, type Views } from "../boards/views";
import { modelsToolkit } from "../catalogs/again";
import type { McpProxy } from "../mcp-proxy/index";
import type { Route } from "../mcp-proxy/redefined";
import { mcpProxyToolkit } from "../mcp-proxy/toolkit";
import { lookToolkit } from "../overlay/look";
import { phoneToolkit } from "../phone/errands";
import type { Plugins } from "../plugins/index";
import { pluginsToolkit } from "../plugins/toolkit";
import { signInToolkit, type AskedSignIns } from "../secrets/sign-in";
import { settingsToolkits, type Changing } from "../settings/change";
import { worktreesToolkits } from "../worktrees/give-up";
import type { Strays, Worktrees } from "../worktrees/index";

type Ports = {
  readonly proxying: Pick<McpProxy, "search" | "describe" | "call">;
  readonly route: (target: string) => Route;
  readonly plugins: Plugins;
  readonly start: (tend: Tend, input: TendyStart) => Promise<Answer>;
  readonly modelOptions: ProcedurePort<"tendy.options">;
  readonly modelPick: ProcedurePort<"tendy.pick">;
  readonly order: ProcedurePort<"tendies.order">;
  readonly snooze: ProcedurePort<"tendies.snooze">;
  readonly moves: () => Moves;
  readonly machines: ProcedurePort<"machines.held">;
  readonly changing: () => Changing;
  readonly strays: () => Strays;
  readonly saving: () => Pick<Worktrees, "saved" | "dropSaved">;
  readonly naming: (tendy: TendyId) => string | null;
  readonly machine: string;
  readonly again: (input: ModelsAskedAgain) => Promise<Answer>;
  readonly views: () => Views;
  readonly signIn: () => AskedSignIns;
  readonly look: (tend: Tend, asked: LookAsked) => Promise<Answer>;
  readonly phone: (tend: Tend, errand: Errand) => Promise<Answer>;
};

export const modelToolkits = (
  ports: Pick<Ports, "modelOptions" | "modelPick">,
): readonly Toolkit[] => [
  derivedAsking(
    "tendy.options",
    "Tendy",
    "anyRole",
    optionsForTool,
    (tend, { tendy }) =>
      ports.modelOptions(tend, { of: { kind: "tendy", tendy } }),
  ),
  derivedAsking(
    "tendy.pick",
    "Tendy",
    "anyRole",
    pickForTool,
    (tend, { tendy, ...selection }) =>
      ports.modelPick(tend, {
        tendy,
        change:
          "routes" in selection
            ? { kind: "select", ...selection }
            : { kind: "inherit" },
      }),
  ),
];

export const providedToolkits = (ports: Ports): readonly Toolkit[] => [
  mcpProxyToolkit(ports.proxying, ports.route),
  pluginsToolkit(ports.plugins),
  startsByTheTool(ports.start),
  derivedToolkit("tendies.order", "Garden", "anyRole", ports.order),
  derivedToolkit("tendies.snooze", "Garden", "anyRole", ports.snooze),
  ...moveToolkits(ports.moves),
  derivedToolkit("machines.held", "Garden", "anyRole", ports.machines),
  ...settingsToolkits(ports.changing),
  signInToolkit(ports.signIn),
  ...worktreesToolkits(ports.strays, ports.saving, ports.naming, ports.machine),
  modelsToolkit(ports.again),
  ...modelToolkits(ports),
  viewsToolkit(ports.views),
  lookToolkit(ports.look),
  phoneToolkit(ports.phone),
];

const cannotCall = (): never => {
  throw new Error("Tool descriptions are available for inspection only");
};

export const forInspection = (): readonly Toolkit[] =>
  providedToolkits({
    proxying: { search: cannotCall, describe: cannotCall, call: cannotCall },
    route: cannotCall,
    plugins: { look: cannotCall, press: cannotCall },
    start: cannotCall,
    modelOptions: cannotCall,
    modelPick: cannotCall,
    order: cannotCall,
    snooze: cannotCall,
    moves: cannotCall,
    machines: cannotCall,
    changing: cannotCall,
    strays: cannotCall,
    saving: cannotCall,
    naming: cannotCall,
    machine: "inspection",
    again: cannotCall,
    views: cannotCall,
    signIn: cannotCall,
    look: cannotCall,
    phone: cannotCall,
  });
