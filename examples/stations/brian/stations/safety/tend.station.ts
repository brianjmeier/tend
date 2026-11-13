import * as tendSdk from "tend";

import type { LimitKindOf } from "./limit-ended";
import { processHeldChecks, processTranscripts, realSafetyFiles } from "./files";
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";
import { settingsOf } from "./settings";
import { createSafetyStation, SAFETY_STATION } from "./station";

const io = realStationIo(process.env);

const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io);

export default createSafetyStation(profile.execution.machine(), settingsOf(process.env), { clock: io.clock, newId: io.newId, files: realSafetyFiles, held: processHeldChecks(), transcripts: processTranscripts(), checkerHooks: (Reflect.get(tendSdk, "CHECKER_HOOKS") as readonly string[] | undefined) ?? ["check"], callVerdictShapes: (Reflect.get(tendSdk, "CALL_VERDICT_SHAPES") as readonly string[] | undefined) ?? [], stationModelsKeys: (Reflect.get(tendSdk, "STATION_MODELS_KEYS") as readonly string[] | undefined) ?? [], subscriptionProviders: (Reflect.get(tendSdk, "SUBSCRIPTION_PROVIDERS") as readonly string[] | undefined) ?? [], limitKindOf: (Reflect.get(tendSdk, "limitKindOf") as LimitKindOf | undefined) ?? null, report: (line) => console.warn(`[${SAFETY_STATION}] ${line}`) });
